// Sends the client a confirmation email once they submit their brief on the
// final overview step. Same tiered-fallback philosophy as scriptgen.js:
// this module never throws — a broken provider key, a missing env var, or a
// network hiccup should never block a client's submission from succeeding.
//
// Two ways it can happen:
//  1. Real delivery via Resend (https://resend.com), a simple HTTP email
//     API — runs when RESEND_API_KEY is set.
//  2. DB fallback: no provider configured, so the rendered HTML is stored
//     as a row in the `sent_emails` table (or the in-memory equivalent)
//     instead of a file — Vercel serverless functions have no persistent
//     filesystem, so a file-based fallback (as the original Express app
//     used) would silently vanish. A producer can inspect what would have
//     gone out via listSentEmails() in lib/db.js.

import { nanoid } from 'nanoid';
import { fetchWithRetry } from './http';
import { insertSentEmail } from './db';
import { logEmail } from './emailLog.js';
import { notifyEmailOutcome } from './slack.js';
import { variationsSummaryLabel, variationsCountOf, TONE_LABELS, revisionDisclaimerText, ipRightsDisclaimerText, formatAirDate, formatImpressions, audienceSummary, scriptChangesOf, parseVariationScripts, parseVariationInfo, variationInfoLabel, finalTrackOf, agencyNameOf } from '../components/flowData';
import { diffWords, hasDiff } from '../components/textDiff';
import { parseJsonArray } from './jsonArray.js';
import { extraVoiceLines } from './extraVoices.js';
import { reminderVariant } from './reminders.js';

// The client considered planning@tfa.studio vs planning@topformat.nl — kept
// as a single constant so it's a one-line change either way.
export const SENDER_EMAIL = process.env.SENDER_EMAIL || 'planning@tfa.studio';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';


function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// contactEmail (the primary contact) plus every email added via the "+" on
// the contact step (brief.additionalContacts, a JSON string of
// [{ name, email }]) — deduped and trimmed. Used so the submission
// confirmation goes to everyone on the brief, not just the first person.
function recipientsFor(brief) {
  const emails = [];
  const primary = (brief.contactEmail && brief.contactEmail.trim()) || '';
  if (primary) emails.push(primary);
  try {
    const extra = brief.additionalContacts ? JSON.parse(brief.additionalContacts) : [];
    if (Array.isArray(extra)) {
      for (const c of extra) {
        const email = c && c.email ? String(c.email).trim() : '';
        if (email) emails.push(email);
      }
    }
  } catch (e) {
    // malformed JSON — fall back to just the primary contact
  }
  return Array.from(new Set(emails.map((e) => e.toLowerCase()))).map((lower) => emails.find((e) => e.toLowerCase() === lower));
}

function formatTones(brief) {
  try {
    const parsed = brief.toneOfVoice ? JSON.parse(brief.toneOfVoice) : [];
    if (!Array.isArray(parsed) || !parsed.length) return '';
    return parsed.filter((t) => TONE_LABELS[t]).map((t) => TONE_LABELS[t]).join(' & ');
  } catch (e) {
    return '';
  }
}

function formatSelectedTracks(brief) {
  return parseJsonArray(brief.selectedTracks);
}

// Word-level diff rendered as HTML (same removed/added/equal styling as
// the dashboard's own PromptVersionsClient compare view and the producer's
// downloadable PDF via lib/briefPdf.js) — used below so each variation in
// the confirmation email shows exactly what's different from the main
// script, not the whole variation script repeated verbatim.
function diffHtml(mainText, varText) {
  const tokens = diffWords(mainText, varText);
  if (!hasDiff(tokens)) {
    return '<span style="color:#6B675D; font-style:italic;">Nog identiek aan het hoofdscript.</span>';
  }
  return tokens.map((t) => {
    const safe = esc(t.text).replace(/\n/g, '<br>');
    if (t.type === 'removed') {
      return '<span style="text-decoration:line-through; color:#B06156; background:rgba(194,81,63,.08);">' + safe + '</span>';
    }
    if (t.type === 'added') {
      return '<span style="background:rgba(230,200,88,.4); color:#1D1D1D; font-weight:600; border-radius:3px;">' + safe + '</span>';
    }
    return safe;
  }).join('');
}

// Shared by the client confirmation and the delivery email — the same field
// table and script block go to both. The script label reads generically
// ("Script") here rather than "Jouw script" so it works verbatim in either.
// `opts.trackOverride`, when passed (used by the final-delivery email —
// see buildDeliveryEmailHtml), replaces the "Gekozen muziek" row with a
// single specific track instead of listing all of the client's (up to 3)
// candidates — see finalTrackOf() in components/flowData.js for why. Pass
// `undefined` (the default, i.e. simply omit opts) to keep the normal
// all-candidates behavior used by the client confirmation and team-inbox
// emails.
function buildOverviewFields(brief, opts) {
  const spotLength = brief.hoofdspotLength || '20';
  const scriptText = (brief.editedScript !== null && brief.editedScript !== undefined) ? brief.editedScript : (brief.generatedScript || '');
  const voiceLabel = brief.selectedVoiceLabel || '';
  const tracks = formatSelectedTracks(brief);
  const tones = formatTones(brief);
  const disclaimerText = brief.disclaimerText && brief.disclaimerText.trim() ? brief.disclaimerText.trim() : '';

  const rows = [];
  rows.push(['Hoofdspot', esc(spotLength) + '″' + esc(variationsSummaryLabel(brief))]);
  rows.push(['Impressies', esc(formatImpressions(brief))]);
  if (audienceSummary(brief)) rows.push(['Doelgroep', esc(audienceSummary(brief))]);
  rows.push(['Eerste uitzending', esc(formatAirDate(brief))]);
  if (tones) rows.push(['Toon van stem', esc(tones)]);
  rows.push(['Gekozen stem', voiceLabel ? esc(voiceLabel) : 'Nog niet gekozen']);
  const trackOverridePassed = opts && Object.prototype.hasOwnProperty.call(opts, 'trackOverride');
  // Extra voices (and their part and music) are only listed in the delivery email, where the invoice and the spot depend on them.
  const extraLines = trackOverridePassed ? extraVoiceLines(brief) : [];
  if (extraLines.length) rows.push(['Extra stemmen', extraLines.map((l) => esc(l)).join('<br>')]);
  const musicValue = trackOverridePassed
    ? (opts.trackOverride ? esc(opts.trackOverride.title) + (opts.trackOverride.artist ? ' (' + esc(opts.trackOverride.artist) + ')' : '') : 'Nog niet vastgelegd welke track definitief gebruikt is')
    : (tracks.length ? tracks.map((t) => esc(t.title) + (t.playlistName ? ' (' + esc(t.playlistName) + ')' : '')).join('<br>') : 'Nog niet gekozen');
  rows.push(['Gekozen muziek', musicValue]);

  const rowsHtml = rows.map(([label, value]) =>
    '<tr>' +
      '<td style="padding:8px 0; font-size:12.5px; color:#6B675D; vertical-align:top; white-space:nowrap; padding-right:16px;">' + label + '</td>' +
      '<td style="padding:8px 0; font-size:13.5px; color:#1D1D1D;">' + value + '</td>' +
    '</tr>'
  ).join('');

  const scriptBlock = scriptText
    ? '<div style="margin-top:22px; background:#FBF9EC; border:1px solid #EAE3C4; border-radius:12px; padding:18px 20px;">' +
        '<div style="font-size:11px; letter-spacing:.06em; text-transform:uppercase; color:#383209; font-weight:600;">Script</div>' +
        '<div style="margin-top:8px; background:#FFF8D9; border-left:3px solid #E6C858; border-radius:6px; padding:10px 12px; font-size:14.5px; font-weight:600; line-height:1.6; color:#1D1D1D;">' + esc(scriptText).replace(/\n/g, '<br>') + '</div>' +
      '</div>'
    : '';

  // Variation(s), shown as what's different from the main script above
  // (same word-level diff as the dashboard's producer PDF), not the full
  // variation text again — this used to be missing from the confirmation
  // email entirely even when the client had requested one or more.
  const variationCount = variationsCountOf(brief);
  const variationScripts = parseVariationScripts(brief);
  let variationBlocks = '';
  for (let i = 0; i < variationCount; i++) {
    const varText = variationScripts[i] !== undefined ? variationScripts[i] : scriptText;
    if (!varText) continue;
    const infoLabel = variationInfoLabel(parseVariationInfo(brief)[i]);
    const label = (variationCount > 1 ? 'Variatie ' + (i + 1) : 'Variatie') + (infoLabel ? ' · ' + infoLabel : '') + ': wat verschilt';
    variationBlocks +=
      '<div style="margin-top:12px; background:#FBF9EC; border:1px solid #EAE3C4; border-radius:12px; padding:18px 20px;">' +
        '<div style="font-size:11px; letter-spacing:.06em; text-transform:uppercase; color:#383209; font-weight:600;">' + esc(label) + '</div>' +
        '<div style="margin-top:8px; font-size:14px; line-height:1.6; color:#1D1D1D;">' + diffHtml(scriptText, varText) + '</div>' +
      '</div>';
  }

  // The client's own required text/disclaimer (brief.disclaimerText, filled
  // in on the details step) — called out in its own red-tinted box rather
  // than folded into the field table, so it can't be skimmed past. This is
  // the exact thing that used to disappear the moment a brief was
  // submitted: the overview page swaps to a "thank you" view with no trace
  // of it, and this email never included it either — see buildTermsBlock
  // for the other half of the fix (the fixed Voorwaarden terms).
  const disclaimerBlock = disclaimerText
    ? '<div style="margin-top:14px; background:#FBF3F1; border:1px solid #E3B8AF; border-radius:12px; padding:16px 20px;">' +
        '<div style="font-size:11px; letter-spacing:.06em; text-transform:uppercase; color:#8A2E1E; font-weight:600;">Verplichte tekst / disclaimer</div>' +
        '<div style="margin-top:8px; font-size:13.5px; line-height:1.6; color:#1D1D1D;">' + esc(disclaimerText).replace(/\n/g, '<br>') + '</div>' +
      '</div>'
    : '';

  return { rowsHtml, scriptBlock, variationBlocks, disclaimerBlock };
}

// The same fixed terms shown in the "Voorwaarden" box on the overview step
// right before a client submits (app/brief/[id]/overview/page.js) — kept
// here as a literal copy so the confirmation email is a permanent written
// record of exactly what they agreed to, since the in-app version is only
// ever shown pre-submit. If the wording on the overview page changes, this
// needs to change with it.
function buildTermsBlock(brief) {
  const items = [
    'Het gebruiksrecht op de gekozen voice-over en muziek geldt uitsluitend voor deze specifieke productie, zonder recht op verlenging of hergebruik in toekomstige producties.',
    'Brengt de klant na goedkeuring en opname van het script alsnog wijzigingen aan, dan worden de kosten van de daaruit voortvloeiende heropname(s) apart in rekening gebracht.',
    'TFA aanvaardt geen aansprakelijkheid voor vertraging in de levering wanneer deze het gevolg is van het uitblijven van tijdige goedkeuring of feedback van de klant.',
    ipRightsDisclaimerText(),
    revisionDisclaimerText(brief),
  ];
  return (
    '<div style="margin-top:14px; background:#F7F6F1; border:1px solid #E3E0D5; border-radius:12px; padding:16px 20px;">' +
      '<div style="font-size:12px; font-weight:600; color:#1D1D1D;">Voorwaarden</div>' +
      '<ul style="margin:8px 0 0; padding-left:18px; font-size:12px; line-height:1.6; color:#5C5850;">' +
        items.map((t) => '<li style="margin-bottom:5px;">' + esc(t) + '</li>').join('') +
      '</ul>' +
    '</div>'
  );
}

// Partner co-branding in client-facing emails: when the brief came in through
// an agency with a logo (Advision Media), the header shows
// "TFA SpotFlow | <partner logo>". Emails need an absolute https URL, so a
// bundled /agency-logos/... path is resolved against the app's origin (taken
// from any link we already have for this email).
function absoluteLogoUrl(logo, hintUrl) {
  if (!logo) return '';
  if (/^https:\/\//.test(logo)) return logo;
  try { return new URL(hintUrl).origin + logo; } catch (e) { return ''; }
}

// One rule for every client email: all communication stays in SpotFlow.
// Replies to these emails are not read, so we never invite one.
const NO_REPLY_SENTENCE = 'Antwoorden op deze e-mail lezen we niet. Reageer via de knop hierboven, dan staat alles op één plek.';
const NO_REPLY_FOOT = '<p style="margin-top:22px; font-size:12.5px; line-height:1.6; color:#6B675D;">' + NO_REPLY_SENTENCE + '</p>';

function brandHeaderHtml(brief, hintUrl) {
  const logo = absoluteLogoUrl(brief && brief.agencyLogoLight, hintUrl);
  if (!logo) return '<div style="font-size:11px; letter-spacing:.09em; text-transform:uppercase; color:#B08B00; font-weight:700;">TFA SpotFlow</div>';
  // Co-branded: SpotFlow wordmark left, "in samenwerking met" + partner logo
  // right, on ONE shared baseline with equal wordmark size (same rule as the
  // app, see components/PartnerBadge.js). Logo is 38px high: its wordmark
  // baseline sits 50.4% down, so it hangs 19px below the text baseline.
  return '<table role="presentation" width="100%" style="border-collapse:collapse;"><tr>' +
    '<td style="vertical-align:baseline; font-size:20px; font-weight:600; letter-spacing:-0.01em; color:#1D1D1D; font-family:Arial, Helvetica, sans-serif;">' +
      '<span style="color:#6E5410;">TFA</span> SpotFlow</td>' +
    '<td style="vertical-align:baseline; text-align:right; font-size:10px;">' +
      '<span style="font-size:10px; letter-spacing:.08em; text-transform:uppercase; color:#6B675D;">in samenwerking met</span>&nbsp;&nbsp;' +
      '<img src="' + esc(logo) + '" alt="' + esc((brief && brief.agencyName) || '') + '" height="38" style="height:38px; width:auto; border:0; vertical-align:-19px;">' +
    '</td>' +
    '</tr></table>';
}

function partnerFooterHtml(brief) {
  return brief && brief.agencyLogoLight && brief.agencyName
    ? '<p style="margin:4px 0 0; font-size:11.5px; color:#6B675D;">TFA Studios in samenwerking met ' + esc(brief.agencyName) + '</p>'
    : '';
}

// True when the client changed the script (or a variation) after TFA's
// proposals and TFA hasn't signed that off yet. The confirmation then must
// NOT read as an approval of the script: TFA still checks the changes.
function scriptUnderCheck(brief) {
  if (brief.scriptAuditStatus === 'approved') return false;
  return scriptChangesOf(brief).any;
}

function buildEmailHtml(brief, appUrl) {
  const underCheck = scriptUnderCheck(brief);
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'jouw bedrijf';
  const { rowsHtml: fieldsHtml, scriptBlock, variationBlocks, disclaimerBlock } = buildOverviewFields(brief);
  const rowsHtml = '<tr>' +
      '<td style="padding:8px 0; font-size:12.5px; color:#6B675D; vertical-align:top; white-space:nowrap; padding-right:16px;">Bedrijf</td>' +
      '<td style="padding:8px 0; font-size:13.5px; color:#1D1D1D;">' + esc(companyName) + '</td>' +
    '</tr>' + fieldsHtml;

  // Link into the client's own status & review page (app/brief/[id]/review)
  // instead of back to the overview step — the overview step is a one-time
  // submission form, and once it's been submitted there's nothing left to
  // see there but a bare "thank you" message. The review page is the
  // client's actual ongoing dashboard: it shows production progress while
  // TFA is still working, then the Frame.io link and approve/feedback
  // actions once a version is ready, so it's the one link worth giving a
  // client who closed the tab and wants to check in later.
  const reviewUrl = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + '/review' : '';
  const reviewLink = reviewUrl
    ? '<a href="' + esc(reviewUrl) + '" style="display:inline-block; margin-top:22px; background:#E6C858; color:#1D1D1D; font-weight:700; font-size:14px; text-decoration:none; padding:13px 22px; border-radius:8px;">Bekijk status & review</a>'
    : '';

  return (
    '<!doctype html><html lang="nl"><head><meta charset="utf-8"></head>' +
    '<body style="margin:0; padding:0; background:#DEDCD7; font-family:Arial, Helvetica, sans-serif;">' +
      '<div style="max-width:560px; margin:0 auto; padding:32px 20px;">' +
        '<div style="background:#FFFFFF; border-radius:16px; padding:36px 32px;">' +
          brandHeaderHtml(brief, appUrl) +
          '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">Bedankt, ' + esc(companyName) + '!</h1>' +
          '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 20px;">' +
            'Fijn, je hebt alles bevestigd: het script, de stem en de muziek. We hebben alles hieronder nog even voor je op een rijtje gezet. TFA gaat er nu mee de studio in en je hoort van je producer zodra er nieuws is.' +
          '</p>' +
          '<table style="width:100%; border-collapse:collapse;">' + rowsHtml + '</table>' +
          scriptBlock +
          variationBlocks +
          disclaimerBlock +
          buildTermsBlock(brief) +
          reviewLink +
          '<p style="margin-top:26px; font-size:12.5px; line-height:1.6; color:#6B675D;">' +
            (reviewUrl
              ? 'Via de knop hierboven kun je op elk moment de status van je project bekijken en zodra er een versie klaarstaat kun je daar ook meteen beluisteren en reageren. Antwoorden op deze e-mail lezen we niet. Alles volg je via die knop.'
              : 'Antwoorden op deze e-mail lezen we niet.') +
          '</p>' +
          '<p style="margin-top:18px; font-size:12px; color:#6B675D;">Met vriendelijke groet, Het TFA-team</p>' +
          partnerFooterHtml(brief) +
        '</div>' +
      '</div>' +
    '</body></html>'
  );
}

async function sendViaResend(to, subject, html) {
  const res = await fetchWithRetry('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + RESEND_API_KEY,
    },
    body: JSON.stringify({
      from: SENDER_EMAIL,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
    }),
  }, { timeoutMs: 15000, retries: 2 });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error('Resend API error ' + res.status + ': ' + body.slice(0, 300));
  }
  const data = await res.json().catch(() => ({}));
  return (data && data.id) || '';
}

async function writeFallbackRow(briefId, to, subject, html) {
  await insertSentEmail({ id: nanoid(12), briefId, to: to || '', subject, html });
  console.log('[email] Not sent through Resend — saved the email as a sent_emails row instead (brief ' + briefId + ').');
}

// Never throws. The log is what lets a producer see per brief whether an
// email really arrived (see lib/emailLog.js and the Resend webhook).
async function recordEmail(entry) {
  try { await logEmail(entry); } catch (err) { console.error('[email] Could not write the email log:', err && err.message); }
}

// The one way every email leaves the app: sent through Resend when it is
// configured and there is an address, logged either way, and stored as a
// sent_emails row when it could not be sent. Resolves to true only when Resend
// accepted it; never throws, so a mail problem can never block the action
// that triggered it.
async function dispatchEmail(briefId, kind, to, subject, html, team) {
  const list = (Array.isArray(to) ? to : [to]).map((x) => String(x || '').trim()).filter(Boolean);
  let sent = false;
  let reason = '';
  if (RESEND_API_KEY && list.length) {
    try {
      const resendId = await sendViaResend(list, subject, html);
      await recordEmail({ briefId, kind, to: list, subject, resendId, status: 'sent' });
      console.log('[email] ' + kind + ' email sent to ' + list.join(', ') + '.');
      sent = true;
    } catch (err) {
      console.error('[email] ' + kind + ' email via Resend failed, falling back to DB row:', err.message);
      reason = err.message;
      await recordEmail({ briefId, kind, to: list, subject, status: 'failed', detail: err.message });
    }
  } else {
    reason = !list.length ? 'Geen e-mailadres bekend' : 'E-mail is niet geconfigureerd (RESEND_API_KEY)';
    await recordEmail({ briefId, kind, to: list, subject, status: 'not_sent', detail: reason });
  }
  if (!sent) {
    try {
      await writeFallbackRow(briefId, list.join(', '), subject, html);
    } catch (err) {
      console.error('[email] Failed to save fallback row for ' + kind + ':', err.message);
    }
  }
  // Mails the team sends on purpose tell the rest of the team in Slack, with
  // the real outcome. Mails that go out by themselves when a client acts do not
  // pass `team`: those already have their own Slack message.
  if (team && team.brief) {
    await notifyEmailOutcome(team.brief, { label: team.label, to: list, ok: sent, reason, note: team.note, failNote: team.failNote }, team.dashboardUrl);
  }
  return sent;
}

function buildResumeLinkHtml(brief, resumeUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'jouw commercial';
  return (
    '<!doctype html><html lang="nl"><head><meta charset="utf-8"></head>' +
    '<body style="margin:0; padding:0; background:#DEDCD7; font-family:Arial, Helvetica, sans-serif;">' +
      '<div style="max-width:560px; margin:0 auto; padding:32px 20px;">' +
        '<div style="background:#FFFFFF; border-radius:16px; padding:36px 32px;">' +
          brandHeaderHtml(brief, resumeUrl) +
          '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">Ga verder met ' + esc(companyName) + '</h1>' +
          '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 22px;">' +
            'Alles wat je tot nu toe hebt ingevuld staat klaar. Klik op de knop hieronder om verder te gaan waar je gebleven was.' +
          '</p>' +
          '<a href="' + esc(resumeUrl) + '" style="display:inline-block; background:#E6C858; color:#1D1D1D; font-weight:700; font-size:14px; text-decoration:none; padding:13px 22px; border-radius:8px;">Verder gaan met mijn aanvraag</a>' +
          '<p style="margin-top:26px; font-size:12.5px; line-height:1.6; color:#6B675D;">' +
            'Werkt de knop niet? Kopieer dan deze link: ' + esc(resumeUrl) +
          '</p>' +
          '<p style="margin-top:18px; font-size:12px; color:#6B675D;">Met vriendelijke groet, Het TFA-team</p>' +
        '</div>' +
      '</div>' +
    '</body></html>'
  );
}

// Sends the client a link back to their in-progress brief so they can pick
// up later without having to bookmark the URL themselves — every field
// already autosaves as they go, so this just re-delivers the way back in.
// Same never-throws, tiered-fallback shape as sendConfirmationEmail.
export async function sendResumeLinkEmail(brief, to, resumeUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  const subject = 'Ga verder met je commercial-aanvraag: ' + companyName;
  const sent = await dispatchEmail(brief.id, 'Doorgaan-link', (to || '').trim(), subject, buildResumeLinkHtml(brief, resumeUrl));
  return { ok: sent || !RESEND_API_KEY };
}

// Always resolves — never throws. A broken key, an unreachable provider, or
// a missing config never blocks a client's submission from succeeding.
// appUrl (the request's own origin — see app/api/briefs/[id]/route.js) lets
// the email link back to the client's own overview page inside the app.
export async function sendConfirmationEmail(brief, appUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  const subject = scriptUnderCheck(brief) ? 'We hebben je keuzes ontvangen, het script wordt nog gecontroleerd: ' + companyName : 'Je commercial is bevestigd bij TFA: ' + companyName;
  await dispatchEmail(brief.id, 'Bevestiging', recipientsFor(brief), subject, buildEmailHtml(brief, appUrl));
}


// ---------------------------------------------------------------------------
// Copywriter-workflow emails (see briefStageOf in components/flowData.js).
// 1) "brief received" — right after the client sends their brief (step 3):
//    sets the expectation that a copywriter now writes the script proposals
//    and that they'll get another email once those are ready.
// 2) "scripts ready" — when a producer releases the reviewed drafts from the
//    dashboard: the client's way back into the form to choose script, voice
//    and music.
// The existing sendConfirmationEmail (full overview + terms) now fires at the
// very end instead, when the client confirms everything.
// ---------------------------------------------------------------------------
function emailShell(innerHtml, brief, hintUrl, signoff) {
  return (
    '<!doctype html><html lang="nl"><head><meta charset="utf-8"></head>' +
    '<body style="margin:0; padding:0; background:#DEDCD7; font-family:Arial, Helvetica, sans-serif;">' +
      '<div style="max-width:560px; margin:0 auto; padding:32px 20px;">' +
        '<div style="background:#FFFFFF; border-radius:16px; padding:36px 32px;">' +
          brandHeaderHtml(brief, hintUrl) +
          innerHtml +
          '<p style="margin-top:18px; font-size:12px; color:#6B675D;">' + esc(signoff || 'Met vriendelijke groet, Het TFA-team') + '</p>' +
        '</div>' +
      '</div>' +
    '</body></html>'
  );
}

function emailButton(url, label) {
  return '<a href="' + esc(url) + '" style="display:inline-block; margin-top:22px; background:#E6C858; color:#1D1D1D; font-weight:700; font-size:14px; text-decoration:none; padding:13px 22px; border-radius:8px;">' + esc(label) + '</a>';
}

async function deliverEmail(brief, subject, html, logLabel) {
  await dispatchEmail(brief.id, logLabel, recipientsFor(brief), subject, html);
}

function buildBriefReceivedHtml(brief, appUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'jouw bedrijf';
  const rows = [
    ['Bedrijf', esc(companyName)],
    ['Hoofdspot', esc(brief.hoofdspotLength || '20') + '″' + esc(variationsSummaryLabel(brief))],
    ['Impressies', esc(formatImpressions(brief))],
    ...(audienceSummary(brief) ? [['Doelgroep', esc(audienceSummary(brief))]] : []),
    ['Eerste uitzending', esc(formatAirDate(brief))],
  ];
  const tones = formatTones(brief);
  if (tones) rows.push(['Gewenste toon', esc(tones)]);
  const rowsHtml = rows.map(([label, value]) =>
    '<tr>' +
      '<td style="padding:8px 0; font-size:12.5px; color:#6B675D; vertical-align:top; white-space:nowrap; padding-right:16px;">' + label + '</td>' +
      '<td style="padding:8px 0; font-size:13.5px; color:#1D1D1D;">' + value + '</td>' +
    '</tr>'
  ).join('');
  const statusUrl = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + '/review' : '';
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">Bedankt, ' + esc(companyName) + '!</h1>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 20px;">' +
      'Je brief is bij ons binnengekomen. Een copywriter van TFA gaat er nu mee aan de slag en schrijft een aantal scriptvoorstellen op maat. Dat vraagt even de tijd, want een goed script schrijf je niet in een paar seconden.' +
    '</p>' +
    '<table style="width:100%; border-collapse:collapse;">' + rowsHtml + '</table>' +
    '<div style="margin-top:22px; background:#FBF9EC; border:1px solid #EAE3C4; border-radius:12px; padding:16px 20px; font-size:13.5px; line-height:1.6; color:#1D1D1D;">' +
      '<strong>Wat gebeurt er nu?</strong><br>' +
      '1. Onze copywriter schrijft je scriptvoorstellen.<br>' +
      '2. Zodra ze klaarstaan, krijg je van ons een e-mail.<br>' +
      '3. Jij kiest het script dat het beste past en kiest daarna de stem en de muziek.' +
    '</div>' +
    (statusUrl ? emailButton(statusUrl, 'Bekijk de status') : '') +
    '<p style="margin-top:26px; font-size:12.5px; line-height:1.6; color:#6B675D;">Antwoorden op deze e-mail lezen we niet.' + (statusUrl ? ' Alles volg je via de knop hierboven.' : '') + '</p>',
    brief, appUrl
  );
}

export async function sendBriefReceivedEmail(brief, appUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  const subject = 'We hebben je brief ontvangen: ' + companyName;
  await deliverEmail(brief, subject, buildBriefReceivedHtml(brief, appUrl), 'Brief ontvangen');
}

function hasRecommendation(brief) {
  try {
    const hist = JSON.parse(brief.scriptHistory || '[]');
    return Array.isArray(hist) && hist.length > 1 && hist.some((h) => h.recommended);
  } catch (e) {
    return false;
  }
}

function buildScriptsReadyHtml(brief, scriptUrl, updated) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'jouw commercial';
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">' + (updated ? 'Je scriptvoorstellen zijn bijgewerkt' : 'Je scriptvoorstellen staan klaar') + '</h1>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 20px;">' +
      (updated
        ? 'We hebben de scriptvoorstellen voor ' + esc(companyName) + ' bijgewerkt. Bekijk de nieuwe versies, kies de versie die het beste bij je past (of laat weten wat er nog anders moet) en kies daarna de stem en de muziek voor je commercial.'
        : 'Onze copywriter heeft voor ' + esc(companyName) + ' een aantal scriptvoorstellen geschreven. Kies de versie die het beste bij je past, of laat weten wat er anders moet, en kies daarna de stem en de muziek voor je commercial.') +
    '</p>' +
    (hasRecommendation(brief) ? '<p style="font-size:13.5px; line-height:1.6; color:#5C5850; margin:0 0 20px;">Op basis van onze ervaring met wat goed werkt op de radio hebben we bij een van de voorstellen aangegeven waar wij naar neigen en waarom. Jij kiest uiteraard zelf.</p>' : '') +
    (scriptUrl ? emailButton(scriptUrl, 'Bekijk je scriptvoorstellen') : '') +
    (scriptUrl ? '<p style="margin-top:26px; font-size:12.5px; line-height:1.6; color:#6B675D;">Werkt de knop niet? Kopieer dan deze link: ' + esc(scriptUrl) + '</p>' : '') + NO_REPLY_FOOT,
    brief, scriptUrl
  );
}

// sent / withheld: how many proposals went to the client and how many were
// held back, so the team sees that the client now has to choose.
export async function sendScriptsReadyEmail(brief, appUrl, { sent, withheld, dashboardUrl, updated } = {}) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  const subject = (updated ? 'Je scriptvoorstellen zijn bijgewerkt: ' : 'Je scriptvoorstellen staan klaar: ') + companyName;
  const scriptUrl = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + '/script' : '';
  const count = (n) => n + ' script' + (n === 1 ? '' : 's');
  const note = typeof sent === 'number'
    ? count(sent) + ' verstuurd' + (withheld ? ', ' + withheld + ' niet verstuurd' : '') + '. De klant kan nu kiezen.'
    : 'De klant kan nu kiezen.';
  await dispatchEmail(brief.id, 'Scripts klaar', recipientsFor(brief), subject, buildScriptsReadyHtml(brief, scriptUrl, updated), {
    brief, label: updated ? 'Bijgewerkte scripts naar klant' : 'Scripts naar klant', note, dashboardUrl,
    failNote: 'De scripts zijn wel vrijgegeven, maar de klant heeft de e-mail niet gekregen. Stuur de klant de link zelf.',
  });
}

// ---------------------------------------------------------------------------
// Post-production review workflow emails — see lib/db.js's addReviewRound/
// addReviewFeedback/approveReview and app/brief/[id]/review/page.js. All
// follow the same never-throws, tiered-fallback shape as the emails above.

// Turns a round's 'YYYY-MM-DD' folderDate into a Dutch long date ("8
// september 2026") for use in email copy — every review email below refers
// to the DATED FOLDER a round represents (see the reviewRounds comment in
// lib/db.js), not a separate link, since it's the same Frame.io link every
// round.
function formatFolderDate(folderDate) {
  if (!folderDate) return '';
  const d = new Date(folderDate + 'T00:00:00');
  if (isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  } catch (e) {
    return folderDate;
  }
}

// One-line label for a round: "map van 8 september 2026", plus its note in
// parentheses if the producer added one.
function roundLabel(round) {
  if (!round) return '';
  const dateLabel = formatFolderDate(round.folderDate);
  const base = dateLabel ? 'map van ' + dateLabel : '';
  if (round.note && round.note.trim()) {
    return base ? base + ' (' + round.note.trim() + ')' : round.note.trim();
  }
  return base;
}

function buildReviewReadyHtml(brief, reviewUrl, round) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'jouw commercial';
  const label = roundLabel(round);
  // Same producer-written note shown on the review page itself (a distinct
  // block, not just folded into the round label parenthetically) — typed
  // in the dashboard when this round's Frame.io link was shared.
  const noteBlock = round && round.note && round.note.trim()
    ? '<div style="margin-top:18px; background:#FBF9EC; border:1px solid #EAE3C4; border-radius:10px; padding:14px 16px; font-size:13.5px; line-height:1.55; color:#1D1D1D;">' +
        '<strong>📝 Notitie van TFA:</strong> ' + esc(round.note.trim()) +
      '</div>'
    : '';
  return (
    '<!doctype html><html lang="nl"><head><meta charset="utf-8"></head>' +
    '<body style="margin:0; padding:0; background:#DEDCD7; font-family:Arial, Helvetica, sans-serif;">' +
      '<div style="max-width:560px; margin:0 auto; padding:32px 20px;">' +
        '<div style="background:#FFFFFF; border-radius:16px; padding:36px 32px;">' +
          brandHeaderHtml(brief, reviewUrl) +
          '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">Je commercial staat klaar om te bekijken</h1>' +
          '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 22px;">' +
            'De productie van ' + esc(companyName) + ' is klaar voor jouw review' + (label ? ' (' + esc(label) + ')' : '') + '. Luister via de link en geef je feedback of goedkeuring op de SpotFlow-pagina. Reacties in Frame.io zien we niet.' +
          '</p>' +
          '<a href="' + esc(reviewUrl) + '" style="display:inline-block; background:#E6C858; color:#1D1D1D; font-weight:700; font-size:14px; text-decoration:none; padding:13px 22px; border-radius:8px;">Bekijk en reageer</a>' +
          noteBlock +
          '<p style="margin-top:26px; font-size:12.5px; line-height:1.6; color:#6B675D;">' +
            'Werkt de knop niet? Kopieer dan deze link: ' + esc(reviewUrl) +
          '</p>' +
          NO_REPLY_FOOT +
          '<p style="margin-top:18px; font-size:12px; color:#6B675D;">Met vriendelijke groet, Het TFA-team</p>' +
        '</div>' +
      '</div>' +
    '</body></html>'
  );
}

// Sent to the client when a producer shares a new review round (a fresh
// dated folder inside the brief's Frame.io link) — the "your round is
// ready" ping, modeled directly on sendResumeLinkEmail above. `round` is the
// round object just created (see app/api/dashboard/briefs/[id]/review-round)
// — optional, only used to mention its folder date/note in the copy.
export async function sendReviewReadyEmail(brief, reviewUrl, round, dashboardUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  const subject = 'Je commercial staat klaar om te bekijken: ' + companyName;
  await dispatchEmail(brief.id, 'Review klaar', recipientsFor(brief), subject, buildReviewReadyHtml(brief, reviewUrl, round), {
    brief, label: 'Review-ronde', note: 'De klant kan de commercial nu beoordelen.', dashboardUrl,
  });
}

// The dashboard's "Uitlevering" tab (see DashboardClient.js) — appears once
// the client has approved, lets a producer paste the final WAV Frame.io
// link plus a recipient email, and fires this the moment they hit send.
// Deliberately generic (not Advision-specific): the recipient is whoever
// the producer typed/picked, so the same flow works for a different agency
// or a client directly later without any code change. Reuses the same
// field table as the client confirmation/team-inbox emails
// (buildOverviewFields) so whoever receives this — an external production
// partner, an accountant, anyone — gets the full picture (script, voice,
// music) in one place rather than just a bare link, but with the music row
// narrowed to the one track actually used (see finalTrackOf in
// components/flowData.js) instead of all of the client's candidates.
function buildDeliveryEmailHtml(brief, deliveryLink) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'Onbekend bedrijf';
  const track = finalTrackOf(brief);
  const { rowsHtml, scriptBlock, variationBlocks } = buildOverviewFields(brief, { trackOverride: track });
  return (
    '<!doctype html><html lang="nl"><head><meta charset="utf-8"></head>' +
    '<body style="margin:0; padding:0; background:#DEDCD7; font-family:Arial, Helvetica, sans-serif;">' +
      '<div style="max-width:560px; margin:0 auto; padding:32px 20px;">' +
        '<div style="background:#FFFFFF; border-radius:16px; padding:36px 32px;">' +
          '<div style="font-size:11px; letter-spacing:.09em; text-transform:uppercase; color:#B08B00; font-weight:700;">TFA SpotFlow</div>' +
          '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">' + esc(companyName) + ': definitieve levering</h1>' +
          '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 20px;">De klant heeft dit traject goedgekeurd. Hieronder een overzicht van de productie; de definitieve WAV-bestanden staan klaar via de link onderaan.</p>' +
          '<table style="width:100%; border-collapse:collapse;">' + rowsHtml + '</table>' +
          scriptBlock +
          variationBlocks +
          '<div style="margin-top:22px;">' +
            '<a href="' + esc(deliveryLink || '') + '" style="display:inline-block; background:#E6C858; color:#1D1D1D; font-weight:700; font-size:14px; text-decoration:none; padding:13px 22px; border-radius:8px;">Open in Frame.io</a>' +
          '</div>' +
          '<p style="margin-top:18px; font-size:12px; color:#6B675D;">Met vriendelijke groet, TFA SpotFlow</p>' +
        '</div>' +
      '</div>' +
    '</body></html>'
  );
}

// Fires the moment a producer sends the "Uitlevering" tab — never throws
// (same philosophy as every other email here), so a bad recipient address
// or a Resend hiccup can't undo the link/recipient already having been
// saved on the brief by saveDelivery() in lib/db.js.
export async function sendDeliveryEmail(brief, deliveryLink, recipientEmail, dashboardUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'Onbekend bedrijf';
  const to = (recipientEmail || '').trim();
  if (!to) return;
  await dispatchEmail(brief.id, 'Levering', to, 'Definitieve levering: ' + companyName, buildDeliveryEmailHtml(brief, deliveryLink), {
    brief, label: 'Definitieve levering', note: deliveryLink ? '<' + deliveryLink + '|Open in Frame.io>' : '', dashboardUrl,
    failNote: 'De ontvanger heeft de levering niet gekregen. Verstuur opnieuw via het tabblad Uitlevering van de brief.',
  });
}


// ---------------------------------------------------------------------------
// Script check emails. After the client confirms everything, TFA reads the
// changes the client made to the script. Two possible follow-ups from the
// dashboard: a counter proposal (below) or a short "approved" note.
// ---------------------------------------------------------------------------
function buildScriptCounterHtml(brief, url) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'jouw commercial';
  const note = (brief.scriptAuditNote || '').trim();
  const counter = (brief.scriptCounterText || '').trim();
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">We hebben een voorstel voor je script</h1>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 16px;">' +
      'Bedankt voor je aanpassingen aan het script van ' + esc(companyName) + '. We hebben ernaar gekeken en willen graag iets met je afstemmen voordat we verdergaan.' +
    '</p>' +
    (note ? '<div style="margin:0 0 14px; background:#FBF9EC; border:1px solid #EAE3C4; border-radius:10px; padding:12px 14px; font-size:13.5px; line-height:1.6; color:#1D1D1D;">' + esc(note).replace(/\n/g, '<br>') + '</div>' : '') +
    (counter ? '<div style="margin:0 0 16px;"><div style="font-size:11px; letter-spacing:.06em; text-transform:uppercase; color:#383209; font-weight:600;">Ons voorstel voor de tekst</div><div style="margin-top:8px; background:#FFF8D9; border-left:3px solid #E6C858; border-radius:6px; padding:10px 12px; font-size:14.5px; font-weight:600; line-height:1.6; color:#1D1D1D;">' + esc(counter).replace(/\n/g, '<br>') + '</div></div>' : '') +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 4px;">Je kunt ons voorstel met één klik overnemen, of laten weten wat je liever hebt.</p>' +
    (url ? emailButton(url, 'Bekijk ons voorstel') : '') +
    NO_REPLY_FOOT,
    brief, url
  );
}

export async function sendScriptCounterEmail(brief, appUrl, dashboardUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  const url = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + '/overview' : '';
  await dispatchEmail(brief.id, 'Tegenvoorstel script', recipientsFor(brief), 'We hebben een voorstel voor je script: ' + companyName, buildScriptCounterHtml(brief, url), {
    brief, label: 'Tegenvoorstel voor het script', note: 'De klant kan het voorstel nu bekijken.', dashboardUrl,
  });
}


// ---------------------------------------------------------------------------
// A message from TFA to the client, written in the dashboard (Berichten tab).
// The whole conversation stays in SpotFlow: the email only carries the text and
// a button to the client's own page, where they read it in context and reply.
// Replying to the email itself is not read, and the mail says so.
export function buildClientMessageHtml(brief, message, url) {
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je commercial';
  const quoted = esc(message.text).replace(/\n/g, '<br>');
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">Een bericht over ' + esc(company) + '</h1>' +
    '<p style="font-size:13px; color:#6B675D; margin:0 0 14px;">' + esc(message.who && message.who !== 'TFA' ? message.who + ' van TFA' : 'TFA') + ' schreef:</p>' +
    '<div style="border-left:4px solid #E6C858; background:#FBF9EC; border-radius:4px 10px 10px 4px; padding:14px 16px; font-size:14px; line-height:1.65; color:#1D1D1D;">' + quoted + '</div>' +
    (url ? emailButton(url, 'Bekijk en reageer in SpotFlow') : '') +
    '<p style="margin-top:22px; font-size:12.5px; line-height:1.6; color:#6B675D;">Je kunt alleen via de knop reageren. Antwoorden op deze e-mail lezen wij niet.</p>' +
    (url ? '<p style="font-size:12.5px; line-height:1.6; color:#6B675D;">Werkt de knop niet? Kopieer dan deze link: ' + esc(url) + '</p>' : ''),
    brief, url, 'Groet, het TFA-team'
  );
}

// Resolves to true when the email went out. Goes to the main contact and the extra contacts.
export async function sendClientMessageEmail(brief, message, appUrl, dashboardUrl) {
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je commercial';
  const url = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + '/review#berichten' : '';
  return dispatchEmail(brief.id, 'Bericht aan klant', recipientsFor(brief), 'Bericht van TFA over ' + company, buildClientMessageHtml(brief, message, url), {
    brief, label: 'Bericht aan de klant', note: 'De klant kan het bericht lezen en reageren in SpotFlow.', failNote: 'Het bericht staat wel in SpotFlow, maar de e-mailmelding is niet aangekomen.', dashboardUrl,
  });
}

// The script was locked by TFA on the client's behalf after it was agreed in
// Berichten. One notice with the agreed text and a button to the next step: the
// client does not have to approve a second time.
export function buildScriptLockedHtml(brief, text, url, { variationsNext } = {}) {
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je commercial';
  const quoted = esc(text).replace(/\n/g, '<br>');
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">Het script voor ' + esc(company) + ' staat vast</h1>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 12px;">We hebben het script vastgezet zoals we het hebben besproken. Je hoeft het niet nog een keer goed te keuren.</p>' +
    '<div style="border-left:4px solid #E6C858; background:#FBF9EC; border-radius:4px 10px 10px 4px; padding:14px 16px; font-size:14px; line-height:1.65; color:#1D1D1D;">' + quoted + '</div>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:14px 0 0;">' + (variationsNext ? 'TFA maakt nu de variaties bij dit script. Je krijgt een e-mail zodra ze klaarstaan, dan kun je ze bekijken en verder met de stem en de muziek.' : 'Je kunt nu verder met de stem en de muziek.') + '</p>' +
    (url ? emailButton(url, variationsNext ? 'Bekijk de status' : 'Verder met stem en muziek') : '') + NO_REPLY_FOOT +
    (url ? '<p style="font-size:12.5px; line-height:1.6; color:#6B675D;">Werkt de knop niet? Kopieer dan deze link: ' + esc(url) + '</p>' : ''),
    brief, url, 'Groet, het TFA-team'
  );
}

export async function sendScriptLockedEmail(brief, text, appUrl, dashboardUrl, { variationsNext } = {}) {
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je commercial';
  const url = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + (variationsNext ? '/review' : '/voice') : '';
  return dispatchEmail(brief.id, 'Script vastgezet', recipientsFor(brief), 'Het script voor ' + company + ' staat vast', buildScriptLockedHtml(brief, text, url, { variationsNext }), {
    brief, label: 'Script vastgezet namens de klant', note: variationsNext ? 'De klant wacht nu op de variaties.' : 'De klant kan nu verder met de stem en de muziek.', failNote: 'Het script staat wel vast en in het gesprek, maar de e-mailmelding is niet aangekomen.', dashboardUrl,
  });
}

// The variations are ready for the client to look at (they chose a main script
// first; TFA wrote and checked the variations afterwards).
export function buildVariationsReadyHtml(brief, url) {
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je commercial';
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">De variaties voor ' + esc(company) + ' staan klaar</h1>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 12px;">We hebben de variaties geschreven bij het script dat je hebt gekozen. Bekijk ze in SpotFlow en geef aan of ze akkoord zijn. Daarna kies je de stem en de muziek.</p>' +
    (url ? emailButton(url, 'Bekijk de variaties') : '') + NO_REPLY_FOOT +
    (url ? '<p style="font-size:12.5px; line-height:1.6; color:#6B675D;">Werkt de knop niet? Kopieer dan deze link: ' + esc(url) + '</p>' : ''),
    brief, url, 'Groet, het TFA-team'
  );
}

export async function sendVariationsReadyEmail(brief, appUrl, dashboardUrl) {
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je commercial';
  const url = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + '/script/variations' : '';
  return dispatchEmail(brief.id, 'Variaties klaar', recipientsFor(brief), 'De variaties voor ' + company + ' staan klaar', buildVariationsReadyHtml(brief, url), {
    brief, label: 'Variaties naar klant', note: 'De klant kan de variaties nu bekijken en goedkeuren.', dashboardUrl,
    failNote: 'De variaties staan wel klaar voor de klant, maar de e-mail is niet aangekomen. Stuur de klant de link zelf.',
  });
}

// TFA's voice and music shortlist for a client we give extra attention. The mail
// names the picks and links to the client's own page, where they listen and choose.
export function buildSuggestionHtml(brief, info, url) {
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je commercial';
  const li = (items) => items.map((x) => '<li style="margin:2px 0;">' + esc(x) + '</li>').join('');
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">Ons voorstel voor de stem en muziek van ' + esc(company) + '</h1>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 10px;">We denken alvast mee over de stem en de muziek.' + (info.hasDemo ? ' Er staat ook een voorproefje voor je klaar.' : '') + ' Jij kiest zelf wat je het beste vindt.</p>' +
    (info.voices.length ? '<p style="font-size:13px; font-weight:700; color:#1D1D1D; margin:12px 0 2px;">Stem</p><ul style="margin:0; padding-left:18px; font-size:14px; color:#1D1D1D;">' + li(info.voices) + '</ul>' : '') +
    (info.tracks.length ? '<p style="font-size:13px; font-weight:700; color:#1D1D1D; margin:12px 0 2px;">Muziek</p><ul style="margin:0; padding-left:18px; font-size:14px; color:#1D1D1D;">' + li(info.tracks) + '</ul>' : '') +
    (info.note ? '<div style="border-left:4px solid #E6C858; background:#FBF9EC; border-radius:4px 10px 10px 4px; padding:12px 14px; margin-top:14px; font-size:14px; line-height:1.65; color:#1D1D1D;">' + esc(info.note).replace(/\n/g, '<br>') + '</div>' : '') +
    (url ? emailButton(url, 'Bekijk en kies in SpotFlow') : '') + NO_REPLY_FOOT +
    (url ? '<p style="font-size:12.5px; line-height:1.6; color:#6B675D;">Werkt de knop niet? Kopieer dan deze link: ' + esc(url) + '</p>' : ''),
    brief, url, 'Groet, het TFA-team'
  );
}

export async function sendSuggestionEmail(brief, info, appUrl, dashboardUrl) {
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je commercial';
  const url = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + '/voice' : '';
  return dispatchEmail(brief.id, 'Voorstel stem en muziek', recipientsFor(brief), 'Ons voorstel voor de stem en muziek van ' + company, buildSuggestionHtml(brief, info, url), {
    brief, label: 'Voorstel voor stem en muziek', note: 'De klant kan het voorstel bekijken en zelf kiezen.', failNote: 'Het voorstel staat wel klaar voor de klant, maar de e-mail is niet aangekomen. Stuur de link zelf door.', dashboardUrl,
  });
}

// ---------------------------------------------------------------------------
// Manual reminder ("Herinner klant"). Sent only when a producer clicks the
// button, to the main contact, and never automatically. One template for every
// step the client can be holding up; the link goes straight to that step.
const REMINDER_COPY = {
  brief: { subject: 'Rond je aanvraag voor {company} af', heading: 'Je aanvraag is bijna rond', body: 'Het scheelt nog een paar vragen. Maak je aanvraag voor {company} af, dan zorgen wij voor de rest.', button: 'Aanvraag afmaken' },
  script_single: { subject: 'Het script voor {company} ligt klaar', heading: 'Jouw script ligt klaar', body: 'Het script voor {company} staat klaar. Bevestig het en kies stem en muziek, dan gaan wij de studio in.', button: 'Bekijk mijn script' },
  script: { subject: 'Je scripts voor {company} liggen klaar', heading: 'Kies je script', body: 'De scripts voor {company} liggen klaar. Kies je favoriet en geef daarna je stem en muziek door, dan gaan wij aan de slag.', button: 'Kies mijn script' },
  counter: { subject: 'Ons voorstel voor het script van {company}', heading: 'Ons voorstel ligt klaar', body: 'We hebben een voorstel voor het script van {company}. Neem het met één klik over, dan gaan wij verder.', button: 'Bekijk ons voorstel' },
  review: { subject: 'De commercial voor {company} is klaar', heading: 'Tijd om te luisteren', body: 'Je commercial voor {company} is klaar. Luister en keur hem goed, dan leveren wij hem uit.', button: 'Luister en keur goed' },
};

export function buildReminderHtml(brief, kind, url) {
  const copy = REMINDER_COPY[reminderVariant(brief, kind)] || REMINDER_COPY.script;
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">' + esc(copy.heading) + '</h1>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 6px;">' + esc(copy.body.replace(/\{company\}/g, company)) + '</p>' +
    (url ? emailButton(url, copy.button) : '') +
    (url ? '<p style="margin-top:26px; font-size:12.5px; line-height:1.6; color:#6B675D;">Werkt de knop niet? Kopieer dan deze link: ' + esc(url) + '</p>' : '') + NO_REPLY_FOOT,
    brief, url, 'Groet, het TFA-team'
  );
}

// Resolves to { ok, to, reason }. Goes to the main contact only. Never throws.
export async function sendClientReminderEmail(brief, target, appUrl) {
  const to = (brief.contactEmail || '').trim();
  const company = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  const copy = REMINDER_COPY[reminderVariant(brief, target.kind)] || REMINDER_COPY.script;
  const url = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + target.path : '';
  const sent = await dispatchEmail(brief.id, 'Herinnering', to, copy.subject.replace(/\{company\}/g, company), buildReminderHtml(brief, target.kind, url));
  return { ok: sent, to, reason: sent ? '' : (RESEND_API_KEY ? 'De e-mail kon niet worden verstuurd.' : 'E-mail is niet geconfigureerd.') };
}

function buildScriptApprovedHtml(brief, url) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'jouw commercial';
  return emailShell(
    '<h1 style="font-family:Georgia, serif; font-weight:600; font-size:22px; margin:14px 0 4px; color:#1D1D1D;">Je script is akkoord</h1>' +
    '<p style="font-size:14px; line-height:1.6; color:#5C5850; margin:0 0 20px;">' +
      'We hebben je aanpassingen aan het script van ' + esc(companyName) + ' nagelezen en alles is akkoord. We gaan er nu mee de studio in en je hoort van je producer zodra er nieuws is.' +
    '</p>' +
    (url ? emailButton(url, 'Bekijk status & review') : '') + NO_REPLY_FOOT,
    brief, url
  );
}

export async function sendScriptApprovedEmail(brief, appUrl, dashboardUrl) {
  const companyName = (brief.companyName && brief.companyName.trim()) ? brief.companyName : 'je bedrijf';
  const url = appUrl ? appUrl.replace(/\/$/, '') + '/brief/' + brief.id + '/review' : '';
  await dispatchEmail(brief.id, 'Script akkoord', recipientsFor(brief), 'Je script is akkoord: ' + companyName, buildScriptApprovedHtml(brief, url), {
    brief, label: 'Bericht dat het script akkoord is', dashboardUrl,
  });
}
