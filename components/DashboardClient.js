'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  variationsSummaryLabel, variationsCountOf, parseVariationScripts, parseReviewRounds as parseReviewRoundsOf,
  reviewOverIncludedCap, PRODUCTION_STATUS_LABELS, INCLUDED_REVISIONS, formatRoundLabel, formatDateTime, formatShortDateTime,
  formatAirDate, deliveryDeadlineMeta, estimateSeconds, syllableCountOf, targetSyllables, TONE_LABELS, finalTrackOf, agencyNameOf, agencyContactEmailOf,
  parseVariationInfo, variationInfoLabelFull, safeWebsiteUrl, impressionsShort, audienceLabel, describeGenderSplit, scriptChangesOf, scriptCheckState,
} from './flowData';
import AutoTextarea from './AutoTextarea';
import MailComposer from './MailComposer';
import BriefingPanel, { ToneCard } from './BriefingPanel';
import { EmailStatusPanel } from './ProofPanels';
import { reminderState, agoLabel, daysSince, REMINDER_SHOW_AFTER_DAYS } from '../lib/reminders';
import Indicator from './Indicator';
import { scriptIndicator, productionIndicator, nextStepOf, progressOf, wasReleasedBefore, scriptRoundOf } from './statusIndicators';
import { profileOfBrief, answersOfBrief } from '../lib/formProfile';
import { diffWords, hasDiff, DiffPreview, DiffText } from './textDiff';
import { SCRIPT_SOURCE_META } from '../lib/reports';
import { jobState } from '../lib/scriptJobState';
import { MAX_DRAFTS, MAX_SEND, isSending } from '../lib/scriptProposals.js';
import { parseJsonArray } from '../lib/jsonArray.js';
import { isUnseenBrief } from '../lib/briefState.js';
import { attentionCount as attentionCountOf } from '../lib/attention.js';
import { AUTO_ARCHIVE_DAYS } from '../lib/autoArchive.js';
import MessagesPanel from './MessagesPanel';
import { staffUnreadMessages, messagesOf } from '../lib/messages.js';
import { variationsRequired } from '../lib/variationsGate.js';
import VariationsCard from './VariationsCard';
import SuggestionCard from './SuggestionCard';
import { clientScriptFeedback } from '../lib/scriptAssist.js';
import { counterDraftOf } from '../lib/counterDraftState.js';

const RANGES = [
  { key: 'all', label: 'Alles' },
  { key: '7d', label: 'Laatste week' },
  { key: '30d', label: 'Laatste maand' },
  { key: '182d', label: 'Laatste 6 maanden' },
  { key: '365d', label: 'Laatste jaar' },
];
const PAGE_SIZE = 10;
const DONE_PAGE = 10;
function fmtDay(iso) {
  const d = new Date(iso || '');
  if (isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  try {
    return new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(d).replace(/\./g, '');
  } catch (e) {
    return iso.slice(0, 10);
  }
}
// What Danny copies into the invoicing system.
function trackText(t) {
  return t ? (t.title || 'Onbekende track') + (t.artist ? ' (' + t.artist + ')' : '') : '';
}
const copyBtn = { border: '1px solid #C9C5B9', background: '#FFFFFF', borderRadius: 6, padding: '2px 8px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D', flex: 'none' };
const briefMenuItem = { display: 'block', width: '100%', textAlign: 'left', border: 0, background: 'none', borderRadius: 6, padding: '8px 10px', fontSize: 13, cursor: 'pointer', color: '#1D1D1D' };

// Producer-editable workflow status. Persisted server-side via
// PATCH /api/dashboard/briefs/:id/status — replaces the old auto-derived
// (submittedAt / selectedVoiceId-based) status guess.
const STATUS_META = {
  todo: { label: 'To-do', color: '#5C5850', bg: 'rgba(92,88,80,.1)' },
  pending_customer: { label: 'Wacht op klant', color: '#6E5410', bg: 'rgba(230,200,88,.18)' },
  in_progress: { label: 'In behandeling', color: '#1F6F8C', bg: 'rgba(88,170,230,.16)' },
  done: { label: 'Klaar', color: '#1D7A46', bg: 'rgba(29,122,70,.12)' },
};
const STATUS_ORDER = ['todo', 'pending_customer', 'in_progress', 'done'];

// The dashboard's clickable summary tiles (below the range/search row) —
// each one is both a live count AND a one-click filter on the table below
// it (see toggleStatTile/activeTile). Deliberately a data-driven list, not
// four hardcoded JSX tiles, for two reasons: (1) the workflow has grown a
// real extra stage since these were first built — client approval
// ("Klaar"/status done) and actual final delivery to the agency
// (deliveredAt, via the Uitlevering tab) are now two different moments,
// and (2) which of these a producer wants to glance at is exactly the
// kind of thing that should be a per-browser choice, same as the table's
// own "⚙ Kolommen" picker — see STAT_TILE_STORAGE_KEY/DEFAULT_STAT_TILE_KEYS
// below. `total` isn't in here — it's rendered separately as a fixed,
// non-filtering, always-shown tile.
const STAT_TILE_DEFS = [
  { key: 'todo', label: 'To-do', color: STATUS_META.todo.color, filterFn: (b) => (b.status || 'todo') === 'todo' },
  { key: 'pending_customer', label: 'Wacht op klant', color: STATUS_META.pending_customer.color, filterFn: (b) => b.status === 'pending_customer' },
  { key: 'in_progress', label: 'In behandeling', color: STATUS_META.in_progress.color, filterFn: (b) => b.status === 'in_progress' },
  // This tile mirrors the "Afgerond" table below the main table (delivered briefs): same number, and clicking it jumps to that table.
  { key: 'done', label: 'Afgerond', color: STATUS_META.done.color, filterFn: (b) => b.status === 'done' },
  {
    // The gap between the two tiles above, made explicit rather than making
    // a producer do the subtraction themselves: approved by the client, but
    // nothing's gone out to the agency yet.
    key: 'approvedNotDelivered', label: 'Goedgekeurd, nog niet geleverd', color: '#C2513F',
    filterFn: (b) => !!b.reviewApprovedAt && !b.deliveredAt,
  },
  { key: 'unseen', label: 'Nieuw, nog niet bekeken', color: '#6E5410', filterFn: (b) => isUnseenBrief(b) },
];
const STAT_TILE_STORAGE_KEY = 'tfa-dashboard-stat-tiles-v1';
// Everything else in STAT_TILE_DEFS is opt-in.
// Delivered briefs left the main table: they live in the "Afgerond" table below it.
const DEFAULT_STAT_TILE_KEYS = ['todo', 'pending_customer', 'in_progress', 'done'];

// The studio engineers a brief can be assigned to — a fixed dropdown instead
// of free text, since in practice it's always one of these two. Kept as a
// simple array (not an object with keys) since assignedTo is stored as the
// plain display name already (see lib/db.js's updateBriefTeamMeta) — no
// separate id/label mapping needed.
const ASSIGNEE_OPTIONS = ['Marco', 'Karim'];

// Which optional dashboard-table columns a producer has chosen to show,
// persisted per-browser (not per-account — there's no multi-device sync
// need for this) so the table stays configured the way they left it across
// visits. 'companyName' and 'status' aren't in here: those two are always
// shown (see COLUMN_DEFS' `core` flag below) since a row without a company
// name or a status to act on isn't useful at all.
const COLUMN_STORAGE_KEY = 'tfa-dashboard-columns-v1';
// Columns visible out of the box for anyone who's never touched the
// configurator — deliberately the exact same six the table always showed
// before this became configurable, so nothing changes for existing users
// until they actually open "Kolommen" and pick something new.
const DEFAULT_COLUMN_KEYS = ['hoofdspotLength', 'assignedTo', 'airDate', 'updatedAt'];

// Sections of the brief detail modal (see the `modalTab` state on DashboardClient).
// Order follows the pipeline: who the client is -> who owns it and when it
// must be live -> everything the client answered (briefing) -> the scripts -> what the client picked (voice, music) ->
// production and review -> (once approved) hand-off.
const MODAL_TABS = [
  { key: 'overzicht', label: 'Overzicht' },
  { key: 'briefing', label: 'Briefing' },
  { key: 'script', label: 'Script' },
  { key: 'productie', label: 'Productie' },
];
// Agency logins (read-only) see no production or history; their voice and
// music choices have their own tab.
const READONLY_TABS = [
  { key: 'overzicht', label: 'Overzicht' },
  { key: 'briefing', label: 'Briefing' },
  { key: 'script', label: 'Script' },
  { key: 'creatief', label: 'Stem & muziek' },
];
// Appended only once the client has approved (see modalTabsFor below) — the
// final WAV hand-off to whoever needs it (Advision Media today, potentially
// someone else later) makes no sense to show before there's anything
// approved to hand off. "Uitlevering" (release/dispatch) rather than
// "Levering" deliberately — "Levering" is already the client-facing step 2
// (the air-date question); reusing it here for a completely different,
// producer-only thing would read as the same feature.
const DELIVERY_TAB = { key: 'uitlevering', label: 'Uitlevering' };
// Last and low-key: the full log of what was changed and decided, only for
// when you need to trace something back (see HistoryPanel).
const MESSAGES_TAB = { key: 'berichten', label: 'Berichten' };
const HISTORY_TAB = { key: 'historie', label: 'Historie' };
function modalTabsFor(brief, readOnly) {
  if (readOnly) return READONLY_TABS;
  const base = brief && brief.reviewApprovedAt ? MODAL_TABS.concat([DELIVERY_TAB]) : MODAL_TABS;
  return base.concat([MESSAGES_TAB, HISTORY_TAB]);
}

function rangeToMs(key) {
  const days = { '7d': 7, '30d': 30, '182d': 182, '365d': 365 }[key];
  return days ? days * 24 * 60 * 60 * 1000 : null;
}

function parseSelectedTracks(brief) {
  return parseJsonArray(brief.selectedTracks);
}

function parseInternalNotes(brief) {
  return parseJsonArray(brief.internalNotes);
}

// Extra contact people added on the client's contact step beyond the
// primary contactPerson/contactEmail — the submission confirmation email
// goes to all of them (see lib/email.js's recipientsFor()).
function parseAdditionalContacts(brief) {
  try {
    const parsed = brief.additionalContacts ? JSON.parse(brief.additionalContacts) : [];
    return Array.isArray(parsed) ? parsed.filter((c) => c && (c.name || c.email)) : [];
  } catch (e) {
    return [];
  }
}

const selBtn = { border: '1px solid #C9C5B9', background: '#FFFFFF', borderRadius: 8, padding: '7px 13px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D' };

function StatusSelect({ brief, onChange, compact, disabled }) {
  return (
    <select
      value={brief.status || 'todo'}
      disabled={!!disabled}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(brief.id, e.target.value)}
      className={compact ? 'tfa-status-quiet' : undefined}
      style={{
        fontSize: compact ? 13 : 12.5,
        fontWeight: compact ? 400 : 600,
        padding: compact ? '3px 22px 3px 6px' : '6px 10px',
        borderRadius: 6,
        color: '#1D1D1D',
        background: compact ? 'transparent' : '#FFFFFF',
        border: compact ? '1px solid transparent' : '1px solid #DAD6C8',
        cursor: disabled ? 'default' : 'pointer',
        appearance: 'none',
        WebkitAppearance: 'none',
        width: 'auto',
        marginLeft: compact ? -7 : 0,
        paddingRight: compact ? 22 : 26,
        backgroundImage: compact ? 'none' : "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' fill='none' stroke='%231D1D1D' stroke-width='1.6'%3E%3Cpath d='M1 1l4 4 4-4'/%3E%3C/svg%3E\")",
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'right 10px center',
      }}
      aria-label="Status van de brief"
    >
      {STATUS_ORDER.map((key) => (
        <option key={key} value={key} style={{ color: '#1D1D1D', background: '#FFFFFF' }}>
          {STATUS_META[key].label}
        </option>
      ))}
    </select>
  );
}

// One look for "label above value" everywhere on the brief page: a quiet small
// label, and a darker, heavier value, so the two never blur together.
const FIELD_LABEL = { fontSize: 12.5, fontWeight: 400, color: '#767167', letterSpacing: '.01em' };
const FIELD_VALUE = { fontSize: 15, fontWeight: 500, color: '#1D1D1D', lineHeight: 1.45 };
const FIELD_VALUE_EMPTY = { fontSize: 15, fontWeight: 400, color: '#8A8678', lineHeight: 1.45 };

function Field({ label, children, empty }) {
  return (
    <div>
      <div style={FIELD_LABEL}>{label}</div>
      <div style={{ ...(empty ? FIELD_VALUE_EMPTY : FIELD_VALUE), marginTop: 3 }}>{children}</div>
    </div>
  );
}

// Producer-side half of the "copywriter" workflow: the server drafts up to 3
// script versions when a client sends their brief. Here a producer checks and
// edits them, regenerates if they are off, and releases them to the client
// (who gets an email). Once released the drafts are read-only here — the
// client now owns the choice and their own edits.
// The one look for script text everywhere in the dashboard: readable width,
// generous line height, a calm highlight box. The script is the content;
// everything around it is quieter.
const SCRIPT_BOX = { background: '#F8F6EF', border: '1px solid #ECE9DF', borderRadius: 10, padding: '14px 16px', fontSize: 15, lineHeight: 1.7, whiteSpace: 'pre-wrap', color: '#1D1D1D', maxWidth: '72ch' };
const META_TEXT = { fontSize: 12, color: '#6B675D', lineHeight: 1.5 };

// Copies a script to the clipboard (for pasting into the voice-over brief).
function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch (e) {}
      }}
      style={{ flex: 'none', border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '4px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', color: '#383209' }}
    >
      {done ? '✓ Gekopieerd' : 'Kopieer'}
    </button>
  );
}

// The full history of a brief, newest first: who did what and when, with
// the script texts behind a toggle so the list itself stays calm.
// Side padding that keeps the brief workspace content at most ~1100px wide, centred.
const PAGE_GUTTER = 'max(clamp(16px, 4vw, 28px), calc((100% - 1240px) / 2))';
const navBtnStyle = (off) => ({ border: 0, background: 'transparent', borderRadius: 8, padding: '6px 10px', fontSize: 13, fontWeight: 500, color: '#4A473F', cursor: off ? 'default' : 'pointer', opacity: off ? 0.35 : 1 });

function HistoryPanel({ brief, cardStyle }) {
  let events = [];
  try {
    const parsed = brief.eventLog ? JSON.parse(brief.eventLog) : [];
    if (Array.isArray(parsed)) events = parsed.slice().reverse();
  } catch (e) {}
  const [openAll, setOpenAll] = useState(false);
  const [filter, setFilter] = useState('all');
  const shown = filter === 'all' ? events : events.filter((e) => (filter === 'klant' ? e.actor === 'klant' : e.actor !== 'klant'));
  // What we sent, as one text, to compare with what the client made of it.
  const sentText = brief.generatedScript ? describeScriptText(brief.generatedScript, draftVariationsOfBrief(brief)) : '';
  const COMPARE = ['client_edit', 'script_approved', 'script_changed_after_confirm', 'counter_accepted'];
  const ACTOR = { klant: { label: 'Klant', color: '#6B4FA0' }, tfa: { label: 'TFA', color: '#6E5410' }, systeem: { label: 'Systeem', color: '#6B675D' } };
  return (
    <div style={cardStyle}>
      <ModalSectionTitle>Historie</ModalSectionTitle>
      <div style={{ fontSize: 12, color: '#5C5850', lineHeight: 1.5, marginBottom: 12 }}>
        Wat er met deze brief is gebeurd: wat de klant koos en aanpaste, en wat wij deden. Alleen zichtbaar voor TFA.
      </div>
      <div role="group" aria-label="Filter" style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        {[['all', 'Alles'], ['tfa', 'Van ons'], ['klant', 'Van de klant']].map(([k, l]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            style={{ border: '1px solid ' + (filter === k ? '#1D1D1D' : '#ECE9DF'), background: filter === k ? '#1D1D1D' : '#FFFFFF', color: filter === k ? '#FFFFFF' : '#4A473F', borderRadius: 999, padding: '4px 12px', fontSize: 12.5, cursor: 'pointer' }}>
            {l}
          </button>
        ))}
      </div>
      {events.some((e) => e.detail) && (
        <button type="button" onClick={() => setOpenAll((o) => !o)} style={{ marginBottom: 8, border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
          {openAll ? 'Alle teksten inklappen' : 'Alle teksten uitklappen'}
        </button>
      )}
      {events.length === 0 && <div style={{ fontSize: 13, color: '#6B675D' }}>Nog niets vastgelegd. Alles vanaf nu komt hier te staan.</div>}
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {shown.map((e) => {
          const a = ACTOR[e.actor] || ACTOR.systeem;
          return (
            <div key={e.id} style={{ display: 'flex', gap: 12, padding: '9px 0', borderTop: '1px solid #F0EEE6' }}>
              <div style={{ flex: 'none', width: 118, fontSize: 11.5, color: '#6B675D' }}>{formatShortDateTime(e.at)}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                  <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: a.color, marginRight: 8 }}>{a.label}</span>
                  {e.text}
                  {e.who && <span style={{ marginLeft: 8, fontSize: 11.5, color: '#8A8678' }}>{e.who}</span>}
                </div>
                {e.detail && (
                  <details style={{ marginTop: 4 }} open={openAll}>
                    <summary style={{ cursor: 'pointer', fontSize: 11.5, color: '#6B675D' }}>{sentText && COMPARE.includes(e.type) ? 'Vergelijk met wat wij stuurden' : 'Toon volledige tekst'}</summary>
                    {sentText && COMPARE.includes(e.type) ? (
                      <div style={{ marginTop: 8 }}><SentVsClient sent={sentText} client={e.detail} /></div>
                    ) : (
                      <div style={{ marginTop: 6, background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 8, padding: '8px 10px', fontSize: 12.5, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{e.detail}</div>
                    )}
                  </details>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// A labelled box in a script proposal: a clear title ("Hoofdspot", "Variatie 1")
// and, for variations, what that variation is about, readable at a glance.
// True when the script the client currently has (main or any variation) is
// longer than the booked spot allows.
function scriptTooLong(b) {
  const max = targetSyllables(parseInt(b.hoofdspotLength, 10) || 20);
  const main = b.editedScript !== null && b.editedScript !== undefined ? b.editedScript : b.generatedScript || '';
  if (syllableCountOf((main || '').trim()) > max) return true;
  return parseJsonArray(b.variationScripts).some((v) => syllableCountOf((v || '').trim()) > max);
}

// Quiet length hint: nothing at all while the script fits. Only when it is
// over the booked spot length does a small red note appear.
function LengthChip({ text, brief }) {
  const target = parseInt(brief && brief.hoofdspotLength, 10) || 20;
  const syl = syllableCountOf((text || '').trim());
  const max = targetSyllables(target);
  if (syl <= max) return null;
  return (
    <span title={syl + '/' + max + ' lettergrepen · geschat ' + estimateSeconds(syl).toFixed(1) + '″ van ' + target + '″'} style={{ fontSize: 12, fontWeight: 600, borderRadius: 6, padding: '2px 8px', lineHeight: 1.4, color: '#8E2F20', background: '#F6DDD7' }}>
      ca. {(estimateSeconds(syl) - target).toFixed(1)}″ te lang
    </span>
  );
}

// A slim vertical gauge on the right edge of a script box: it fills as the
// script gets longer, a tick marks the limit, and it turns red when over.
// Hover for the exact words and seconds.
function GaugeBox({ text, brief, children }) {
  const target = parseInt(brief && brief.hoofdspotLength, 10) || 20;
  const syl = syllableCountOf((text || '').trim());
  const max = targetSyllables(target);
  const over = syl > max;
  const pct = Math.min(syl / max, 1.25) / 1.25 * 100;
  return (
    <div style={{ position: 'relative' }}>
      {/* The "too long" tag sits in the top right corner, right above the gauge it belongs to, so it never pushes the title or the variation description around. */}
      {over && (
        <span title={syl + '/' + max + ' lettergrepen · geschat ' + estimateSeconds(syl).toFixed(1) + '″ van ' + target + '″'} style={{ position: 'absolute', right: 0, top: -27, fontSize: 12, fontWeight: 600, borderRadius: 6, padding: '2px 8px', lineHeight: 1.4, color: '#8E2F20', background: '#F6DDD7', whiteSpace: 'nowrap' }}>
          ca. {(estimateSeconds(syl) - target).toFixed(1)}″ te lang
        </span>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
        {/* column flex: the box fills the full height, no stray baseline gap below it, so the gauge lines up with its top and bottom edge */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>{children}</div>
        <div title={syl + '/' + max + ' lettergrepen · ' + estimateSeconds(syl).toFixed(1) + '″ van ' + target + '″'} aria-label={syl + ' van ' + max + ' lettergrepen'}
          style={{ flex: 'none', width: 5, borderRadius: 3, background: over ? '#F3D9D3' : '#E7E4D8', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: pct + '%', background: over ? '#C2513F' : '#A9C9B4', borderRadius: 3, transition: 'height .15s ease' }} />
          <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: (100 / 1.25) + '%', height: 1.5, background: '#1D1D1D', opacity: 0.45 }} />
        </div>
      </div>
    </div>
  );
}

function ScriptBlock({ title, subtitle, length, children }) {
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 7 }}>
        <span style={{ fontSize: 14, fontWeight: 700, color: '#1D1D1D' }}>{title}</span>
        {length}
        {subtitle && <span style={{ fontSize: 12.5, fontWeight: 500, color: '#383209', background: '#F3EEDB', borderRadius: 6, padding: '3px 9px', lineHeight: 1.4 }}>{subtitle}</span>}
      </div>
      {children}
    </div>
  );
}

// "Script vastzetten": TFA locks the script on the client's behalf once it was
// agreed in Berichten (or by phone). The client does not approve a second time;
// they get a message and an email with a button to the next step. The note is
// filled with the client's latest script message so the history carries the proof.
function ScriptLockCard({ brief, drafts, onUpdated }) {
  const locked = !!brief.scriptLockedAt;
  const currentMain = (brief.editedScript !== null && brief.editedScript !== undefined ? brief.editedScript : brief.generatedScript) || '';
  const activeId = (() => { const hit = drafts.find((d) => (d.main || '') === (brief.generatedScript || '')); return hit ? hit.id : (drafts[0] && drafts[0].id) || ''; })();
  const lastClientMsg = (() => {
    const mine = messagesOf(brief).filter((m) => m.from === 'klant');
    const scripty = mine.filter((m) => m.topic === 'script');
    return (scripty.length ? scripty : mine).slice(-1)[0] || null;
  })();
  const [open, setOpen] = useState(false);
  const [versionId, setVersionId] = useState(activeId);
  const [text, setText] = useState(currentMain);
  const [note, setNote] = useState('');
  const [notify, setNotify] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  useEffect(() => { setOpen(false); setError(''); setDone(''); setReason(''); }, [brief.id]);
  function openForm() {
    setVersionId(activeId);
    setText(currentMain);
    setNote(lastClientMsg ? 'Klant in Berichten (' + new Date(lastClientMsg.at || Date.now()).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) + '): "' + String(lastClientMsg.text).slice(0, 400) + '"' : '');
    setOpen(true);
    setError('');
  }
  const picked = drafts.find((d) => d.id === versionId);
  const changedProposal = versionId && versionId !== activeId;
  function onPick(id) {
    setVersionId(id);
    const d = drafts.find((x) => x.id === id);
    if (d) setText(d.main || '');
  }
  async function lock() {
    if (typeof window !== 'undefined' && !window.confirm('Het script vastzetten namens de klant? De klant krijgt een bericht en een e-mail met de tekst en een knop naar de stem en muziek' + (notify ? '.' : ' (zonder e-mail).') + ' Je kunt het later weer openen.')) return;
    setBusy('lock'); setError('');
    try {
      const res = await fetch('/api/dashboard/briefs/' + brief.id + '/script-lock', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ versionId: changedProposal ? versionId : undefined, text, note, notify }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.message || 'Dat is niet gelukt.');
      else { onUpdated(data.brief); setOpen(false); setDone(data.emailed ? 'Vastgezet. De klant kreeg een bericht en een e-mail.' : 'Vastgezet. Het bericht staat in SpotFlow' + (notify ? ', maar de e-mail is niet verstuurd.' : '.')); }
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
    setBusy('');
  }
  async function unlock() {
    if (typeof window !== 'undefined' && !window.confirm('Het script weer openen? De klant kan dan weer zelf een keuze maken. Er wordt niets naar de klant gestuurd.')) return;
    setBusy('unlock'); setError('');
    try {
      const res = await fetch('/api/dashboard/briefs/' + brief.id + '/script-lock', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.message || 'Dat is niet gelukt.');
      else { onUpdated(data.brief); setDone(''); setReason(''); }
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
    setBusy('');
  }
  const btn = { border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D' };
  const field = { width: '100%', boxSizing: 'border-box', border: '1px solid #D4CFC0', borderRadius: 8, padding: '9px 11px', fontSize: 13.5, lineHeight: 1.55, fontFamily: 'inherit', resize: 'vertical' };

  if (locked) {
    return (
      <div style={{ margin: '0 0 14px', background: '#F2F7EC', border: '1px solid #C9DDB8', borderRadius: 10, padding: '12px 14px' }} data-script-lock="locked">
        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#2F5D1E' }}>Script vastgezet namens de klant · {formatShortDateTime(brief.scriptLockedAt)}</div>
        <div style={{ fontSize: 12.5, color: '#3E4A35', marginTop: 4, lineHeight: 1.5 }}>De klant hoeft het script niet nog eens goed te keuren en kan verder met de stem en de muziek.</div>
        {brief.scriptLockedNote && <div style={{ fontSize: 12.5, color: '#3E4A35', marginTop: 6, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}><b>Afspraak:</b> {brief.scriptLockedNote}</div>}
        {!brief.finalizedAt && (
          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reden om te heropenen (optioneel)" style={{ ...field, width: 'auto', flex: '1 1 220px', resize: 'none' }} />
            <button type="button" disabled={!!busy} onClick={unlock} style={btn}>{busy === 'unlock' ? 'Bezig…' : 'Script weer openen'}</button>
          </div>
        )}
        {error && <div style={{ fontSize: 12.5, color: '#C2513F', marginTop: 6 }}>{error}</div>}
      </div>
    );
  }
  if (brief.finalizedAt || !brief.scriptsReleasedAt) return null;
  return (
    <div style={{ margin: '0 0 14px' }} data-script-lock="open">
      {done && <div style={{ fontSize: 12.5, color: '#2F5D1E', marginBottom: 8 }}>{done}</div>}
      {!open ? (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" onClick={openForm} style={btn}>Script vastzetten namens de klant</button>
          <span style={{ fontSize: 12, color: '#6B675D', lineHeight: 1.5 }}>Voor als jullie het in Berichten of per telefoon eens zijn geworden.</span>
        </div>
      ) : (
        <div style={{ background: '#FBF9EC', border: '1px solid #E6DDA8', borderRadius: 10, padding: '14px 16px' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Script vastzetten namens de klant</div>
          {drafts.length > 1 && (
            <label style={{ display: 'block', fontSize: 12, color: '#5C5850', marginBottom: 8 }}>
              Welk voorstel?{' '}
              <select value={versionId} onChange={(e) => onPick(e.target.value)} style={{ border: '1px solid #D4CFC0', borderRadius: 8, padding: '6px 8px', fontSize: 13, background: '#fff' }}>
                {drafts.map((d, i) => <option key={d.id} value={d.id}>Voorstel {i + 1}</option>)}
              </select>
            </label>
          )}
          <div style={{ fontSize: 12, color: '#5C5850', marginBottom: 4 }}>De afgesproken tekst (de klant ziet precies dit):</div>
          <GaugeBox text={text} brief={brief}><AutoTextarea minHeight={110} style={field} value={text} onChange={(e) => setText(e.target.value)} /></GaugeBox>
          <div style={{ fontSize: 12, color: '#5C5850', margin: '12px 0 4px' }}>Wat is er afgesproken? (komt in de Historie{lastClientMsg ? ', ingevuld met het laatste bericht van de klant' : ''})</div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} style={field} placeholder="Bijvoorbeeld: klant gaf per telefoon akkoord op deze versie" />
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: '#3A372F', margin: '10px 0' }}>
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Klant een e-mail sturen met de tekst en een knop naar stem en muziek
          </label>
          {error && <div style={{ fontSize: 12.5, color: '#C2513F', marginBottom: 6 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={!!busy || !text.trim()} onClick={lock} style={{ ...btn, background: '#1D1D1D', color: '#fff', borderColor: '#1D1D1D', opacity: !text.trim() ? 0.5 : 1 }}>{busy === 'lock' ? 'Bezig…' : 'Vastzetten'}</button>
            <button type="button" disabled={!!busy} onClick={() => setOpen(false)} style={btn}>Annuleren</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ScriptDraftsPanel({ brief, onUpdated, cardStyle, onMessage }) {
  let allDrafts = [];
  try {
    const parsed = brief.scriptHistory ? JSON.parse(brief.scriptHistory) : [];
    if (Array.isArray(parsed)) allDrafts = parsed;
  } catch (e) {}
  const released = !!brief.scriptsReleasedAt;
  const varCount = brief.needsVariations ? variationsCountOf(brief) : 0;
  const varInfos = parseVariationInfo(brief);
  const [edits, setEdits] = useState({});
  const [ownScript, setOwnScript] = useState('');
  const [ownVariations, setOwnVariations] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  // Once the client chose a proposal (picked one, approved it, or TFA locked
  // it) the team only works with that one; the others fold away.
  const [showOthers, setShowOthers] = useState(false);
  const clientChoseId = (() => {
    if (!released || allDrafts.length < 2) return '';
    let events = [];
    try { events = JSON.parse(brief.eventLog || '[]'); } catch (e) { events = []; }
    if (!Array.isArray(events)) events = [];
    const lastOf = (type) => { for (let k = events.length - 1; k >= 0; k--) if (events[k] && events[k].type === type) return k; return -1; };
    const chose = brief.scriptApproved || brief.scriptLockedAt || lastOf('script_chosen') > lastOf('released');
    if (!chose) return '';
    const hit = allDrafts.find((h) => h.createdAt && h.createdAt === brief.scriptGeneratedAt);
    return hit ? hit.id : '';
  })();
  const drafts = clientChoseId && !showOthers ? allDrafts.filter((h) => h.id === clientChoseId) : allDrafts;
  // The AI draft that is started by itself when the client's feedback arrives.
  const autoDraftRaw = counterDraftOf(brief);
  const autoDraft = autoDraftRaw && autoDraftRaw.current && brief.scriptAuditStatus === 'nofit' ? autoDraftRaw : null;
  const autoDraftRunning = !!(autoDraft && autoDraft.status === 'running');
  // Per-proposal "opmerking voor opnieuw schrijven" and the one for a new extra proposal.
  const [comments, setComments] = useState({});
  const [addComment, setAddComment] = useState('');
  const [replaceOpen, setReplaceOpen] = useState(null);
  // "Nieuw voorstel": how it is made (ai | combine | own), what to combine, the producer's own text.
  const [newMode, setNewMode] = useState('');
  const [combineIds, setCombineIds] = useState([]);
  const [newOwn, setNewOwn] = useState('');
  const [newOwnVars, setNewOwnVars] = useState([]);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenComment, setRegenComment] = useState('');
  // Optimistic "versturen" switches, rolled back if the save fails.
  const [sendPending, setSendPending] = useState({});
  // The writer runs on the server in the background: follow it by reading the
  // brief. Leaving this screen or clicking elsewhere never interrupts it.
  const job = jobState(brief.scriptJob);
  const running = job.status === 'running';
  useEffect(() => {
    if (!autoDraftRunning) return undefined;
    let cancelled = false;
    const timer = setInterval(() => { fetch(`/api/dashboard/briefs/${brief.id}/scripts`).then((r) => (r.ok ? r.json() : null)).then((data) => { if (data && !cancelled) onUpdated(data); }).catch(() => {}); }, 4000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [brief.id, autoDraftRunning]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let cancelled = false;
    const sync = () => fetch(`/api/dashboard/briefs/${brief.id}/scripts`).then((r) => (r.ok ? r.json() : null)).then((data) => { if (data && !cancelled) onUpdated(data); }).catch(() => {});
    sync();
    if (!running) return () => { cancelled = true; };
    const timer = setInterval(sync, 3000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [brief.id, running]); // eslint-disable-line react-hooks/exhaustive-deps
  // Optimistic recommendation tick: the checkbox flips instantly, the save
  // runs silently in the background and is rolled back if it fails.
  const [recPending, setRecPending] = useState(null);

  useEffect(() => { setEdits({}); setError(''); setActive(0); setRecPending(null); setReplaceOpen(null); setSendPending({}); setCombineIds([]); }, [brief.id, brief.scriptGeneratedAt]);

  function isRec(d) {
    if (!recPending) return !!d.recommended;
    if (recPending.on) return d.id === recPending.id;
    return d.id === recPending.id ? false : !!d.recommended;
  }
  async function toggleRec(d, on) {
    setRecPending({ id: d.id, on });
    setError('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/scripts`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionId: d.id, recommended: on }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.message || 'Dat is niet gelukt. Probeer het opnieuw.');
      else onUpdated(data);
    } catch (e) {
      setError('Geen verbinding. Probeer het opnieuw.');
    }
    setRecPending(null);
  }

  const sendOf = (d) => (sendPending[d.id] !== undefined ? sendPending[d.id] : isSending(d));
  const sendCount = drafts.filter(sendOf).length;
  // Variations are written after the main check: the proposals that go out need
  // them before release, and a changed main text asks for new ones.
  const vReq = variationsRequired(brief);
  const vCount = vReq ? variationsCountOf(brief) : 0;
  async function toggleSend(d, on) {
    if (on && sendCount >= MAX_SEND) { setError('Je kunt maximaal ' + MAX_SEND + ' voorstellen versturen. Zet eerst een ander voorstel uit.'); return; }
    setSendPending((cur) => ({ ...cur, [d.id]: on }));
    setError('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/scripts`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ versionId: d.id, send: on }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.message || 'Dat is niet gelukt. Probeer het opnieuw.');
      else onUpdated(data);
    } catch (e) {
      setError('Geen verbinding. Probeer het opnieuw.');
    }
    setSendPending((cur) => { const n = { ...cur }; delete n[d.id]; return n; });
  }

  function valueOf(d, field) {
    const e = edits[d.id];
    return e && e[field] !== undefined ? e[field] : d[field] || '';
  }
  // One text per requested variation: the draft's own list, falling back to
  // the legacy single `variation` for the first one.
  function variationsOf(d) {
    const e = edits[d.id];
    if (e && Array.isArray(e.variations)) return e.variations;
    if (Array.isArray(d.variations) && d.variations.length) return d.variations;
    return d.variation ? [d.variation] : [];
  }
  function setVariation(d, idx, value) {
    const arr = variationsOf(d).slice();
    while (arr.length < varCount) arr.push('');
    arr[idx] = value;
    setField(d, 'variations', arr);
  }
  function setField(d, field, value) {
    setEdits((cur) => ({ ...cur, [d.id]: { ...(cur[d.id] || {}), [field]: value } }));
  }
  async function call(method, body, label) {
    setBusy(label);
    setError('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/scripts`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Dat is niet gelukt. Probeer het opnieuw.');
        return null;
      }
      onUpdated(data);
      return data;
    } catch (e) {
      setError('Geen verbinding. Probeer het opnieuw.');
      return null;
    } finally {
      setBusy('');
    }
  }
  async function saveDraft(d) {
    const e = edits[d.id];
    if (!e) return null;
    const out = await call('PATCH', { versionId: d.id, ...e }, 'save-' + d.id);
    if (out) setEdits((cur) => { const n = { ...cur }; delete n[d.id]; return n; });
    return out;
  }
  // Rewrite / remove ONE proposal. The comment goes into the AI prompt
  // on top of the standing prompt (see lib/scriptgen.js).
  // The AI draft becomes a new proposal: take the proposals back, then add the text as TFA's own proposal.
  async function useDraftAsProposal() {
    if (!autoDraft || autoDraft.status !== 'ready') return;
    if (typeof window !== 'undefined' && !window.confirm('De voorstellen terugnemen en dit concept als nieuw voorstel toevoegen? De klant ziet de wachtpagina totdat je opnieuw vrijgeeft.')) return;
    setBusy('usedraft'); setError('');
    try {
      const r1 = await fetch(`/api/dashboard/briefs/${brief.id}/script-reopen`, { method: 'POST' });
      const d1 = await r1.json().catch(() => ({}));
      if (!r1.ok) { setError(d1.message || 'Voorstellen terugnemen is niet gelukt.'); return; }
      const r2 = await fetch(`/api/dashboard/briefs/${brief.id}/scripts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add_own', main: autoDraft.text, variations: [] }) });
      const d2 = await r2.json().catch(() => ({}));
      if (!r2.ok) { setError(d2.message || 'Het voorstel toevoegen is niet gelukt.'); onUpdated(d1); return; }
      onUpdated(d2);
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
    finally { setBusy(''); }
  }
  async function proposalAction(action, d) {
    const out = await call('POST', { action, versionId: d.id, comment: comments[d.id] || '' }, action + '-' + d.id);
    if (!out) return;
    setEdits((cur) => { const n = { ...cur }; delete n[d.id]; return n; });
    setComments((cur) => { const n = { ...cur }; delete n[d.id]; return n; });
  }
  // New proposal: written by the AI, combined from existing ones, or typed by TFA.
  async function addNew() {
    let out = null;
    if (newMode === 'ai') out = await call('POST', { action: 'add', comment: addComment }, 'new');
    else if (newMode === 'combine') out = await call('POST', { action: 'combine', sourceIds: combineIds, comment: addComment }, 'new');
    else if (newMode === 'own') out = await call('POST', { action: 'add_own', main: newOwn, variations: newOwnVars }, 'new');
    if (!out) return;
    setAddComment(''); setCombineIds([]); setNewOwn(''); setNewOwnVars([]); setNewMode('');
    setActive(drafts.length);
  }
  async function release() {
    // Save any unsaved edits first so the client gets what is on screen.
    for (const d of drafts) {
      if (edits[d.id]) {
        const ok = await saveDraft(d);
        if (!ok) return;
      }
    }
    const held = drafts.length - sendCount;
    const heldNote = held ? ' ' + held + ' voorstel' + (held === 1 ? ' wordt' : 'len worden') + ' niet verstuurd; de klant kan daar niet meer uit kiezen (de tekst blijft wel in de Historie).' : '';
    if (typeof window !== 'undefined' && !window.confirm('Scripts vrijgeven aan de klant (' + sendCount + ' voorstel' + (sendCount === 1 ? '' : 'len') + ')?' + heldNote + ' De klant krijgt hier meteen een e-mail over.')) return;
    await call('POST', { action: 'release' }, 'release');
  }

  const dirty = Object.keys(edits).length > 0;
  const arrowStyle = (off) => ({ flex: 'none', width: 30, height: 30, borderRadius: 8, border: '1px solid #D8D4C8', background: '#fff', fontSize: 18, lineHeight: 1, cursor: off ? 'default' : 'pointer', opacity: off ? 0.35 : 1 });
  const taStyle = { width: '100%', minHeight: 90, fontSize: 14.5, lineHeight: 1.65, padding: '11px 13px', border: '1px solid #DAD6C8', borderRadius: 8, fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' };
  const readBox = { ...SCRIPT_BOX, maxWidth: 'none' };
  const btnSecondary = { border: '1px solid #D2CFC8', background: '#fff', borderRadius: 8, padding: '10px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D', lineHeight: 1.2 };
  const btnDanger = { ...btnSecondary, color: '#C2513F', borderColor: '#E3B8AF' };

  // While the writer works, the whole panel is dimmed and locked with a clear
  // message, so nobody keeps clicking or wonders whether anything is happening.
  const writing = running || (typeof busy === 'string' && /^(rewrite|add|combine|regen|new|variations)/.test(busy));
  const writingLabel = running ? (job.kind === 'variations' ? 'De variaties worden geschreven' : job.kind === 'regenerate' || job.kind === 'initial' ? 'De scriptvoorstellen worden geschreven' : job.kind === 'combine' ? 'Er wordt een gecombineerd voorstel geschreven' : 'Er wordt een voorstel geschreven') : 'Het voorstel wordt gestart';
  return (
    <div style={{ ...cardStyle, border: '1px solid #ECE9DF', boxShadow: 'none', borderRadius: 12, padding: '20px 22px', background: '#FFFFFF', position: 'relative' }} aria-busy={writing ? 'true' : undefined}>
      {writing && (
        <div role="status" aria-live="polite" data-writing-overlay="1" style={{ position: 'absolute', inset: 0, zIndex: 20, background: 'rgba(255,255,255,.82)', borderRadius: 12, cursor: 'progress' }}>
          <style>{'@keyframes tfa-write-spin { to { transform: rotate(360deg); } }'}</style>
          <div style={{ position: 'sticky', top: '32vh', margin: '0 auto', width: 'min(420px, 90%)', background: '#FFFFFF', border: '1px solid #E6DDA8', borderRadius: 14, boxShadow: '0 10px 40px rgba(29,29,29,.18)', padding: '22px 24px', textAlign: 'center' }}>
            <div style={{ width: 34, height: 34, margin: '0 auto 12px', borderRadius: '50%', border: '3px solid #F0E6B8', borderTopColor: '#C9A227', animation: 'tfa-write-spin .8s linear infinite' }} />
            <div style={{ fontSize: 15, fontWeight: 700, color: '#1D1D1D' }}>{writingLabel}</div>
            <div style={{ fontSize: 13, color: '#5C5850', marginTop: 6, lineHeight: 1.5 }}>Even geduld, dit duurt een halve tot een hele minuut. Het resultaat verschijnt hier vanzelf en de pagina is zolang vergrendeld.</div>
          </div>
        </div>
      )}
      <ModalSectionTitle>Scriptvoorstellen {released ? '· vrijgegeven' : '· nakijken'}</ModalSectionTitle>
      {released ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <div style={{ fontSize: 13, color: '#4A473F', lineHeight: 1.5 }}>
            Vrijgegeven op {formatShortDateTime(brief.scriptsReleasedAt)}.
            {brief.finalizedAt ? ' De klant heeft alles bevestigd.' : (brief.scriptApproved && brief.variationsAfterChoice === '1' && !brief.variationsReleasedAt ? ' De klant koos een hoofdspot. De variaties volgen hieronder.' : brief.scriptApproved ? ' De klant keurde een voorstel goed.' : ' De klant kiest nu een voorstel.')}
          </div>
          {!brief.finalizedAt && (
            <button
              type="button"
              disabled={!!busy}
              onClick={async () => {
                if (typeof window !== 'undefined' && !window.confirm('Scripts aanpassen of toevoegen? De klant ziet daarna weer de wachtpagina totdat je ze opnieuw vrijgeeft, en een eerder gemaakte keuze vervalt.')) return;
                setBusy('reopen');
                try {
                  const res = await fetch(`/api/dashboard/briefs/${brief.id}/script-reopen`, { method: 'POST' });
                  const data = await res.json().catch(() => ({}));
                  if (!res.ok) setError(data.message || 'Dat is niet gelukt.');
                  else onUpdated(data);
                } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
                setBusy('');
              }}
              style={{ border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 13, fontWeight: 500, cursor: 'pointer', color: '#1D1D1D' }}
            >
              {busy === 'reopen' ? 'Bezig…' : 'Scripts aanpassen of toevoegen'}
            </button>
          )}
        </div>
      ) : (
        <div style={{ fontSize: 13, color: '#4A473F', lineHeight: 1.5, marginBottom: 14 }}>
          {wasReleasedBefore(brief)
            ? 'De klant ziet de wachtpagina tot je opnieuw vrijgeeft. Pas aan of voeg toe en stuur ze opnieuw.'
            : 'De klant ziet nu een wachtpagina. Pas de teksten aan waar nodig en geef ze vrij.'}
        </div>
      )}

      {released && !brief.finalizedAt && brief.scriptAuditStatus === 'nofit' && (
        <div style={{ margin: '10px 0 12px', background: '#FBF3F1', border: '1px solid #E3B8AF', borderRadius: 10, padding: '12px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#8A2E1E' }}>De klant wil iets anders aan het script</div>
            {scriptRoundOf(brief) >= 3 && <span style={{ fontSize: 11, fontWeight: 700, color: '#8A2E1E', background: '#F3D9D3', borderRadius: 999, padding: '2px 8px' }}>Ronde {scriptRoundOf(brief)}</span>}
          </div>
          {brief.scriptAuditReply && <div style={{ fontSize: 13, color: '#1D1D1D', marginTop: 5, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>&ldquo;{brief.scriptAuditReply}&rdquo;</div>}
          <div style={{ fontSize: 12, color: '#5C5850', marginTop: 6, lineHeight: 1.5 }}>
            Pas het voorstel aan met deze feedback: neem de voorstellen terug, werk ze bij (de AI kan helpen via &ldquo;Nieuw voorstel schrijven&rdquo;) en geef ze opnieuw vrij. {scriptRoundOf(brief) >= 3 ? 'Dit is al de ' + scriptRoundOf(brief) + 'e ronde: bespreek het eventueel in Berichten.' : 'Gaat het over een detail, dan kan het ook via Berichten.'}
          </div>
          {autoDraft && (
            <div style={{ marginTop: 10, background: '#FFFFFF', border: '1px solid #E3B8AF', borderRadius: 10, padding: '10px 12px' }} data-auto-draft={autoDraft.status}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1D1D1D' }}>
                {autoDraft.status === 'running' ? 'De AI schrijft alvast een concept…' : autoDraft.status === 'ready' ? 'Concept van de AI, op basis van de feedback' : 'Het concept kon niet worden geschreven'}
              </div>
              {autoDraft.status === 'ready' && (
                <>
                  <div style={{ fontSize: 13.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', margin: '6px 0 8px' }}>{autoDraft.text}</div>
                  <button type="button" disabled={!!busy} onClick={useDraftAsProposal} style={{ ...btnSecondary, background: '#1D1D1D', color: '#fff', borderColor: '#1D1D1D' }}>
                    {busy === 'usedraft' ? 'Bezig…' : 'Gebruik als nieuw voorstel'}
                  </button>
                  <span style={{ fontSize: 11.5, color: '#6B675D', marginLeft: 10 }}>Neemt de voorstellen terug en zet dit erbij. Jij leest het na voor je vrijgeeft.</span>
                </>
              )}
              {autoDraft.status === 'failed' && <div style={{ fontSize: 12, color: '#8A2E1E', marginTop: 4 }}>{autoDraft.message || 'Gebruik "Nieuw voorstel schrijven" hieronder.'}</div>}
            </div>
          )}
          <div style={{ marginTop: 8, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" onClick={() => onMessage && onMessage('script')} style={{ border: 0, background: 'transparent', padding: 0, fontSize: 12.5, fontWeight: 600, color: '#383209', textDecoration: 'underline', cursor: 'pointer' }}>Bericht aan klant</button>
            <button
              type="button"
              disabled={!!busy}
              onClick={async () => {
                if (typeof window !== 'undefined' && !window.confirm('Voorstellen terugnemen? De klant ziet daarna weer de wachtpagina totdat je nieuwe voorstellen vrijgeeft.')) return;
                setBusy('reopen');
                try {
                  const res = await fetch(`/api/dashboard/briefs/${brief.id}/script-reopen`, { method: 'POST' });
                  const data = await res.json().catch(() => ({}));
                  if (!res.ok) setError(data.message || 'Dat is niet gelukt.');
                  else onUpdated(data);
                } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
                setBusy('');
              }}
              style={{ border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '7px 12px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
            >
              {busy === 'reopen' ? 'Bezig…' : 'Voorstellen terugnemen en aanpassen'}
            </button>
          </div>
        </div>
      )}

      {released && vReq && brief.variationsAfterChoice === '1' && (
        <VariationsCard brief={brief} running={running} busyMake={busy === 'variations'} makeNow={(comment) => call('POST', { action: 'variations', comment }, 'variations')} onUpdated={onUpdated} Gauge={GaugeBox} />
      )}
      {released && <ScriptLockCard brief={brief} drafts={allDrafts} onUpdated={onUpdated} />}

      {drafts.length === 0 && !released && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12.5, color: '#5C5850', marginBottom: 6, lineHeight: 1.5 }}>
            Script van het agentschap (of zelf geschreven)? Plak het hier, dan krijgt de klant dat als enig voorstel.
          </div>
          <div style={{ paddingTop: 22 }}>
            <GaugeBox text={ownScript} brief={brief}>
              <AutoTextarea minHeight={150} style={taStyle} value={ownScript} onChange={(e) => setOwnScript(e.target.value)} placeholder="Plak hier het script" />
            </GaugeBox>
          </div>
          {Array.from({ length: varCount }).map((_, i) => (
            <div key={i}>
              <div style={{ fontSize: 11, color: '#6B675D', margin: '8px 0 4px' }}>
                {varCount > 1 ? 'Variatie ' + (i + 1) : 'Variatie'}{variationInfoLabelFull(varInfos[i]) ? ' · ' + variationInfoLabelFull(varInfos[i]) : ''} (optioneel)
              </div>
              <textarea style={{ ...taStyle, minHeight: 64 }} value={ownVariations[i] || ''} onChange={(e) => setOwnVariations((cur) => { const n = cur.slice(); n[i] = e.target.value; return n; })} placeholder="Variatietekst" />
            </div>
          ))}
          <button
            type="button"
            disabled={!!busy || !ownScript.trim()}
            onClick={() => call('POST', { action: 'provide', main: ownScript, variations: ownVariations }, 'provide')}
            style={{ marginTop: 8, border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', opacity: !ownScript.trim() ? 0.6 : 1 }}
          >
            {busy === 'provide' ? 'Bezig…' : 'Script toevoegen'}
          </button>
        </div>
      )}
      {job.status === 'failed' && (
        <div style={{ marginBottom: 12, background: '#FBF3F1', border: '1px solid #E3B8AF', borderRadius: 10, padding: '10px 12px', fontSize: 12.5, color: '#8A2E1E', lineHeight: 1.5 }}>
          {job.message || 'Genereren is niet gelukt.'}{' '}
          <button type="button" onClick={() => call('POST', { action: 'clear_job' }, 'clear')} style={{ border: 'none', background: 'transparent', color: '#8A2E1E', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: 12.5 }}>Sluiten</button>
        </div>
      )}
      {drafts.length === 0 && !running && job.status !== 'failed' && (
        <div style={{ fontSize: 12.5, color: '#C2513F', marginBottom: 10 }}>
          De concepten worden nog geschreven (dat duurt even, ververs straks). Zijn ze er na een minuut nog niet, klik dan op &ldquo;Opnieuw schrijven&rdquo; of plak hierboven zelf een script.
        </div>
      )}

      <div style={{ marginBottom: 12 }}><ToneCard brief={brief} compact /></div>

      {varCount > 0 && (
        <div style={{ marginBottom: 12, background: '#FFFFFF', border: '1px solid #E3E0D5', borderRadius: 12, padding: '12px 14px' }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>De klant vroeg om {varCount === 1 ? 'een variatie' : varCount + ' variaties'}</div>
          <div style={{ fontSize: 12, color: '#5C5850', margin: '2px 0 8px' }}>{brief.variationsAfterChoice === '1' || !brief.scriptsReleasedAt ? 'Deze beschrijvingen gebruik je zodra de klant een hoofdspot koos en jij de variaties maakt.' : 'Controleer bij elk voorstel dat de variatietekst hierbij past.'}</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6 }}>
            {varInfos.map((v, vi) => (
              <li key={vi}><b>{varCount > 1 ? 'Variatie ' + (vi + 1) : 'Variatie'}:</b> {variationInfoLabelFull(v) || <span style={{ color: '#6B675D' }}>de klant gaf geen toelichting</span>}</li>
            ))}
          </ul>
        </div>
      )}

      {!released && vReq && (
        <div style={{ marginBottom: 12, fontSize: 12.5, color: '#5C5850', lineHeight: 1.5 }} data-variations-note="1">
          De variaties schrijf je pas nadat de klant een hoofdspot heeft gekozen. Deze voorstellen gaan dus zonder variaties naar de klant.
        </div>
      )}

      {!released && drafts.length > 0 && (
        <div style={{ marginBottom: 12, background: '#FFFFFF', border: '1px solid #E3E0D5', borderRadius: 12, padding: '12px 14px' }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>
            Wat gaat naar de klant? <span style={{ fontWeight: 400, color: '#5C5850' }}>{sendCount} van max. {MAX_SEND} geselecteerd</span>
          </div>
          <div style={{ marginTop: 6 }}>
            {drafts.map((d, di) => (
              <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: di ? '1px solid #EEECE3' : 'none' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer', flex: 'none' }}>
                  <input type="checkbox" checked={sendOf(d)} onChange={(e) => toggleSend(d, e.target.checked)} aria-label={'Voorstel ' + (di + 1) + ' versturen naar klant'} />
                  Voorstel {di + 1}
                </label>
                <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: '#5C5850', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{(d.main || '').slice(0, 90)}</span>
                <button type="button" onClick={() => setActive(di)} style={{ flex: 'none', border: 'none', background: 'transparent', color: '#383209', fontSize: 12.5, fontWeight: 600, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>Bekijk</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {clientChoseId && (
        <div style={{ marginBottom: 10 }}>
          <button type="button" onClick={() => { setShowOthers((v) => !v); setActive(0); }} style={{ border: 'none', background: 'transparent', padding: 0, color: '#6B675D', fontSize: 12.5, fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }} data-others-toggle="1">
            {showOthers ? 'Verberg de andere voorstellen' : 'Toon de andere voorstellen (' + (allDrafts.length - 1) + ')'}
          </button>
        </div>
      )}

      {drafts.length > 0 && (() => {
        const i = Math.min(active, drafts.length - 1);
        const d = drafts[i];
        const rec = isRec(d);
        const sourceNote = { template: 'sjabloon (geen AI beschikbaar)', agency: 'script van agentschap', combined: 'gecombineerd uit bestaande voorstellen', own: 'door TFA geschreven' }[d.source] || '';
        return (
          <div key={d.id} className="tfa-prop-card" style={{ background: '#FFFFFF', border: '1px solid #E3E0D5', borderRadius: 12, padding: '16px 18px', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button type="button" aria-label="Vorig voorstel" disabled={i === 0} onClick={() => setActive(i - 1)} style={arrowStyle(i === 0)}>‹</button>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>{clientChoseId ? 'Voorstel ' + (allDrafts.findIndex((x) => x.id === d.id) + 1) + (d.id === clientChoseId ? ' · gekozen door de klant' : '') : 'Voorstel ' + (i + 1) + ' van ' + drafts.length}</span>
                {sourceNote && <span style={{ fontSize: 12, color: '#6B675D' }}>{sourceNote}</span>}
                {rec && <span style={{ background: '#E6C858', color: '#383209', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 600 }}>✓ Onze aanbeveling</span>}
                {!released && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                    <input type="checkbox" checked={sendOf(d)} onChange={(e) => toggleSend(d, e.target.checked)} />
                    Versturen naar klant
                  </label>
                )}
              </div>
              <button type="button" aria-label="Volgend voorstel" disabled={i === drafts.length - 1} onClick={() => setActive(i + 1)} style={arrowStyle(i === drafts.length - 1)}>›</button>
            </div>

            <ScriptBlock title="Hoofdspot">
              <GaugeBox text={valueOf(d, 'main')} brief={brief}>
                {released
                  ? <div style={readBox}>{d.main}</div>
                  : <AutoTextarea minHeight={130} style={taStyle} value={valueOf(d, 'main')} onChange={(e) => setField(d, 'main', e.target.value)} onBlur={() => saveDraft(d)} />}
              </GaugeBox>
            </ScriptBlock>

            {Array.from({ length: varCount }).map((_, vi) => {
              const text = variationsOf(d)[vi] || '';
              // Variations are written after the client chose a main script, so an empty
              // box is not shown; after release they are edited in the Variaties card.
              if (!text) return null;
              if (released && brief.variationsAfterChoice === '1') return null;
              return (
                <ScriptBlock key={vi} title={varCount > 1 ? 'Variatie ' + (vi + 1) : 'Variatie'} subtitle={variationInfoLabelFull(varInfos[vi])}>
                  <GaugeBox text={text} brief={brief}>
                    {released
                      ? <div style={readBox}>{text}</div>
                      : <AutoTextarea minHeight={90} style={taStyle} value={text} onChange={(e) => setVariation(d, vi, e.target.value)} onBlur={() => saveDraft(d)} />}
                  </GaugeBox>
                </ScriptBlock>
              );
            })}

            {released && rec && d.reason && (
              <div style={{ marginTop: 14, fontSize: 13, color: '#383209', background: '#FBF9EC', border: '1px solid #ECE9DF', borderRadius: 8, padding: '10px 12px' }}>
                <b>Reden van onze aanbeveling:</b> {d.reason}
              </div>
            )}

            {!released && (
              <>
                {drafts.length > 1 && (
                  <div style={{ marginTop: 16, background: '#FBF9EC', border: '1px solid #ECE9DF', borderRadius: 10, padding: '12px 14px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' }}>
                      <input type="checkbox" checked={rec} onChange={(e) => toggleRec(d, e.target.checked)} />
                      Hier neigen wij naar <span style={{ fontWeight: 400, color: '#6B675D' }}>(aanbeveling, optioneel)</span>
                    </label>
                    {rec && (
                      <div style={{ marginTop: 10 }}>
                        <div style={{ fontSize: 12.5, color: '#383209', marginBottom: 5 }}>Waarom? De klant ziet dit onder het voorstel (optioneel).</div>
                        <AutoTextarea
                          minHeight={52}
                          style={taStyle}
                          value={valueOf(d, 'reason')}
                          maxLength={600}
                          onChange={(e) => setField(d, 'reason', e.target.value)}
                          onBlur={() => saveDraft(d)}
                        />
                      </div>
                    )}
                  </div>
                )}

                <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid #EAE7DE' }}>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button type="button" disabled={!!busy || running} onClick={() => setReplaceOpen(replaceOpen === d.id ? null : d.id)} style={{ ...btnSecondary, background: replaceOpen === d.id ? '#F4F1E4' : '#fff' }}>
                      Vervang dit voorstel door een nieuw
                    </button>
                    <button
                      type="button"
                      disabled={!!busy || running || drafts.length <= 1}
                      title={drafts.length <= 1 ? 'Er moet minstens één voorstel overblijven' : ''}
                      onClick={() => { if (window.confirm('Dit voorstel weghalen uit de lijst?')) proposalAction('remove', d); }}
                      style={{ ...btnDanger, opacity: drafts.length <= 1 ? 0.45 : 1 }}
                    >
                      {busy === 'remove-' + d.id ? 'Bezig…' : 'Voorstel weghalen'}
                    </button>
                  </div>
                  {replaceOpen === d.id && (
                    <div style={{ marginTop: 12 }}>
                      <div style={{ fontSize: 12.5, color: '#383209', marginBottom: 5, lineHeight: 1.5 }}>
                        Er komt een nieuw script (met variaties) op deze plek; de andere voorstellen blijven staan. Een opmerking is optioneel en gaat mee in de AI-instructie.
                      </div>
                      {clientScriptFeedback(brief).length > 0 && (
                        <button
                          type="button"
                          onClick={() => setComments((cur) => ({ ...cur, [d.id]: clientScriptFeedback(brief).map((it) => it.text).join(' / ').slice(0, 1000) }))}
                          style={{ border: 0, background: 'transparent', padding: '0 0 6px', fontSize: 12.5, fontWeight: 600, color: '#383209', textDecoration: 'underline', cursor: 'pointer' }}
                        >
                          Feedback van de klant invullen als opmerking
                        </button>
                      )}
                      <AutoTextarea
                        minHeight={60}
                        style={taStyle}
                        value={comments[d.id] || ''}
                        maxLength={1000}
                        placeholder="Opmerking, bijv. 'minder commercieel, meer humor' of 'begin met de actie'"
                        onChange={(e) => setComments((cur) => ({ ...cur, [d.id]: e.target.value }))}
                      />
                      <button type="button" disabled={!!busy || running} onClick={async () => { await proposalAction('rewrite', d); setReplaceOpen(null); }} className="btn-primary" style={{ marginTop: 10, padding: '10px 18px', flex: 'none' }}>
                        {busy === 'rewrite-' + d.id ? 'Bezig met starten…' : 'Nieuw voorstel schrijven'}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })()}

      {!released && drafts.length > 0 && (
        <div style={{ marginBottom: 14, background: '#FFFFFF', border: '1px dashed #D8D4C8', borderRadius: 12, padding: '14px 18px' }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>
            Nieuw voorstel toevoegen <span style={{ fontWeight: 400, fontSize: 12.5, color: '#5C5850' }}>({drafts.length} van max. {MAX_DRAFTS} in de lijst)</span>
          </div>
          {drafts.length >= MAX_DRAFTS ? (
            <div style={{ fontSize: 12.5, color: '#5C5850', marginTop: 4 }}>De lijst is vol. Haal eerst een voorstel weg.</div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0 0' }}>
                {[['ai', 'Laat de AI een voorstel schrijven'], ['combine', 'Combineer bestaande voorstellen'], ['own', 'Zelf een voorstel schrijven']].map(([key, label]) => (
                  <button key={key} type="button" disabled={!!busy || running || (key === 'combine' && drafts.length < 2)} onClick={() => setNewMode(newMode === key ? '' : key)} aria-pressed={newMode === key} style={{ ...btnSecondary, background: newMode === key ? '#F4F1E4' : '#fff', borderColor: newMode === key ? '#1D1D1D' : '#D2CFC8' }}>
                    {label}
                  </button>
                ))}
              </div>
              {newMode === 'combine' && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12.5, color: '#383209', marginBottom: 6 }}>Kies de voorstellen waaruit de AI het beste samenvoegt (minstens 2).</div>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                    {drafts.map((d, di) => (
                      <label key={d.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                        <input type="checkbox" checked={combineIds.includes(d.id)} onChange={(e) => setCombineIds((cur) => (e.target.checked ? cur.concat(d.id) : cur.filter((x) => x !== d.id)))} />
                        Voorstel {di + 1}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {(newMode === 'ai' || newMode === 'combine') && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12.5, color: '#383209', marginBottom: 5, lineHeight: 1.5 }}>Wat verwacht je, of wat moet er anders? Dit gaat mee in de instructie aan de AI (optioneel).</div>
                  <AutoTextarea minHeight={60} style={taStyle} value={addComment} maxLength={1000} placeholder="Bijv. 'de opening van voorstel 2 met de afsluiting van voorstel 3' of 'speelser, met een knipoog'" onChange={(e) => setAddComment(e.target.value)} />
                  <button type="button" disabled={!!busy || running || (newMode === 'combine' && combineIds.length < 2)} onClick={addNew} className="btn-primary" style={{ marginTop: 10, padding: '10px 18px', flex: 'none' }}>
                    {busy === 'new' ? 'Bezig met starten…' : newMode === 'combine' ? 'Combineer tot nieuw voorstel' : 'Schrijf nieuw voorstel'}
                  </button>
                </div>
              )}
              {newMode === 'own' && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ paddingTop: 22 }}>
                    <GaugeBox text={newOwn} brief={brief}>
                      <AutoTextarea minHeight={130} style={taStyle} value={newOwn} onChange={(e) => setNewOwn(e.target.value)} placeholder="Plak of schrijf hier het script (hoofdspot)" />
                    </GaugeBox>
                  </div>
                  {Array.from({ length: varCount }).map((_, vi) => (
                    <div key={vi}>
                      <div style={{ fontSize: 11.5, color: '#5C5850', margin: '8px 0 4px' }}>
                        {varCount > 1 ? 'Variatie ' + (vi + 1) : 'Variatie'}{variationInfoLabelFull(varInfos[vi]) ? ' · ' + variationInfoLabelFull(varInfos[vi]) : ''} (optioneel)
                      </div>
                      <AutoTextarea minHeight={64} style={taStyle} value={newOwnVars[vi] || ''} onChange={(e) => setNewOwnVars((cur) => { const n = cur.slice(); n[vi] = e.target.value; return n; })} />
                    </div>
                  ))}
                  <button type="button" disabled={!!busy || running || !newOwn.trim()} onClick={addNew} className="btn-primary" style={{ marginTop: 10, padding: '10px 18px', flex: 'none' }}>
                    {busy === 'new' ? 'Bezig…' : 'Voorstel toevoegen'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {error && <div style={{ fontSize: 12.5, color: '#C2513F', fontWeight: 600, marginBottom: 8 }}>{error}</div>}

      {!released && (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 }}>
            <button type="button" disabled={!!busy || running || sendCount === 0 || sendCount > MAX_SEND} onClick={release} className="btn-primary" style={{ padding: '11px 20px', flex: 'none' }}>
              {busy === 'release' ? 'Bezig…' : (wasReleasedBefore(brief) ? 'Opnieuw vrijgeven aan klant' : 'Vrijgeven aan klant') + (drafts.length ? ' (' + sendCount + ' van ' + drafts.length + ' voorstellen)' : '')}
            </button>
            <button type="button" disabled={!!busy || running} onClick={() => setRegenOpen(!regenOpen)} aria-expanded={regenOpen} style={{ ...btnSecondary, background: regenOpen ? '#F4F1E4' : '#fff' }}>
              Alles opnieuw schrijven…
            </button>
          </div>
          {regenOpen && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12.5, color: '#383209', marginBottom: 5, lineHeight: 1.5 }}>
                Alle voorstellen in de lijst (ook gecombineerde of zelf geschreven) worden vervangen door 3 nieuwe. Wat verwacht je, of wat moet er anders? Dit gaat mee in de instructie aan de AI (optioneel).
              </div>
              <AutoTextarea minHeight={60} style={taStyle} value={regenComment} maxLength={1000} placeholder="Bijv. 'korter en directer' of 'noem de actie eerder'" onChange={(e) => setRegenComment(e.target.value)} />
              <button
                type="button"
                disabled={!!busy || running}
                onClick={async () => {
                  if (typeof window !== 'undefined' && !window.confirm('Alle voorstellen vervangen door 3 nieuwe?' + (dirty ? ' Je aanpassingen gaan verloren.' : ''))) return;
                  const out = await call('POST', { action: 'regenerate', comment: regenComment }, 'regen');
                  if (out) { setRegenOpen(false); setRegenComment(''); }
                }}
                className="btn-primary"
                style={{ marginTop: 10, padding: '10px 18px', flex: 'none' }}
              >
                {busy === 'regen' ? 'Bezig met starten…' : 'Schrijf 3 nieuwe voorstellen'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// The producer's check of what the client changed in the script after TFA's
// proposals. Nothing the client edited counts as approved until this panel
// says so: approve it, or send a counter proposal in the app (the client gets
// an email and answers on their status page).
// Adds ElevenLabs v4 audio tags (English) to the locked final script, so it can
// be pasted straight into ElevenLabs. Only shown once the client has confirmed
// and any script check is done. The approved script itself is never changed.
// Extra voices on a brief, next to the voice the client chose (a spot with a
// conversation or background voices often uses more). Staff pick a name from
// the dropdown or type a new one; a new name is remembered for next time.
// An e-mail address that may only wrap right after the "@", never in the
// middle of the name or the domain (so ".nl" never ends up on its own line).
function emailWithBreaks(email) {
  const parts = String(email).split('@');
  if (parts.length !== 2) return email;
  return <span style={{ wordBreak: 'normal', overflowWrap: 'normal' }}>{parts[0]}@<wbr />{parts[1]}</span>;
}

// Change the MAIN voice of a brief (staff only), with an optional reason that
// goes into the history. Pick a library voice from the list or type a new name;
// a new name is remembered in the library (hidden from clients).
function ChangeVoice({ brief, onUpdated }) {
  const [open, setOpen] = useState(false);
  const [known, setKnown] = useState([]);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    fetch(`/api/dashboard/briefs/${brief.id}/voices`).then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && Array.isArray(d.voices) && !cancelled) setKnown(d.voices); }).catch(() => {});
    return () => { cancelled = true; };
  }, [open, brief.id]);
  const current = brief.selectedVoiceLabel || '';
  const options = known.filter((v) => String(v.name).toLowerCase() !== current.toLowerCase());
  const unchanged = !name.trim() || name.trim().toLowerCase() === current.toLowerCase();
  async function save() {
    if (unchanged || busy) return;
    setBusy(true); setErr('');
    try {
      const picked = known.find((v) => String(v.name).toLowerCase() === name.trim().toLowerCase());
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/voice`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim(), voiceId: picked ? picked.id : undefined, reason: reason.trim() }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setErr(data && data.error === 'unchanged' ? 'Dit is al de gekozen stem.' : 'Opslaan lukte niet. Probeer het opnieuw.');
      else { onUpdated({ id: brief.id, ...data }); setOpen(false); setName(''); setReason(''); }
    } catch (e) { setErr('Opslaan lukte niet. Probeer het opnieuw.'); }
    setBusy(false);
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={{ flex: 'none', border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '4px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', color: '#383209' }}>
        {current ? 'Wijzig stem' : 'Stem kiezen'}
      </button>
    );
  }
  return (
    <div style={{ marginTop: 12, padding: '12px 14px', border: '1px solid #E4E0D2', borderRadius: 10, background: '#FBFAF5', maxWidth: 480 }}>
      <div style={{ ...META_TEXT, fontWeight: 600, marginBottom: 8 }}>{current ? 'Stem wijzigen' : 'Stem kiezen'}</div>
      <input
        list={'cv-' + brief.id}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Kies of typ de nieuwe stem"
        aria-label="Nieuwe stem"
        maxLength={60}
        style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #D8D4C8', borderRadius: 8, padding: '8px 10px', fontSize: 13.5, background: '#fff' }}
      />
      <datalist id={'cv-' + brief.id}>{options.map((v) => <option key={v.id} value={v.name} />)}</datalist>
      <textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reden (optioneel), bijv. de klant wilde een warmere stem"
        aria-label="Reden voor de wijziging"
        maxLength={600}
        rows={2}
        style={{ width: '100%', boxSizing: 'border-box', marginTop: 8, border: '1px solid #D8D4C8', borderRadius: 8, padding: '8px 10px', fontSize: 13, lineHeight: 1.5, background: '#fff', fontFamily: 'inherit', resize: 'vertical' }}
      />
      <div style={{ ...META_TEXT, marginTop: 6 }}>Staat de naam er niet bij? Typ hem in, hij blijft daarna in de lijst staan. De klant krijgt hier geen bericht van (in zijn overzicht staat wel de nieuwe stem). De wijziging komt in de historie.</div>
      {err && <div role="alert" style={{ color: '#9A2B1F', fontSize: 12, marginTop: 6 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button type="button" onClick={save} disabled={unchanged || busy} style={{ border: 0, background: '#1D1D1D', color: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 12.5, fontWeight: 600, cursor: unchanged || busy ? 'default' : 'pointer', opacity: unchanged || busy ? 0.5 : 1 }}>
          {busy ? 'Bezig…' : 'Stem opslaan'}
        </button>
        <button type="button" onClick={() => { setOpen(false); setErr(''); }} disabled={busy} style={{ border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', color: '#383209' }}>
          Annuleren
        </button>
      </div>
    </div>
  );
}

function extraVoiceNames(b) {
  try { const v = JSON.parse((b && b.extraVoices) || '[]'); return Array.isArray(v) ? v.map((x) => x && x.name).filter(Boolean) : []; } catch (e) { return []; }
}
function extraVoiceItems(b) {
  try { const v = JSON.parse((b && b.extraVoices) || '[]'); return Array.isArray(v) ? v.filter((x) => x && x.name) : []; } catch (e) { return []; }
}
function extraVoiceCount(b) {
  try { const v = JSON.parse((b && b.extraVoices) || '[]'); return Array.isArray(v) ? v.length : 0; } catch (e) { return 0; }
}

function ExtraVoices({ brief, poolVoices, poolTracks, PlayBtn, Progress, onUpdated }) {
  const list = (() => { try { const v = JSON.parse(brief.extraVoices || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } })();
  const [known, setKnown] = useState([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/dashboard/briefs/${brief.id}/voices`).then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && Array.isArray(d.voices) && !cancelled) setKnown(d.voices); }).catch(() => {});
    return () => { cancelled = true; };
  }, [brief.id, list.length]);
  async function save(next) {
    setBusy(true); setErr('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/voices`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voices: next }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setErr('Opslaan lukte niet. Probeer het opnieuw.');
      else { onUpdated({ id: brief.id, extraVoices: data.extraVoices, ...(data.eventLog ? { eventLog: data.eventLog } : {}) }); setDraft(''); }
    } catch (e) { setErr('Opslaan lukte niet. Probeer het opnieuw.'); }
    setBusy(false);
  }
  const used = new Set(list.map((v) => String(v.name).toLowerCase()).concat([String(brief.selectedVoiceLabel || '').toLowerCase()]));
  const options = known.filter((v) => !used.has(String(v.name).toLowerCase()));
  const add = () => { const name = draft.trim(); if (!name || busy) return; save(list.concat([{ name }])); };
  // Which part of the spot a voice is for, and its music. Both optional; an old row without them keeps working.
  const varN = brief.needsVariations ? variationsCountOf(brief) : 0;
  const partOptions = ['Hoofdspot'].concat(Array.from({ length: varN }).map((_, i) => 'Variatie ' + (i + 1))).concat(varN > 1 ? ['Alle variaties'] : []);
  const setField = (idx, patch) => save(list.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
  return (
    <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid #ECE9DF' }}>
      <div style={{ ...META_TEXT, fontWeight: 600, marginBottom: 8 }}>Extra stemmen</div>
      {list.map((v, idx) => {
        const match = poolVoices ? poolVoices.find((x) => x.id === v.id) : null;
        const pid = 'xv:' + (v.id || v.name);
        return (
          <div key={pid} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {match && match.audioUrl && <PlayBtn id={pid} url={match.audioUrl} />}
              <span style={FIELD_VALUE}>{v.name}</span>
              <CopyButton text={v.name} />
              <button type="button" aria-label={'Verwijder ' + v.name} disabled={busy} onClick={() => save(list.filter((x) => x.name !== v.name))}
                style={{ flex: 'none', border: 0, background: 'transparent', color: '#8A8678', fontSize: 18, lineHeight: 1, cursor: 'pointer', padding: '2px 6px' }}>×</button>
            </div>
            <div style={{ marginLeft: match && match.audioUrl ? 44 : 0, maxWidth: 360 }}><Progress id={pid} /></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6, marginLeft: match && match.audioUrl ? 44 : 0 }}>
              <input list={'xp-' + brief.id} defaultValue={v.part || ''} key={'p' + pid + (v.part || '')} placeholder="Onderdeel (optioneel)" aria-label={'Onderdeel voor ' + v.name} maxLength={40} disabled={busy}
                onBlur={(e) => { const val = e.target.value.trim(); if (val !== (v.part || '')) setField(idx, { part: val }); }}
                style={{ width: 160, border: '1px solid #E3DFD2', borderRadius: 7, padding: '5px 8px', fontSize: 12.5, background: '#fff' }} />
              <input list={'xm-' + brief.id} defaultValue={v.music || ''} key={'m' + pid + (v.music || '')} placeholder="Muziek (optioneel)" aria-label={'Muziek voor ' + v.name} maxLength={80} disabled={busy}
                onBlur={(e) => { const val = e.target.value.trim(); if (val !== (v.music || '')) setField(idx, { music: val }); }}
                style={{ width: 200, border: '1px solid #E3DFD2', borderRadius: 7, padding: '5px 8px', fontSize: 12.5, background: '#fff' }} />
            </div>
          </div>
        );
      })}
      <datalist id={'xp-' + brief.id}>{partOptions.concat(['Anders']).map((o) => <option key={o} value={o} />)}</datalist>
      <datalist id={'xm-' + brief.id}>{(poolTracks || []).map((t) => <option key={t.id} value={t.title} />)}</datalist>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          list={'xv-' + brief.id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          placeholder="Kies of typ een naam"
          aria-label="Naam van extra stem"
          maxLength={60}
          style={{ flex: '1 1 180px', minWidth: 0, maxWidth: 260, border: '1px solid #D8D4C8', borderRadius: 8, padding: '7px 10px', fontSize: 13.5, background: '#fff' }}
        />
        <datalist id={'xv-' + brief.id}>{options.map((v) => <option key={v.id} value={v.name} />)}</datalist>
        <button type="button" onClick={add} disabled={busy || !draft.trim()}
          style={{ border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '7px 12px', fontSize: 12.5, fontWeight: 600, cursor: busy || !draft.trim() ? 'default' : 'pointer', opacity: busy || !draft.trim() ? 0.5 : 1, color: '#383209' }}>
          Toevoegen
        </button>
      </div>
      <div style={{ ...META_TEXT, marginTop: 6 }}>Staat de naam er niet bij? Typ hem gewoon in, hij blijft daarna in de lijst staan. Per stem kun je het onderdeel (bijvoorbeeld Variatie 2) en de muziek erbij zetten; dat komt in de Afgerond-tabel en de leveringsmail.</div>
      {err && <div role="alert" style={{ color: '#9A2B1F', fontSize: 12, marginTop: 6 }}>{err}</div>}
    </div>
  );
}

function ScriptTagsPanel({ brief, cardStyle, onUpdated }) {
  const saved = (() => { try { return brief.scriptTags ? JSON.parse(brief.scriptTags) : null; } catch (e) { return null; } })();
  const [density, setDensity] = useState('normaal');
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setError(''); setInstruction(''); }, [brief.id]);
  const mainNow = brief.editedScript !== null && brief.editedScript !== undefined ? brief.editedScript : brief.generatedScript || '';
  const stale = saved && saved.items && saved.items[0] && String(saved.items[0].source || '').trim() !== String(mainNow || '').trim();

  async function run() {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/script-tags`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ density, instruction }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.message || 'Dat is niet gelukt. Probeer het opnieuw.');
      else onUpdated({ id: brief.id, scriptTags: data.scriptTags });
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
    setBusy(false);
  }
  async function clear() {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/script-tags`, { method: 'DELETE' });
      if (res.ok) onUpdated({ id: brief.id, scriptTags: '' });
    } catch (e) { /* nothing to do */ }
    setBusy(false);
  }

  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 14, fontWeight: 700, color: '#1D1D1D' }}>Script met v4-tags (ElevenLabs)</div>
      <div style={{ ...META_TEXT, marginTop: 2, marginBottom: 12 }}>
        De AI voegt Engelse audio-tags toe aan het definitieve script, met de brief als context. De Nederlandse tekst blijft precies hetzelfde; het goedgekeurde script wordt niet aangepast.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <select value={density} onChange={(e) => setDensity(e.target.value)} disabled={busy} style={{ padding: '6px 8px', fontSize: 13, borderRadius: 6, border: '1px solid #D9D6CB' }} aria-label="Hoeveel tags">
          <option value="licht">Weinig tags</option>
          <option value="normaal">Normaal</option>
          <option value="expressief">Expressief</option>
        </select>
        <input value={instruction} onChange={(e) => setInstruction(e.target.value)} disabled={busy} maxLength={600} placeholder="Optioneel: extra aanwijzing, bv. 'iets rustiger' of 'meer energie in de opening'" style={{ flex: 1, minWidth: 220, padding: '6px 8px', fontSize: 13, borderRadius: 6, border: '1px solid #D9D6CB' }} />
        <button type="button" onClick={run} disabled={busy} style={{ padding: '7px 14px', fontSize: 13, fontWeight: 600, borderRadius: 6, border: 'none', background: '#383209', color: '#fff', cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Bezig met taggen…' : saved ? 'Opnieuw genereren' : 'Voeg v4-tags toe'}
        </button>
      </div>
      {error && <div style={{ fontSize: 13, color: '#9B2C2C', marginBottom: 8 }}>{error}</div>}
      {saved && Array.isArray(saved.items) && (
        <div style={{ marginTop: 10 }}>
          {stale && <div style={{ marginBottom: 10 }}><Indicator tone="attention" icon="alert" label="Het script is gewijzigd sinds deze tags: genereer opnieuw" /></div>}
          <div style={{ ...META_TEXT, marginBottom: 8 }}>Gemaakt op {formatShortDateTime(saved.createdAt)} · {saved.density}</div>
          {saved.items.map((it, idx) => (
            <div key={idx} style={{ borderTop: idx ? '1px solid #EEECE3' : 'none', paddingTop: idx ? 10 : 0, marginTop: idx ? 10 : 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{it.label} <span style={{ fontWeight: 400, color: '#6B675D' }}>· {it.count} {it.count === 1 ? 'tag' : 'tags'}</span></span>
                <CopyButton text={it.tagged} />
              </div>
              {it.trailing && <div style={{ ...META_TEXT, color: '#9B2C2C', marginBottom: 4 }}>Er staat een tag helemaal aan het einde: die heeft geen effect, haal hem weg.</div>}
              <div style={SCRIPT_BOX}>{it.tagged}</div>
            </div>
          ))}
          <div style={{ ...META_TEXT, marginTop: 10, fontSize: 11.5 }}>
            Tags werken per stem anders: luister even na in ElevenLabs. <button type="button" onClick={clear} disabled={busy} style={{ border: 'none', background: 'none', padding: 0, color: '#383209', textDecoration: 'underline', cursor: 'pointer', fontSize: 11.5 }}>Verwijder deze versie</button>
          </div>
        </div>
      )}
    </div>
  );
}

// What we sent next to what the client made of it, in one view. Used for the
// script check and in Historie. "Naast elkaar" is the default; the other
// tabs show one side only or the merged changes.
function describeScriptText(main, variations) {
  const parts = ['Hoofdspot:\n' + String(main || '').trim()];
  (variations || []).forEach((v, i, all) => {
    if (String(v || '').trim()) parts.push((all.length > 1 ? 'Variatie ' + (i + 1) : 'Variatie') + ':\n' + String(v).trim());
  });
  return parts.join('\n\n');
}

function draftVariationsOfBrief(brief) {
  const entry = parseJsonArray(brief.scriptHistory).find((h) => h && h.createdAt === brief.scriptGeneratedAt);
  if (!entry) return [];
  if (Array.isArray(entry.variations) && entry.variations.length) return entry.variations.map((v) => String(v || ''));
  return entry.variation ? [String(entry.variation)] : [];
}

function SentVsClient({ sent, client, sentLabel = 'Wat wij stuurden', clientLabel = 'Wat de klant maakte' }) {
  const [view, setView] = useState('side');
  const tokens = diffWords(sent || '', client || '');
  const same = !hasDiff(tokens);
  const VIEWS = [['side', 'Naast elkaar'], ['diff', 'Wijzigingen'], ['sent', 'Verstuurd'], ['client', 'Van klant']];
  const box = { background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 10, padding: '12px 14px', fontSize: 14, lineHeight: 1.65, whiteSpace: 'pre-wrap', minWidth: 0 };
  const head = { fontSize: 11.5, fontWeight: 500, color: '#6B675D', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 6 };
  const removed = { textDecoration: 'line-through', color: '#B06156', background: 'rgba(194,81,63,.08)' };
  const added = { background: 'rgba(230,200,88,.4)', color: '#1D1D1D', fontWeight: 600, borderRadius: 3 };
  return (
    <div>
      <div role="tablist" aria-label="Weergave" style={{ display: 'inline-flex', gap: 2, padding: 2, background: '#F1EFE7', borderRadius: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        {VIEWS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}
            style={{ border: 0, borderRadius: 6, padding: '5px 11px', fontSize: 12.5, cursor: 'pointer', background: view === k ? '#FFFFFF' : 'transparent', color: view === k ? '#1D1D1D' : '#5C5850', fontWeight: view === k ? 500 : 400, boxShadow: view === k ? '0 1px 2px rgba(29,29,29,.08)' : 'none' }}>
            {l}
          </button>
        ))}
      </div>
      {same && <div style={{ fontSize: 12.5, color: '#6B675D', marginBottom: 8 }}>Geen verschil met wat wij stuurden.</div>}
      {view === 'side' && (
        <div className="tfa-sidebyside" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, alignItems: 'start' }}>
          <div>
            <div style={head}>{sentLabel}</div>
            <div style={box}>{tokens.filter((t) => t.type !== 'added').map((t, i) => (t.type === 'removed' ? <span key={i} style={removed}>{t.text}</span> : <span key={i}>{t.text}</span>))}</div>
          </div>
          <div>
            <div style={head}>{clientLabel}</div>
            <div style={box}>{tokens.filter((t) => t.type !== 'removed').map((t, i) => (t.type === 'added' ? <span key={i} style={added}>{t.text}</span> : <span key={i}>{t.text}</span>))}</div>
          </div>
        </div>
      )}
      {view === 'diff' && <div style={box}><DiffText tokens={tokens} /></div>}
      {view === 'sent' && <><div style={head}>{sentLabel}</div><div style={box}>{sent}</div></>}
      {view === 'client' && <><div style={head}>{clientLabel}</div><div style={box}>{client}</div></>}
    </div>
  );
}

// The steps of the script check, newest first, so it is always clear what the
// latest thing is: what we sent, what the client changed, what we answered.
const SCRIPT_FLOW_TYPES = ['released', 'script_chosen', 'client_edit', 'script_approved', 'script_changed_after_confirm', 'finalized', 'audit_counter', 'counter_replied', 'counter_accepted', 'audit_approved', 'audit_withdrawn', 'review_approved', 'no_fit', 'script_locked', 'script_unlocked'];
function scriptFlowEvents(brief) {
  try {
    const parsed = brief.eventLog ? JSON.parse(brief.eventLog) : [];
    return Array.isArray(parsed) ? parsed.filter((e) => SCRIPT_FLOW_TYPES.includes(e.type)).reverse() : [];
  } catch (e) { return []; }
}

function ScriptAuditPanel({ brief, cardStyle, onUpdated, onMessage }) {
  const changes = scriptChangesOf(brief);
  const status = brief.scriptAuditStatus || '';
  const [note, setNote] = useState('');
  const mainNow = brief.editedScript !== null && brief.editedScript !== undefined ? brief.editedScript : brief.generatedScript || '';
  // A new counter proposal starts from the last one we sent, not from the client's text.
  const startText = status === 'counter' && brief.scriptCounterText ? brief.scriptCounterText : mainNow;
  const [counter, setCounter] = useState(startText);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [showCounter, setShowCounter] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  // What the client told us about the script (their reply, or messages in SpotFlow), and the AI draft built from it.
  const feedbackItems = clientScriptFeedback(brief);
  // The reply to our counter proposal already has its own card further down; the purple card lists the rest.
  const replyShownBelow = status === 'pending' && !!brief.scriptAuditReply;
  const shownFeedback = feedbackItems.filter((it) => !(it.source === 'reply' && replyShownBelow));
  const [assistExtra, setAssistExtra] = useState('');
  const [assistBusy, setAssistBusy] = useState(false);
  const [assistNote, setAssistNote] = useState(null);
  // The AI draft that was started by itself when the client's feedback arrived.
  const autoDraft = counterDraftOf(brief);
  const autoReady = !!(autoDraft && autoDraft.current && autoDraft.status === 'ready');
  const autoRunning = !!(autoDraft && autoDraft.current && autoDraft.status === 'running');
  useEffect(() => {
    if (!autoRunning) return undefined;
    let cancelled = false;
    const timer = setInterval(() => { fetch(`/api/dashboard/briefs/${brief.id}/scripts`).then((r) => (r.ok ? r.json() : null)).then((data) => { if (data && !cancelled) onUpdated(data); }).catch(() => {}); }, 4000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [brief.id, autoRunning]); // eslint-disable-line react-hooks/exhaustive-deps
  // When the draft is ready and nobody has typed in the counter box yet, put it there.
  useEffect(() => {
    if (autoReady && counter === startText) {
      setCounter(autoDraft.text);
      setShowCounter(true);
      setAssistNote({ ok: true, text: 'Dit concept schreef de AI automatisch toen de klant reageerde. Lees het na en pas het aan: er gaat niets naar de klant tot je zelf op Verstuur klikt.' });
    }
  }, [autoReady, autoDraft && autoDraft.at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setNote(''); setCounter(startText); setShowCounter(false); setConfirmApprove(false); setConfirmWithdraw(false); setError(''); setAssistNote(null); setAssistExtra(''); }, [brief.id, brief.scriptAuditStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  // A script the client confirmed without changing it, but about which they wrote to us, still needs a decision from us.
  const feedbackOnly = !changes.any && !status && feedbackItems.length > 0;
  if (!brief.finalizedAt || (!changes.any && !status && !feedbackOnly)) return null;

  async function draftFromFeedback() {
    setAssistBusy(true); setAssistNote(null);
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/script-assist`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ extra: assistExtra }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.text) setAssistNote({ ok: false, text: data.message || 'Het is niet gelukt om een concept te schrijven.' });
      else { setCounter(data.text); setAssistNote({ ok: true, text: 'Concept van de AI staat hieronder. Lees het na en pas het aan: er gaat niets naar de klant tot je zelf op Verstuur klikt.' }); }
    } catch (e) { setAssistNote({ ok: false, text: 'Geen verbinding. Probeer het opnieuw.' }); }
    setAssistBusy(false);
  }

  async function act(body, label) {
    setBusy(label); setError('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/script-audit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.message || 'Dat is niet gelukt. Probeer het opnieuw.');
      else onUpdated(data);
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
    setBusy('');
  }

  const generated = brief.generatedScript || '';
  const pill = status === 'approved'
    ? { t: 'Akkoord', tone: 'ok', icon: 'check' }
    : status === 'counter' && brief.productionStatus === 'approved'
      ? { t: 'Beslissen', tone: 'attention', icon: 'alert' }
    : status === 'counter'
      ? { t: 'Wacht op klant', tone: 'neutral', icon: 'clock' }
      : { t: 'Controleren', tone: 'attention', icon: 'alert' };
  const btn = { border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' };
  // Production already runs (review round sent, feedback, or approved): a new or different script
  // may mean the audio has to be recorded again.
  const productionRunning = ['awaiting_review', 'in_revision', 'approved'].includes(brief.productionStatus);
  const approvedWhileCounter = status === 'counter' && brief.productionStatus === 'approved';

  const flow = scriptFlowEvents(brief);
  const comparisonBlock = (
    <>
      {changes.main && (
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: '#1D1D1D', marginBottom: 8, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>Hoofdspot <span style={{ marginLeft: 'auto' }}><LengthChip text={mainNow} brief={brief} /></span></div>
          <SentVsClient sent={generated} client={mainNow} />
        </div>
      )}
      {variationsCountOf(brief) > 0 && Array.from({ length: variationsCountOf(brief) }).map((_, vi) => {
        const drafts = draftVariationsOfBrief(brief);
        const sentV = drafts[vi] !== undefined && drafts[vi] !== '' ? drafts[vi] : generated;
        const cur = parseJsonArray(brief.variationScripts)[vi] || '';
        const info = variationInfoLabelFull(parseVariationInfo(brief)[vi]);
        const changed = changes.variations.includes(vi);
        return (
          <div key={'v' + vi} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 500, color: '#1D1D1D', marginBottom: 2, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>{variationsCountOf(brief) > 1 ? 'Variatie ' + (vi + 1) : 'Variatie'} <span style={{ marginLeft: 'auto' }}><LengthChip text={cur || sentV} brief={brief} /></span></div>
            <div style={{ fontSize: 12.5, color: '#6B675D', marginBottom: 8 }}>{info ? 'Gewenst door de klant: ' + info : 'De klant gaf geen toelichting'}{changed ? '' : ' · niet aangepast'}</div>
            {changed && <SentVsClient sent={sentV} client={cur} />}
          </div>
        );
      })}

    </>
  );
  const body = (
    <div style={{ ...cardStyle, border: '1px solid #ECE9DF', boxShadow: 'none', borderRadius: 12, padding: '20px 22px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 6 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>Scriptcontrole</div>
        <Indicator tone={pill.tone} icon={pill.icon} label={pill.t} />
      </div>
      <div style={{ ...META_TEXT, marginBottom: 10 }}>
        {feedbackOnly ? 'De klant liet het script staan, maar schreef ons er iets over. Lees het hieronder en kies: akkoord, een bericht, of een tegenvoorstel.' : 'De klant paste het script aan na onze voorstellen en weet dat het pas definitief is na jouw controle.'}
      </div>
      {shownFeedback.length > 0 && status !== 'approved' && (
        <div style={{ margin: '0 0 14px', border: '1px solid #D5CBEC', background: '#F6F2FC', borderRadius: 10, padding: '12px 14px' }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6, color: '#4C3A7A' }}>Wat de klant zei over het script</div>
          {shownFeedback.map((it, i) => (
            <div key={i} style={{ fontSize: 13, lineHeight: 1.55, whiteSpace: 'pre-wrap', marginTop: i ? 8 : 0 }}>
              <span style={{ fontSize: 11.5, color: '#6B675D' }}>{it.label}{it.at ? ' · ' + formatShortDateTime(it.at) : ''}: </span>{it.text}
            </div>
          ))}
        </div>
      )}

      {approvedWhileCounter && (
        <div role="alert" style={{ margin: '4px 0 14px', border: '1.5px solid #C9553D', background: '#FDF1EE', borderRadius: 10, padding: '14px 16px' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4, color: '#8A2E1B' }}>De klant keurde de review goed{brief.reviewApprovedAt ? ' op ' + formatDateTime(brief.reviewApprovedAt) : ''}, terwijl ons tegenvoorstel nog openstond</div>
          <div style={{ fontSize: 13, lineHeight: 1.55, color: '#1D1D1D' }}>
            De goedgekeurde audio is gemaakt met het eerdere script. Kies wat er met het tegenvoorstel gebeurt: intrekken en verder naar levering, of laten staan en eerst overleggen (bijvoorbeeld met het agentschap), want dan blijft dit open staan.
          </div>
          {!confirmWithdraw ? (
            <div style={{ marginTop: 10 }}>
              <button type="button" disabled={!!busy} onClick={() => setConfirmWithdraw(true)} style={{ ...btn, background: '#1D1D1D', color: '#fff', border: '1px solid #1D1D1D' }}>Tegenvoorstel intrekken</button>
            </div>
          ) : (
            <div style={{ marginTop: 10, fontSize: 13, lineHeight: 1.5 }}>
              Het tegenvoorstel wordt gesloten en de versie van de klant blijft staan. De klant krijgt hier geen e-mail van. Ons tegenvoorstel blijft zichtbaar in de historie.
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <button type="button" disabled={!!busy} onClick={() => act({ action: 'withdraw' }, 'withdraw')} style={{ ...btn, background: '#1D1D1D', color: '#fff', border: '1px solid #1D1D1D' }}>{busy === 'withdraw' ? 'Bezig…' : 'Ja, intrekken'}</button>
                <button type="button" disabled={!!busy} onClick={() => setConfirmWithdraw(false)} style={btn}>Annuleren</button>
              </div>
            </div>
          )}
        </div>
      )}
      {/* What happened last comes first. */}
      {status === 'counter' && (
        <div style={{ margin: '4px 0 14px', border: '1.5px solid #E6C858', background: '#FFFBEA', borderRadius: 10, padding: '14px 16px' }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 2 }}>Laatst naar de klant gestuurd{brief.scriptAuditedAt ? ', op ' + formatDateTime(brief.scriptAuditedAt) : ''}</div>
          <div style={{ ...META_TEXT, marginBottom: 10 }}>{approvedWhileCounter ? 'Dit is ons tegenvoorstel. De klant heeft er niet op gereageerd.' : 'Dit is ons tegenvoorstel. De klant moet hier nog op reageren.'}</div>
          {brief.scriptAuditNote && <div style={{ fontSize: 13, lineHeight: 1.5, whiteSpace: 'pre-wrap', marginBottom: 10 }}><b>Onze toelichting:</b> {brief.scriptAuditNote}</div>}
          {brief.scriptCounterText ? (
            <GaugeBox text={brief.scriptCounterText} brief={brief}><div style={SCRIPT_BOX}>{brief.scriptCounterText}</div></GaugeBox>
          ) : <div style={META_TEXT}>Alleen een toelichting, geen voorgestelde tekst.</div>}
        </div>
      )}
      {status === 'pending' && brief.scriptAuditReply && (
        <div style={{ margin: '4px 0 14px' }}>
          <div style={{ background: '#FBF9EC', border: '1px solid #ECE9DF', borderRadius: 8, padding: '10px 12px', fontSize: 13, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
            <b>Reactie van de klant op ons voorstel:</b> {brief.scriptAuditReply}
          </div>
          {(brief.scriptCounterText || brief.scriptAuditNote) && (
            <div style={{ marginTop: 8, border: '1px solid #E3DFD2', background: '#F6F4EC', borderRadius: 8, padding: '10px 12px', fontSize: 13, lineHeight: 1.5 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Ons laatste tegenvoorstel{(scriptFlowEvents(brief).find((e) => e.type === 'audit_counter') || {}).at ? ' (' + formatDateTime(scriptFlowEvents(brief).find((e) => e.type === 'audit_counter').at) + ')' : ''}</div>
              {brief.scriptAuditNote && <div style={{ whiteSpace: 'pre-wrap' }}>{brief.scriptAuditNote}</div>}
              {brief.scriptCounterText && <div style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{brief.scriptCounterText}</div>}
            </div>
          )}
        </div>
      )}
      {flow.length > 1 && (
        <details style={{ margin: '0 0 12px' }}>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: '#4A473F' }}>Verloop ({flow.length} stappen, nieuwste eerst)</summary>
          <div style={{ marginTop: 6 }}>
            {flow.slice(0, 10).map((e, i) => (
              <div key={e.id || i} style={{ display: 'flex', gap: 10, padding: '5px 0', borderTop: i ? '1px solid #F0EEE6' : 'none', fontSize: 12.5, lineHeight: 1.45, fontWeight: i === 0 ? 600 : 400 }}>
                <span style={{ flex: 'none', width: 112, color: '#6B675D', fontWeight: 400 }}>{formatShortDateTime(e.at)}</span>
                <span style={{ flex: 'none', width: 44, fontSize: 10.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: e.actor === 'klant' ? '#6B4FA0' : '#6E5410' }}>{e.actor === 'klant' ? 'Klant' : 'TFA'}</span>
                <span style={{ minWidth: 0 }}>{e.text}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {status === 'counter' && comparisonBlock ? (
        <details style={{ margin: '0 0 6px' }}>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: '#4A473F' }}>Eerdere versies: wat wij stuurden en wat de klant maakte</summary>
          <div style={{ marginTop: 10 }}>{comparisonBlock}</div>
        </details>
      ) : comparisonBlock}

      {status === 'counter' && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#6E5410', display: 'flex', alignItems: 'center', gap: 6 }}>{approvedWhileCounter ? 'Het tegenvoorstel staat nog open' : '⏳ Wacht op reactie van de klant'}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
            <button type="button" disabled={!!busy} onClick={() => setShowCounter((v) => !v)} style={btn}>Nieuw tegenvoorstel sturen (vervangt het vorige)</button>
            {!confirmApprove && (
              <button type="button" disabled={!!busy} onClick={() => setConfirmApprove(true)} style={{ border: 0, background: 'transparent', fontSize: 12.5, fontWeight: 600, color: '#6B675D', textDecoration: 'underline', cursor: 'pointer', padding: '8px 4px' }}>
                Toch akkoord met de versie van de klant
              </button>
            )}
            <button type="button" onClick={() => onMessage && onMessage('script')} style={{ border: 0, background: 'transparent', padding: '8px 4px', fontSize: 12.5, fontWeight: 600, color: '#383209', textDecoration: 'underline', cursor: 'pointer' }}>
              Bericht aan klant
            </button>
          </div>
          {confirmApprove && (
            <div style={{ marginTop: 10, border: '1px solid #E3DFD2', background: '#FBF9F2', borderRadius: 8, padding: '10px 12px', fontSize: 13, lineHeight: 1.5 }}>
              Weet je het zeker? Het tegenvoorstel dat de klant nu heeft, vervalt en de versie van de klant wordt goedgekeurd.
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <button type="button" disabled={!!busy} onClick={() => act({ action: 'approve', notify: true }, 'approve')} style={{ ...btn, background: '#1D1D1D', color: '#fff', border: '1px solid #1D1D1D' }}>{busy === 'approve' ? 'Bezig…' : 'Ja, akkoord en klant laten weten'}</button>
                <button type="button" disabled={!!busy} onClick={() => act({ action: 'approve', notify: false }, 'approve-quiet')} style={btn}>{busy === 'approve-quiet' ? 'Bezig…' : 'Ja, akkoord (zonder mail)'}</button>
                <button type="button" disabled={!!busy} onClick={() => setConfirmApprove(false)} style={btn}>Annuleren</button>
              </div>
            </div>
          )}
        </div>
      )}
      {status !== 'approved' && status !== 'counter' && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 18 }}>
          <button type="button" disabled={!!busy} onClick={() => act({ action: 'approve', notify: true }, 'approve')} style={{ ...btn, background: '#1D1D1D', color: '#fff', border: '1px solid #1D1D1D' }}>
            {busy === 'approve' ? 'Bezig…' : 'Akkoord en klant laten weten'}
          </button>
          <button type="button" disabled={!!busy} onClick={() => act({ action: 'approve', notify: false }, 'approve-quiet')} style={btn}>
            {busy === 'approve-quiet' ? 'Bezig…' : 'Akkoord (zonder mail)'}
          </button>
          <button type="button" disabled={!!busy} onClick={() => setShowCounter((v) => !v)} style={btn}>Tegenvoorstel sturen</button>
          <button type="button" onClick={() => onMessage && onMessage('script')} style={{ border: 0, background: 'transparent', padding: '8px 4px', fontSize: 12.5, fontWeight: 600, color: '#383209', textDecoration: 'underline', cursor: 'pointer' }}>
            Bericht aan klant
          </button>
        </div>
      )}
      {status !== 'approved' && showCounter && (
        <div style={{ marginTop: 10 }}>
          {productionRunning && (
            <div role="note" style={{ border: '1px solid #E6C858', background: '#FFF8DC', borderRadius: 8, padding: '9px 12px', fontSize: 12.5, lineHeight: 1.5, marginBottom: 10 }}>
              <b>Let op:</b> de productie loopt al ({brief.productionStatus === 'approved' ? 'de klant keurde de review goed' : brief.productionStatus === 'in_revision' ? 'er is feedback van de klant' : 'er staat een reviewronde bij de klant'}). Een ander script kan betekenen dat de audio opnieuw moet worden ingesproken.
            </div>
          )}
          <div style={{ fontSize: 12, color: '#5C5850', marginBottom: 4 }}>Toelichting aan de klant</div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1500} placeholder="Bijv. de zin over de prijs past niet in 20 seconden, daarom stellen we dit voor" style={{ width: '100%', minHeight: 60, fontSize: 13, lineHeight: 1.5, padding: '8px 10px', border: '1px solid #DAD6C8', borderRadius: 8, fontFamily: 'inherit', boxSizing: 'border-box' }} />
          <div style={{ fontSize: 12, color: '#5C5850', margin: '8px 0 4px' }}>Voorgestelde tekst (optioneel, de klant kan die met één klik overnemen)</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
            <input
              value={assistExtra}
              onChange={(e) => setAssistExtra(e.target.value)}
              maxLength={200}
              placeholder="Extra aanwijzing voor de AI (optioneel), bijv. 'korter, tagline behouden'"
              aria-label="Extra aanwijzing voor de AI"
              style={{ flex: '1 1 240px', minWidth: 0, border: '1px solid #D4CFC0', borderRadius: 8, padding: '8px 10px', fontSize: 12.5, fontFamily: 'inherit' }}
            />
            <button type="button" disabled={!!busy || assistBusy || (!feedbackItems.length && !assistExtra.trim())} onClick={draftFromFeedback} style={btn}>
              {assistBusy ? 'Bezig met schrijven…' : 'Concept schrijven uit feedback (AI)'}
            </button>
          </div>
          {!feedbackItems.length && <div style={{ fontSize: 12, color: '#767167', marginBottom: 8 }}>Er staat nog geen feedback van de klant in SpotFlow. Voeg die toe in het tabblad Berichten, of typ hierboven zelf een aanwijzing.</div>}
          {assistNote && <div role="status" style={{ fontSize: 12.5, fontWeight: 500, marginBottom: 8, color: assistNote.ok ? '#1F6B4A' : '#C2513F' }}>{assistNote.text}</div>}
          <div style={{ paddingTop: 22 }}><GaugeBox text={counter} brief={brief}><textarea value={counter} onChange={(e) => setCounter(e.target.value)} maxLength={4000} style={{ width: '100%', minHeight: 90, fontSize: 13, lineHeight: 1.55, padding: '8px 10px', border: '1px solid #DAD6C8', borderRadius: 8, fontFamily: 'inherit', boxSizing: 'border-box' }} /></GaugeBox></div>
          <div style={{ marginTop: 8 }}>
            <button
              type="button"
              disabled={!!busy || (!note.trim() && !counter.trim())}
              onClick={() => act({ action: 'counter', note, counterText: counter.trim() === mainNow.trim() ? '' : counter }, 'counter')}
              style={{ ...btn, background: '#E6C858', border: '1px solid #E6C858', color: '#1D1D1D' }}
            >
              {busy === 'counter' ? 'Bezig…' : 'Verstuur tegenvoorstel (e-mail naar klant)'}
            </button>
          </div>
        </div>
      )}
      {error && <div style={{ marginTop: 8, fontSize: 12.5, fontWeight: 600, color: '#C2513F' }}>{error}</div>}
    </div>
  );
  // A finished check folds away: it is history, not something to act on.
  if (status === 'approved') {
    return (
      <details style={{ padding: '0 4px' }}>
        <summary style={{ cursor: 'pointer', fontSize: 12.5, color: '#6B675D', display: 'flex', alignItems: 'center', gap: 8, listStyle: 'revert' }}>
          <Indicator tone="ok" icon="check" label="Scriptcontrole afgerond" /> <span>{brief.scriptAuditedAt ? formatShortDateTime(brief.scriptAuditedAt) : ''}</span>
        </summary>
        <div style={{ marginTop: 8 }}>{body}</div>
      </details>
    );
  }
  return body;
}

function ModalSectionTitle({ children }) {
  return <div style={{ fontSize: 12, fontWeight: 500, color: '#6B675D', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>{children}</div>;
}

// One round's feedback list, in the dashboard's Productie & review tab.
// Two things this fixes over the old plain list:
//  1. `whiteSpace: 'pre-wrap'` on the actual text — a client's line breaks
//     and "- " bullet points were being silently collapsed onto one run-on
//     line by normal HTML whitespace rules, even though they typed it with
//     real formatting.
//  2. The most recent piece of feedback (the one a producer actually needs
//     to act on) is shown full-size and highlighted; anything older is
//     collapsed into a small "+N eerdere reacties" stack that expands on
//     hover, so the newest is never buried under a scroll of older notes.
function FeedbackStack({ feedback, onMail }) {
  const [hovered, setHovered] = useState(false);
  if (!feedback || !feedback.length) return null;
  const ordered = feedback.slice().reverse(); // newest first
  const latest = ordered[0];
  const older = ordered.slice(1);
  return (
    <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid #F3F1EA' }}>
      <div style={{ fontSize: 11, color: '#6B675D', marginBottom: 3, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span>{formatDateTime(latest.createdAt)} · nieuwste</span>
        {onMail && <button type="button" onClick={() => onMail(latest.id)} title="Mail de klant, met deze feedback als citaat" style={{ border: '1px solid #D6D2C6', background: '#fff', borderRadius: 6, padding: '2px 9px', fontSize: 11.5, fontWeight: 600, color: '#383209', cursor: 'pointer', fontFamily: 'inherit' }}>Mail de klant hierover</button>}
      </div>
      <div
        style={{
          fontSize: 12.5, color: '#1D1D1D', lineHeight: 1.55, whiteSpace: 'pre-wrap', fontWeight: 500,
          background: '#FBF9EC', border: '1px solid #E6C858', borderLeft: '3px solid #E6C858', borderRadius: 6, padding: '7px 9px',
        }}
      >
        {latest.text}
      </div>
      {older.length > 0 && (
        <div onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} style={{ marginTop: 6 }}>
          {!hovered ? (
            <div
              style={{
                fontSize: 11, color: '#6B675D', fontStyle: 'italic', padding: '5px 8px', borderRadius: 5, background: '#FCFBF7',
                boxShadow: '0 2px 0 -1px #ECE9DF, 0 4px 0 -2px #F3F1EA',
              }}
            >
              + {older.length} eerdere reactie{older.length === 1 ? '' : 's'} · hover om te bekijken
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {older.map((f) => (
                <div key={f.id} style={{ fontSize: 11.5, color: '#6B675D', lineHeight: 1.5, whiteSpace: 'pre-wrap', padding: '5px 7px', background: '#FAFAF7', borderRadius: 5 }}>
                  <span style={{ color: '#B4B0A5', fontSize: 11 }}>{formatDateTime(f.createdAt)}: </span>
                  {f.text}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Sort comparator overrides for table columns whose value on a brief isn't
// already the plain string/date the generic `a[field] || ''` comparison in
// the `sorted` useMemo below can handle directly — a computed count, a
// derived boolean, or (hoofdspotLength) a number stored as text ('20' vs
// '6' should sort as 6 < 20, not string-lexicographically as '20' < '6').
// Module-scope since none of these close over component state, just the
// brief itself.
const SORT_GETTERS = {
  hoofdspotLength: (b) => parseInt(b.hoofdspotLength, 10) || 20,
  variationsCount: (b) => variationsCountOf(b),
  reviewRoundsCount: (b) => parseReviewRoundsOf(b).length,
  internalNotesCount: (b) => parseInternalNotes(b).length,
  tracksCount: (b) => parseSelectedTracks(b).length,
  daysOpen: (b) => (b.createdAt ? Math.floor((Date.now() - new Date(b.createdAt).getTime()) / 86400000) : -1),
  isUnseen: (b) => (isUnseenBrief(b) ? 1 : 0),
  scriptApproved: (b) => (b.scriptApproved ? 1 : 0),
  nextStep: (b) => nextStepOf(b).rank,
  scriptStage: (b) => scriptIndicator(b).rank,
  productionStage: (b) => productionIndicator(b).rank,
  overIncludedCap: (b) => (reviewOverIncludedCap(b) ? 1 : 0),
};

// Table helpers: quiet relative dates. The exact date stays in the tooltip.
function relativeTime(iso) {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (isNaN(t)) return '—';
  const min = Math.floor((Date.now() - t) / 60000);
  if (min < 1) return 'zojuist';
  if (min < 60) return min + ' min geleden';
  const h = Math.floor(min / 60);
  if (h < 24) return h + ' u geleden';
  const d = Math.floor(h / 24);
  if (d === 1) return 'gisteren';
  if (d < 14) return d + ' dagen geleden';
  return formatShortDateTime(iso).replace(/,.*$/, '');
}

// "18 dec" with "over 17 d" / "3 d te laat" next to it. Month-only or unknown
// dates show no counter, and a missing date is a quiet dash.
function airDateCell(b, due) {
  if (!b.airDate && !b.dateUnknown) return <span title="Nog niet opgegeven" aria-label="Nog niet opgegeven" role="img">—</span>;
  if (b.dateUnknown) return due.label;
  const d = new Date(b.airDate + 'T00:00:00');
  if (isNaN(d.getTime())) return due.label;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const label = d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).replace(/\./g, '');
  const days = Math.round((d.getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000);
  let hint = '';
  if (b.status !== 'done') {
    if (due.overdue) hint = Math.abs(days) + ' d te laat';
    else if (days === 0) hint = 'vandaag';
    else if (days > 0 && days <= 30) hint = 'over ' + days + ' d';
  }
  return <>{label}{hint && <span style={{ marginLeft: 8, fontSize: 12, color: due.overdue ? '#C2513F' : '#767167' }}>{hint}</span>}</>;
}

export default function DashboardClient({ briefs, readOnly = false }) {
  const router = useRouter();
  const [rows, setRows] = useState(briefs);
  // The "mail the client with context" dialog (see components/MailComposer.js).
  const [mailOpen, setMailOpen] = useState(null); // { preselect }
  const [range, setRange] = useState('all');
  const [sortField, setSortField] = useState('updatedAt');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  // Clicking a summary tile (To-do / Wacht op klant / ... / Geleverd, see
  // STAT_TILE_DEFS) filters the table below it to just that tile's briefs;
  // clicking the same tile again (or picking a different one) toggles back
  // to the full overview. Stores the tile KEY now, not a raw status string,
  // since a tile's filter can be based on something other than `status`
  // (delivered/approvedNotDelivered/unseen all read other fields).
  const [activeTile, setActiveTile] = useState(null);
  // Free-text search across company name, contact person, and contact
  // email — the range/status filters above narrow by date/workflow stage,
  // but there was previously no way to just find "that one brief" once the
  // list grows past a page or two, short of paging through by eye.
  const [searchQuery, setSearchQuery] = useState('');
  // Soft archive ("opruimen"): archived briefs are hidden from the working
  // view, never deleted. Staff can look at them and restore them.
  const [showArchived, setShowArchived] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [exportDone, setExportDone] = useState(false);
  // Third view next to the dashboard and the archive: briefs marked as test.
  const [showTests, setShowTests] = useState(false);
  // Fourth view: briefs the client started but never sent. They stay out of the dashboard until the client sends them.
  const [showDrafts, setShowDrafts] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [remindBusy, setRemindBusy] = useState(false);
  const [doneFilter, setDoneFilter] = useState('all'); // 'all' = alles, 'open' = te factureren
  const [doneShown, setDoneShown] = useState(DONE_PAGE);
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const [copied, setCopied] = useState(''); // 'briefId:voice' / 'briefId:music'
  const [invoiceError, setInvoiceError] = useState('');
  // Rows ticked in this session stay in "Te factureren" until the filter changes, so a wrong tick can be undone.
  const [justInvoiced, setJustInvoiced] = useState(() => new Set());
  const [remindMsg, setRemindMsg] = useState(null); // { ok, text }
  const [archiveError, setArchiveError] = useState('');
  // Row selection for batch archive / restore / delete, and the pending delete confirmation.
  const [checkedIds, setCheckedIds] = useState(() => new Set());
  const [deleteAsk, setDeleteAsk] = useState(null); // ids waiting for confirmation

  // Which optional columns are on, plus whether the "Kolommen" picker
  // dropdown is open. Starts at DEFAULT_COLUMN_KEYS (matches the table's
  // pre-configurator look) on every render, including the server-rendered
  // one, then swaps to whatever's saved in localStorage right after mount
  // — reading localStorage during render would mismatch server/client
  // output, so it has to happen in an effect instead.
  const [visibleColumns, setVisibleColumns] = useState(DEFAULT_COLUMN_KEYS);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(COLUMN_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setVisibleColumns(parsed);
      }
    } catch (e) {}
  }, []);
  function toggleColumn(key) {
    setVisibleColumns((cur) => {
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      try {
        window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(next));
      } catch (e) {}
      return next;
    });
  }

  function toggleStatTile(key) {
    setActiveTile((cur) => (cur === key ? null : key));
    setPage(1);
  }

  // Which optional stat tiles are on, plus whether its picker dropdown is
  // open — same persistence pattern as visibleColumns/columnsMenuOpen above
  // (start at the default on every render including SSR, then swap to
  // whatever's saved in localStorage right after mount).
  const [visibleStatTiles, setVisibleStatTiles] = useState(DEFAULT_STAT_TILE_KEYS);
  const [statTilesMenuOpen, setStatTilesMenuOpen] = useState(false);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STAT_TILE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setVisibleStatTiles(parsed);
      }
    } catch (e) {}
  }, []);
  function toggleStatTileVisible(key) {
    setVisibleStatTiles((cur) => {
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      try {
        window.localStorage.setItem(STAT_TILE_STORAGE_KEY, JSON.stringify(next));
      } catch (e) {}
      return next;
    });
  }

  // Keep local editable copy in sync if the server-fetched prop ever changes
  // (e.g. a fresh navigation to the dashboard).
  useEffect(() => {
    setRows(briefs);
  }, [briefs]);

  // Fetched once, not per-brief — the remembered delivery-recipient address
  // book is shared across every brief's "Uitlevering" tab (see the
  // deliveryRecipients comment above). Best-effort: an empty/stale list just
  // means no suggestions yet, never blocks the tab from working.
  useEffect(() => {
    fetch('/api/dashboard/delivery-recipients')
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => setDeliveryRecipients(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  const [noteDraft, setNoteDraft] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState(false);
  // Click-to-edit state for an existing internal note — editingNoteId is
  // the note currently open for editing (only one at a time), editNoteDraft
  // its in-progress text. Separate from noteDraft/noteBusy/noteError above,
  // which are for the "add a new note" input.
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [editNoteDraft, setEditNoteDraft] = useState('');
  const [editNoteBusy, setEditNoteBusy] = useState(false);
  const [editNoteError, setEditNoteError] = useState(false);
  const [metaBusy, setMetaBusy] = useState(false);
  // Final delivery ("Uitlevering" tab) — deliveryLinkDraft/deliveryEmailDraft
  // are the two input fields, deliveryRecipients the remembered address book
  // (fetched once, not per-brief — it's shared across every brief's
  // delivery, see GET /api/dashboard/delivery-recipients).
  const [deliveryLinkDraft, setDeliveryLinkDraft] = useState('');
  const [deliveryEmailDraft, setDeliveryEmailDraft] = useState('');
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [deliveryError, setDeliveryError] = useState(false);
  const [deliveryRecipients, setDeliveryRecipients] = useState([]);
  const [reviewLinkDraft, setReviewLinkDraft] = useState('');
  // Free-text note that rides along with a shared/re-shared Frame.io round —
  // e.g. "we hebben de intro ingekort zoals gevraagd". lib/db.js already
  // stored a `note` per round (used internally for the round's own label),
  // but there was no actual input for a producer to type one — this is that
  // input. Cleared after each successful share since it's specific to that
  // one round, not something that should linger for the next one.
  const [reviewNoteDraft, setReviewNoteDraft] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState(false);
  // Which section of the brief detail modal is showing — see MODAL_TABS
  // below. Everything used to render stacked in one long scroll (Contact,
  // Levering, Team, Productie & review, Script, Stem, Muziek all on top of
  // each other); splitting it into tabs means only one section is on screen
  // at a time, so opening a brief reads as a focused view instead of a wall
  // of cards to scroll past.
  const [modalTab, setModalTab] = useState('overzicht');
  // Opening the Berichten tab from a "Bericht aan klant" button starts it on that topic.
  const [messageTopic, setMessageTopic] = useState('algemeen');
  const openMessages = (topic) => { setMessageTopic(topic || 'algemeen'); setModalTab('berichten'); if (modalBodyRef.current) modalBodyRef.current.scrollTop = 0; };
  // Preview of the client's voice and music in the Productie tab. The library
  // is fetched once, the first time that tab is opened; one clip plays at a time.
  const [mediaPool, setMediaPool] = useState(null); // { voices, tracks }
  const [playing, setPlaying] = useState({ id: '', progress: 0 });
  const audioRef = useRef(null);
  function stopAudio() {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    setPlaying({ id: '', progress: 0 });
  }
  function togglePlay(id, url) {
    if (!url) return;
    if (audioRef.current && playing.id === id) { stopAudio(); return; }
    stopAudio();
    const a = new Audio(url);
    a.addEventListener('timeupdate', () => { if (a.duration) setPlaying({ id, progress: a.currentTime / a.duration }); });
    a.addEventListener('ended', () => { audioRef.current = null; setPlaying({ id: '', progress: 0 }); });
    a.addEventListener('error', () => { audioRef.current = null; setPlaying({ id: '', progress: 0 }); });
    audioRef.current = a;
    setPlaying({ id, progress: 0 });
    a.play().catch(() => { audioRef.current = null; setPlaying({ id: '', progress: 0 }); });
  }
  useEffect(() => {
    if (!selected || (modalTab !== 'productie' && modalTab !== 'creatief') || mediaPool) return;
    let cancelled = false;
    Promise.all([fetch('/api/library/voices', { cache: 'no-store' }), fetch('/api/library/tracks', { cache: 'no-store' })])
      .then(async ([v, t]) => {
        const [voices, tracks] = await Promise.all([v.json(), t.json()]);
        if (!cancelled) setMediaPool({ voices: Array.isArray(voices) ? voices : [], tracks: Array.isArray(tracks) ? tracks : [] });
      })
      .catch(() => { if (!cancelled) setMediaPool({ voices: [], tracks: [] }); });
    return () => { cancelled = true; };
  }, [selected, modalTab, mediaPool]); // eslint-disable-line react-hooks/exhaustive-deps
  // Stop playing when you leave the tab or open another client.
  useEffect(() => { stopAudio(); }, [modalTab, selected && selected.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (audioRef.current) audioRef.current.pause(); }, []);
  const [briefMenuOpen, setBriefMenuOpen] = useState(false);
  // The modal's scrollable content area (see the fixed-height dialog
  // restructure below) — scrolled back to the top on every tab switch so a
  // producer never lands mid-scroll on a tab they just clicked into.
  const modalBodyRef = useRef(null);
  // While a brief is open the page behind it stays still (the sidebar next to
  // it must stay in view); the list position is restored on close.
  const briefOpen = !!selected;
  useEffect(() => {
    if (!briefOpen) return undefined;
    const y = window.scrollY;
    window.scrollTo(0, 0);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Dialog semantics: move focus into the window, hand it back to the
    // row/button that opened it on close.
    const opener = document.activeElement;
    const dlg = document.querySelector('.tfa-brief-ws');
    if (dlg) dlg.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prev;
      window.scrollTo(0, y);
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
    };
  }, [briefOpen]);
  useEffect(() => {
    const onPop = () => setSelected(null);
    const onKey = (e) => { if (e.key === 'Escape') closeBrief(); };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('keydown', onKey); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The sidebar's Dashboard link points at the page we are already on, so it
  // would do nothing while a brief (or the archive/tests view) is open. Make
  // it always bring you to the plain dashboard.
  const dashHomeRef = useRef(null);
  dashHomeRef.current = () => {
    if (selected) closeBrief();
    setShowArchived(false); setShowTests(false); setCleanupOpen(false); setPage(1); setCheckedIds(new Set());
  };
  useEffect(() => {
    const onClick = (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target && e.target.closest ? e.target.closest('a.tfa-dash-navlink') : null;
      if (!a || a.getAttribute('href') !== '/dashboard') return;
      e.preventDefault();
      dashHomeRef.current();
      window.scrollTo(0, 0);
    };
    // Capture phase: runs before the Link's own handler, which then sees the
    // click was already handled and does not navigate.
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // Clear any unsent note/review-link draft, and jump back to the first tab,
  // whenever a different brief's modal opens (or the modal closes) —
  // otherwise a half-typed value for one brief could get silently posted to
  // the next one the producer opens, and the modal would reopen wherever the
  // last brief happened to leave it.
  useEffect(() => {
    setNoteDraft('');
    // Prefill with the brief's existing master Frame.io link (if any) — see
    // the reviewRounds comment in lib/db.js: it's the SAME link every round,
    // only the dated folder inside it changes, so the producer normally
    // shouldn't have to retype it, just add a note for the new folder and
    // share again. Still editable in case the link itself ever needs fixing.
    setReviewLinkDraft((selected && selected.frameioLink) || '');
    // Same prefill idea as the Frame.io link above — if a delivery already
    // went out, show what was actually sent rather than a blank field, but
    // both stay editable in case a resend to a different/updated address
    // is needed.
    setDeliveryLinkDraft((selected && selected.deliveryLink) || '');
    // Prefill order: an address already sent to (above) beats everything;
    // failing that, this brief's own agency contact (see the /dashboard/
    // agencies screen) is a much better default than an empty field or
    // whatever was typed for a previous, unrelated brief.
    setDeliveryEmailDraft((selected && selected.deliveryRecipientEmail) || (selected && agencyContactEmailOf(selected)) || '');
    setDeliveryError(false);
    // Default straight to Productie & review once a brief is actually IN
    // that stage — a producer opening a brief mid-production almost always
    // wants the Frame.io link/feedback, not the client's own answers, and
    // making them click "Productie & review" every single time before
    // reaching it was exactly the extra-clicks complaint. Anything earlier
    // in the process (still filling in the brief, nothing shared yet)
    // still opens on Overzicht as before.
    // A brief whose scripts are waiting for TFA opens straight on Script.
    const scriptsWaiting = !!(selected && selected.submittedAt && !selected.scriptsReleasedAt && !selected.finalizedAt);
    const nxStep = selected && !readOnly ? nextStepOf(selected) : null;
    setModalTab(!readOnly && (scriptsWaiting || (nxStep && nxStep.who === 'us' && nxStep.tab === 'script')) ? 'script' : !readOnly && selected && selected.productionStatus ? 'productie' : 'overzicht');
  }, [selected && selected.id]);

  async function handleAddReviewRound(id) {
    const frameioLink = reviewLinkDraft.trim();
    if (!frameioLink) return;
    const note = reviewNoteDraft.trim();
    setReviewBusy(true);
    setReviewError(false);
    try {
      const res = await fetch(`/api/dashboard/briefs/${id}/review-round`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frameioLink, note }),
      });
      if (!res.ok) throw new Error('add review round failed');
      const brief = await res.json();
      setRows((cur) => cur.map((b) => (b.id === id ? brief : b)));
      setSelected((cur) => (cur && cur.id === id ? brief : cur));
      setReviewNoteDraft('');
    } catch (err) {
      console.error(err);
      // Was silent before — the input just went back to normal and the
      // producer had no way to tell whether the Frame.io link actually got
      // shared with the client or not. Now it says so.
      setReviewError(true);
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleSendDelivery(id) {
    const link = deliveryLinkDraft.trim();
    const recipientEmail = deliveryEmailDraft.trim();
    if (!link || !recipientEmail) return;
    setDeliveryBusy(true);
    setDeliveryError(false);
    try {
      const res = await fetch(`/api/dashboard/briefs/${id}/delivery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ link, recipientEmail }),
      });
      if (!res.ok) throw new Error('send delivery failed');
      const brief = await res.json();
      setRows((cur) => cur.map((b) => (b.id === id ? brief : b)));
      setSelected((cur) => (cur && cur.id === id ? brief : cur));
      // Newly-used address, remembered server-side by saveDelivery — refetch
      // so it shows up as a suggestion right away instead of only after the
      // next dashboard load.
      fetch('/api/dashboard/delivery-recipients')
        .then((r) => (r.ok ? r.json() : []))
        .then((list) => setDeliveryRecipients(Array.isArray(list) ? list : []))
        .catch(() => {});
    } catch (err) {
      console.error(err);
      setDeliveryError(true);
    } finally {
      setDeliveryBusy(false);
    }
  }

  // Archive or restore briefs: optimistic, rolled back if the save fails.
  async function setArchived(ids, archived) {
    if (!ids.length) return;
    const prev = rows;
    const stamp = archived ? new Date().toISOString() : null;
    const idSet = new Set(ids);
    setRows((cur) => cur.map((b) => (idSet.has(b.id) ? { ...b, archivedAt: stamp } : b)));
    setArchiveBusy(true);
    setArchiveError('');
    try {
      const res = await fetch('/api/dashboard/briefs/archive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, archived }),
      });
      if (!res.ok) throw new Error('archive failed');
      setSelected((cur) => (cur && idSet.has(cur.id) ? null : cur));
      setCheckedIds(new Set());
      setCleanupOpen(false);
      setExportDone(false);
    } catch (err) {
      setRows(prev);
      setArchiveError('Archiveren is niet gelukt. Er is niets aangepast.');
    } finally {
      setArchiveBusy(false);
    }
  }

  // Mark briefs as test (or back to normal): optimistic, rolled back on failure.
  async function setTest(ids, isTest) {
    if (!ids.length) return;
    const prev = rows;
    const idSet = new Set(ids);
    setRows((cur) => cur.map((b) => (idSet.has(b.id) ? { ...b, isTest } : b)));
    setArchiveBusy(true);
    setArchiveError('');
    try {
      const res = await fetch('/api/dashboard/briefs/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, test: isTest }),
      });
      if (!res.ok) throw new Error('test flag failed');
      setSelected((cur) => (cur && idSet.has(cur.id) ? null : cur));
      setCheckedIds(new Set());
    } catch (err) {
      setRows(prev);
      setArchiveError('Aanpassen is niet gelukt. Er is niets gewijzigd.');
    } finally {
      setArchiveBusy(false);
    }
  }

  // Permanent delete of archived or test briefs: only after the confirmation
  // dialog (the server only removes archived/test briefs).
  async function deleteArchived(ids) {
    if (!ids.length) return;
    setArchiveBusy(true);
    setArchiveError('');
    try {
      const res = await fetch('/api/dashboard/briefs/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, confirm: true }),
      });
      if (!res.ok) throw new Error('delete failed');
      const idSet = new Set(ids);
      setRows((cur) => cur.filter((b) => !idSet.has(b.id)));
      setSelected((cur) => (cur && idSet.has(cur.id) ? null : cur));
      setCheckedIds(new Set());
      setDeleteAsk(null);
    } catch (err) {
      setArchiveError('Verwijderen is niet gelukt. Er is niets verwijderd.');
    } finally {
      setArchiveBusy(false);
    }
  }
  function toggleChecked(id) {
    setCheckedIds((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  async function handleMetaChange(id, patch) {
    const prev = rows;
    setRows((cur) => cur.map((b) => (b.id === id ? { ...b, ...patch } : b)));
    setSelected((cur) => (cur && cur.id === id ? { ...cur, ...patch } : cur));
    setMetaBusy(true);
    try {
      const res = await fetch(`/api/dashboard/briefs/${id}/meta`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error('meta update failed');
    } catch (err) {
      console.error(err);
      setRows(prev);
      setSelected((cur) => (cur && cur.id === id ? prev.find((b) => b.id === id) || cur : cur));
    } finally {
      setMetaBusy(false);
    }
  }

  // Opens a brief's detail overlay and, the first time it's opened since
  // being submitted, marks it seen — clearing the "new" highlight in the
  // list. Optimistic (computes the timestamp client-side) same as the
  // other handlers above, so the bold/dot disappears the instant you
  // click, not after a round trip — but unlike a stray earlier version of
  // this function, it now checks the response the same way
  // handleMetaChange does above: if the write genuinely fails, the "seen"
  // state is rolled back instead of quietly pretending it worked. Without
  // this, a failed write looked identical to a successful one until the
  // page was refreshed and re-read the (unwritten) database state — which
  // reads exactly like "the badge goes away, then comes back on refresh."
  function closeBrief() {
    if (typeof window !== 'undefined' && window.history.state && window.history.state.tfaBrief) window.history.back();
    else setSelected(null);
  }

  function handleOpenBrief(b) {
    setSelected(b);
    // One history entry for the whole workspace, so the browser's back
    // button returns to the dashboard instead of leaving the page.
    if (typeof window !== 'undefined' && !(window.history.state && window.history.state.tfaBrief)) {
      window.history.pushState({ tfaBrief: true }, '');
    }
    if (modalBodyRef.current) modalBodyRef.current.scrollTop = 0;
    // Agency logins are read-only: they never mark briefs as seen.
    if (readOnly) setModalTab('overzicht');
    if (readOnly || !isUnseenBrief(b)) return;
    const now = new Date().toISOString();
    setRows((cur) => cur.map((row) => (row.id === b.id ? { ...row, seenAt: now } : row)));
    setSelected((cur) => (cur && cur.id === b.id ? { ...cur, seenAt: now } : cur));
    fetch(`/api/dashboard/briefs/${b.id}/meta`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seen: true }),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`mark-seen failed with status ${res.status}`);
      })
      .catch((err) => {
        console.error('[dashboard] mark-seen failed:', err);
        // Roll back — the row goes back to looking unseen, matching what
        // actually happened server-side, instead of lying to the producer
        // until their next refresh does it for us.
        setRows((cur) => cur.map((row) => (row.id === b.id ? { ...row, seenAt: b.seenAt || null } : row)));
        setSelected((cur) => (cur && cur.id === b.id ? { ...cur, seenAt: b.seenAt || null } : cur));
      });
  }

  async function handleAddNote(id) {
    const text = noteDraft.trim();
    if (!text) return;
    setNoteBusy(true);
    setNoteError(false);
    try {
      const res = await fetch(`/api/dashboard/briefs/${id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error('add note failed');
      const brief = await res.json();
      setRows((cur) => cur.map((b) => (b.id === id ? brief : b)));
      setSelected((cur) => (cur && cur.id === id ? brief : cur));
      setNoteDraft('');
    } catch (err) {
      console.error(err);
      // Was silent before — deliberately keep noteDraft as-is (not cleared)
      // so the note text isn't lost, and surface the failure in the UI
      // instead of the input just quietly going back to normal.
      setNoteError(true);
    } finally {
      setNoteBusy(false);
    }
  }

  function startEditNote(note) {
    setEditingNoteId(note.id);
    setEditNoteDraft(note.text);
    setEditNoteError(false);
  }

  function cancelEditNote() {
    setEditingNoteId(null);
    setEditNoteDraft('');
    setEditNoteError(false);
  }

  async function handleEditNote(id, noteId) {
    const text = editNoteDraft.trim();
    if (!text) return;
    setEditNoteBusy(true);
    setEditNoteError(false);
    try {
      const res = await fetch(`/api/dashboard/briefs/${id}/notes`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ noteId, text }),
      });
      if (!res.ok) throw new Error('edit note failed');
      const brief = await res.json();
      setRows((cur) => cur.map((b) => (b.id === id ? brief : b)));
      setSelected((cur) => (cur && cur.id === id ? brief : cur));
      setEditingNoteId(null);
      setEditNoteDraft('');
    } catch (err) {
      console.error(err);
      // Same "keep the draft, surface the error" approach as handleAddNote
      // — don't silently drop what the producer just typed.
      setEditNoteError(true);
    } finally {
      setEditNoteBusy(false);
    }
  }

  // Afgerond: every delivered brief (also archived ones and ones from before
  // this table existed), newest delivery first. The period filter and the
  // archive switch above do not apply: Danny needs the full list until
  // everything is invoiced. Test briefs never count.
  const doneRows = useMemo(
    () => rows.filter((b) => b.deliveredAt && !b.isTest).sort((a, b) => (a.deliveredAt < b.deliveredAt ? 1 : a.deliveredAt > b.deliveredAt ? -1 : 0)),
    [rows]
  );
  // Briefs waiting for a script check: a new brief, a script the client changed,
  // or "none of the proposals fit". Oldest first. A view of the same briefs
  // as the main table, not a separate list.
  const reviewQueue = useMemo(() => {
    const REASON = { review_scripts: 'Nieuwe brief', check_script: 'Klant paste het script aan', new_script: 'Geen voorstel past', counter_vs_approved: 'Review goedgekeurd, tegenvoorstel open', reply_client: 'Bericht van klant', variations_make: 'Klant koos een hoofdspot: variaties maken', variations_review: 'Variaties nakijken en vrijgeven' };
    return rows
      .filter((b) => !b.archivedAt && !b.isTest)
      .map((b) => ({ b, step: nextStepOf(b) }))
      .filter(({ step }) => step.who === 'us' && REASON[step.key])
      .map(({ b, step }) => ({
        b,
        reason: REASON[step.key],
        since: (step.key === 'review_scripts' ? b.submittedAt : step.key === 'check_script' ? (b.finalizedAt || b.updatedAt) : step.key === 'counter_vs_approved' ? (b.reviewApprovedAt || b.updatedAt) : step.key === 'reply_client' ? (staffUnreadMessages(b)[0] || {}).at : b.updatedAt) || b.updatedAt || b.createdAt || '',
      }))
      .sort((x, y) => (x.since < y.since ? -1 : x.since > y.since ? 1 : 0));
  }, [rows]);
  // The count on the tab title and, for the installed app, on its icon. It is
  // the same for everybody and only drops when the check is done, not when
  // somebody merely opens the brief.
  // The tab title and the installed app's badge count what needs THIS
  // person's attention: briefs they have not opened yet, plus scripts waiting
  // to be checked. (Unseen is personal, see lib/seenState.js.)
  const attentionCount = useMemo(() => (readOnly ? 0 : attentionCountOf(rows)), [rows, readOnly]);
  useEffect(() => {
    if (readOnly || typeof document === 'undefined') return undefined;
    const n = attentionCount;
    // Next rewrites the title after every refresh, so re-apply the count
    // whenever the title changes underneath us.
    const apply = () => {
      const base = document.title.replace(/^\(\d+\)\s*/, '');
      const want = n > 0 ? '(' + n + ') ' + base : base;
      if (document.title !== want) document.title = want;
    };
    apply();
    // Watch the whole head: Next may swap the <title> element itself.
    const mo = new MutationObserver(apply);
    mo.observe(document.head, { childList: true, characterData: true, subtree: true });
    try {
      if (n > 0 && navigator.setAppBadge) navigator.setAppBadge(n).catch(() => {});
      else if (n === 0 && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
    } catch (e) { /* not supported */ }
    return () => { if (mo) mo.disconnect(); document.title = document.title.replace(/^\(\d+\)\s*/, ''); };
  }, [attentionCount, readOnly]);

  // Automatic refresh: ask the server for fresh data every minute and when
  // the window comes back into focus. The new list replaces the old one only
  // when nobody is mid-edit, otherwise it waits for the next tick.
  const pendingBriefsRef = useRef(null);
  const lastRefreshRef = useRef(Date.now());
  const metaBusyRef = useRef(false);
  metaBusyRef.current = metaBusy;
  useEffect(() => {
    if (readOnly) return undefined;
    pendingBriefsRef.current = briefs;
    applyPending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [briefs]);
  function applyPending() {
    const next = pendingBriefsRef.current;
    if (!next || typeof document === 'undefined') return;
    const el = document.activeElement;
    // The message box keeps its own draft, so the thread above it may refresh while someone types a reply.
    const typing = el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.isContentEditable) && !el.closest('[data-live-refresh]');
    if (typing || metaBusyRef.current) return;
    pendingBriefsRef.current = null;
    setRows(next);
  }
  // The brief window shows its own copy of the brief. When the refreshed list
  // holds a newer version of that brief (a client message or reply, a colleague's
  // change), show that one, so nothing in the open window goes stale.
  useEffect(() => {
    setSelected((cur) => {
      if (!cur) return cur;
      const fresh = rows.find((b) => b.id === cur.id);
      if (!fresh || !fresh.updatedAt || !cur.updatedAt) return cur;
      return new Date(fresh.updatedAt).getTime() > new Date(cur.updatedAt).getTime() ? { ...cur, ...fresh } : cur;
    });
  }, [rows]);
  useEffect(() => {
    if (readOnly || typeof document === 'undefined') return undefined;
    const tick = (force) => {
      applyPending();
      if (document.visibilityState !== 'visible') return;
      if (!force && Date.now() - lastRefreshRef.current < 20000) return;
      lastRefreshRef.current = Date.now();
      router.refresh();
    };
    const iv = setInterval(() => tick(false), 60000);
    const onVis = () => { if (document.visibilityState === 'visible') tick(false); };
    window.addEventListener('focus', onVis);
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(iv); window.removeEventListener('focus', onVis); document.removeEventListener('visibilitychange', onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);

  // Deep link from a push notification: /dashboard?brief=<id> opens that brief.
  const deepLinkDoneRef = useRef(false);
  useEffect(() => {
    if (deepLinkDoneRef.current || typeof window === 'undefined') return;
    const id = new URLSearchParams(window.location.search).get('brief');
    if (!id) { deepLinkDoneRef.current = true; return; }
    const found = rows.find((b) => b.id === id);
    if (!found) return;
    deepLinkDoneRef.current = true;
    try { window.history.replaceState(window.history.state, '', '/dashboard'); } catch (e) { /* ignore */ }
    handleOpenBrief(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  const toInvoice = doneRows.filter((b) => !b.invoicedAt);
  const doneVisible = doneFilter === 'open' ? doneRows.filter((b) => !b.invoicedAt || justInvoiced.has(b.id)) : doneRows;

  async function handleInvoiced(ids, invoiced) {
    if (!ids.length || invoiceBusy) return;
    setInvoiceBusy(true); setInvoiceError('');
    const prev = rows;
    const stamp = invoiced ? new Date().toISOString() : null;
    setJustInvoiced((cur) => { const n = new Set(cur); ids.forEach((id) => (invoiced ? n.add(id) : n.delete(id))); return n; });
    // Optimistic: the tick shows at once and is rolled back if the save fails.
    setRows((cur) => cur.map((b) => (ids.includes(b.id) ? { ...b, invoicedAt: stamp, invoicedBy: '' } : b)));
    try {
      const res = await fetch('/api/dashboard/briefs/invoiced', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, invoiced }),
      });
      if (!res.ok) throw new Error('invoiced failed');
      const data = await res.json();
      setRows((cur) => cur.map((b) => (data.ids.includes(b.id) ? { ...b, invoicedAt: data.invoicedAt, invoicedBy: data.invoicedBy } : b)));
    } catch (err) {
      console.error(err);
      setRows(prev);
      setInvoiceError('Opslaan is niet gelukt. Er is niets aangepast.');
    }
    setInvoiceBusy(false);
  }
  async function copyText(text, key) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
      else throw new Error('no clipboard');
    } catch (e) {
      // Older browsers / blocked clipboard: fall back to a temporary textarea.
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e2) { /* nothing more to try */ }
      document.body.removeChild(ta);
    }
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? '' : c)), 1800);
  }
  function handleInvoiceAll() {
    const ids = doneVisible.filter((b) => !b.invoicedAt).map((b) => b.id);
    if (!ids.length) return;
    if (typeof window !== 'undefined' && !window.confirm(ids.length + ' ' + (ids.length === 1 ? 'brief' : 'briefs') + ' als gefactureerd markeren?')) return;
    handleInvoiced(ids, true);
  }

  // "Herinner klant": one reminder e-mail to the main contact, started by hand
  // (never automatic). Asks first, so nothing leaves by accident.
  async function handleRemind(b) {
    const st = reminderState(b);
    if (!st.target || !st.canSend || remindBusy) return;
    const ok = typeof window === 'undefined' || window.confirm(
      'Herinnering sturen aan ' + b.contactEmail + '?\n\nDe klant wordt gevraagd om ' + st.target.ask + '.' +
      (st.lastAt ? '\nDe vorige herinnering was ' + agoLabel(st.lastAt) + '.' : '')
    );
    if (!ok) return;
    setRemindBusy(true); setRemindMsg(null);
    try {
      const res = await fetch(`/api/dashboard/briefs/${b.id}/remind`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRemindMsg({ ok: false, text: data.message || 'Versturen is niet gelukt.' });
      } else {
        setRows((cur) => cur.map((x) => (x.id === b.id ? data : x)));
        setSelected((cur) => (cur && cur.id === b.id ? data : cur));
        setRemindMsg({ ok: true, text: 'Herinnering verstuurd aan ' + b.contactEmail + '.' });
      }
    } catch (err) {
      setRemindMsg({ ok: false, text: 'Geen verbinding. Probeer het opnieuw.' });
    }
    setRemindBusy(false);
    setTimeout(() => setRemindMsg(null), 6000);
  }

  async function handleStatusChange(id, status) {
    const prev = rows;
    // Optimistic update — including inside the open detail overlay, if any.
    setRows((cur) => cur.map((b) => (b.id === id ? { ...b, status } : b)));
    setSelected((cur) => (cur && cur.id === id ? { ...cur, status } : cur));
    try {
      const res = await fetch(`/api/dashboard/briefs/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('status update failed');
    } catch (err) {
      console.error(err);
      // Roll back on failure.
      setRows(prev);
      setSelected((cur) => (cur && cur.id === id ? { ...cur, status: prev.find((b) => b.id === id)?.status } : cur));
    }
  }

  // Every column the dashboard table can show. 'companyName' and 'status'
  // are `core: true` — always shown, not in the "Kolommen" picker — since
  // a row without an identifiable company or an actionable status isn't
  // useful. Everything else is optional and off by default except the four
  // in DEFAULT_COLUMN_KEYS above, which is exactly what the table already
  // showed before it became configurable. `sortValue` is only spelled out
  // here for documentation; the actual lookup happens through SORT_GETTERS
  // above (module-scope, needed there before this array exists).
  const COLUMN_DEFS = [
    {
      key: 'companyName', core: true, label: 'Bedrijf',
      cell: (b, ctx) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, maxWidth: '100%' }}>
          {ctx.unseen && (
            <span role="img" aria-label="Nieuw, nog niet bekeken" title="Nieuw: nog niet bekeken" style={{ width: 7, height: 7, borderRadius: '50%', background: '#D4AE2E', flex: 'none' }} />
          )}
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={b.companyName || undefined}>{b.companyName || 'Nog geen bedrijfsnaam'}</span>
          {ctx.draftView && b.companyName && (
            <span style={{ flex: 'none', fontSize: 11, fontWeight: 600, color: '#383209', background: '#FBF0C8', borderRadius: 999, padding: '1px 8px' }}>Naam ingevuld</span>
          )}
          </span>
        </div>
      ),
      cellStyle: (b, ctx) => ({ fontWeight: ctx.unseen ? 600 : 500, color: b.companyName ? '#1D1D1D' : '#6B675D', maxWidth: 280 }),
    },
    {
      key: 'nextStep', core: true, label: 'Volgende stap',
      cell: (b, ctx) => {
        const n = nextStepOf(b);
        const r = ctx.reminder;
        const showR = r && r.target && (r.waitingDays >= REMINDER_SHOW_AFTER_DAYS || r.lastAt);
        return (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
            <span title={n.label}>{n.label}</span>
            {showR && r.waitingDays >= REMINDER_SHOW_AFTER_DAYS && <span style={{ color: '#767167', fontSize: 12 }}>{r.waitingDays} d</span>}
            {showR && r.lastAt && <span style={{ color: '#767167', fontSize: 12 }}>· {r.count > 1 ? r.count + '× herinnerd, laatst ' : 'herinnerd '}{agoLabel(r.lastAt)}</span>}
            {showR && r.canSend && r.waitingDays >= REMINDER_SHOW_AFTER_DAYS && (
              <button
                type="button"
                className="tfa-row-remind"
                onClick={(e) => { e.stopPropagation(); handleRemind(b); }}
                onKeyDown={(e) => e.stopPropagation()}
                disabled={remindBusy}
                style={{ border: '1px solid #C9C5B9', background: '#FFFFFF', borderRadius: 6, padding: '1px 8px', fontSize: 11.5, fontWeight: 500, cursor: 'pointer', color: '#1D1D1D' }}
              >
                {r.lastAt ? 'Herinner opnieuw' : 'Herinner'}
              </button>
            )}
          </span>
        );
      },
      cellStyle: (b) => { const n = nextStepOf(b); return { color: n.who === 'us' ? '#1D1D1D' : '#5C5850', fontWeight: n.who === 'us' ? 500 : 400, whiteSpace: 'nowrap' }; },
    },
    {
      key: 'scriptStage', label: 'Script',
      cell: (b) => { const i = scriptIndicator(b); return <Indicator tone={i.tone} icon={i.icon} label={i.label} title={i.title} />; },
    },
    {
      key: 'productionStage', label: 'Productie',
      cell: (b) => { const i = productionIndicator(b); return <Indicator tone={i.tone} icon={i.icon} label={i.label} title={i.title} />; },
    },
    { key: 'hoofdspotLength', label: 'Spot', cell: (b) => <span title={(b.hoofdspotLength || '20') + '″' + variationsSummaryLabel(b)}>{b.hoofdspotLength || '20'}″{variationsCountOf(b) ? ' +' + variationsCountOf(b) : ''}</span>, cellStyle: () => ({ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }) },
    { key: 'assignedTo', label: 'Toegewezen', cell: (b) => b.assignedTo || <span title="Niet toegewezen" aria-label="Niet toegewezen" role="img">—</span>, cellStyle: (b) => ({ color: b.assignedTo ? '#1D1D1D' : '#767167', whiteSpace: 'nowrap' }) },
    {
      key: 'airDate', label: 'Op de radio',
      cell: (b, ctx) => airDateCell(b, ctx.due),
      cellStyle: (b, ctx) => ({ color: ctx.due.overdue ? '#C2513F' : (b.airDate || b.dateUnknown ? '#1D1D1D' : '#767167'), fontWeight: ctx.due.overdue ? 500 : 400, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }),
    },
    { key: 'updatedAt', label: 'Laatst gewijzigd', cell: (b) => <span title={formatShortDateTime(b.updatedAt)}>{relativeTime(b.updatedAt)}</span>, cellStyle: () => ({ color: '#5C5850', whiteSpace: 'nowrap' }) },
    {
      key: 'status', core: true, label: 'Status', sortable: false,
      cell: (b) => <StatusSelect disabled={readOnly} brief={b} onChange={handleStatusChange} compact />,
    },
    { key: 'contactPerson', label: 'Contactpersoon', cell: (b) => b.contactPerson || '—', cellStyle: (b) => ({ color: b.contactPerson ? '#1D1D1D' : '#6B675D' }) },
    { key: 'contactEmail', label: 'E-mail', cell: (b) => b.contactEmail || '—', cellStyle: (b) => ({ color: b.contactEmail ? '#1D1D1D' : '#6B675D' }) },
    {
      // Which referring agency this brief came in through — see the
      // agencyCode/agencyName comment in lib/db.js and the new
      // /dashboard/agencies screen. agencyNameOf falls back to "Advision
      // Media" for anything with no agency code attached, same fallback
      // used everywhere else this shows (client emails, status page).
      key: 'agencyName', label: 'Agentschap',
      cell: (b) => agencyNameOf(b),
      cellStyle: (b) => ({ color: b.agencyName ? '#1D1D1D' : '#6B675D' }),
    },
    { key: 'createdAt', label: 'Aangemaakt', cell: (b) => (b.createdAt ? new Date(b.createdAt).toLocaleDateString('nl-NL') : '—') },
    { key: 'submittedAt', label: 'Verzonden', cell: (b) => (b.submittedAt ? new Date(b.submittedAt).toLocaleDateString('nl-NL') : 'Nog niet'), cellStyle: (b) => ({ color: b.submittedAt ? '#1D1D1D' : '#6B675D' }) },
    { key: 'audience', label: 'Doelgroep', cell: (b) => audienceLabel(b) || '—' },
    { key: 'impressions', label: 'Impressies', cell: (b) => impressionsShort(b) || '—' },
    { key: 'scriptSource', label: 'Script bron', cell: (b) => (SCRIPT_SOURCE_META[b.scriptSource || ''] || {}).label || b.scriptSource || '—' },
    {
      key: 'scriptApproved', label: 'Script goedgekeurd',
      cell: (b) => (b.scriptApproved ? 'Ja' : 'Nee'),
      cellStyle: (b) => ({ color: b.scriptApproved ? '#1D7A46' : '#6B675D', fontWeight: b.scriptApproved ? 600 : 400 }),
    },
    {
      // The specific thing that prompted this whole column picker — how
      // many variations a brief asked for wasn't visible anywhere in the
      // table at a glance before.
      key: 'variationsCount', label: 'Variaties',
      cell: (b) => variationsCountOf(b) || '—',
    },
    {
      // Same story — how many rounds of client feedback a production has
      // gone through, useful to scan for briefs eating more revision time
      // than usual (see INCLUDED_REVISIONS/reviewOverIncludedCap).
      key: 'reviewRoundsCount', label: 'Rondes feedback',
      cell: (b) => {
        const n = parseReviewRoundsOf(b).length;
        return n || '—';
      },
    },
    {
      key: 'overIncludedCap', label: 'Revisies > inbegrepen',
      cell: (b) => (reviewOverIncludedCap(b) ? `Ja (${INCLUDED_REVISIONS}+)` : 'Nee'),
      cellStyle: (b) => (reviewOverIncludedCap(b) ? { color: '#C2513F', fontWeight: 700 } : { color: '#6B675D' }),
    },
    { key: 'selectedVoiceLabel', label: 'Stem', cell: (b) => { const n = extraVoiceCount(b); return b.selectedVoiceLabel ? b.selectedVoiceLabel + (n ? ' +' + n : '') : '—'; }, cellStyle: (b) => ({ color: b.selectedVoiceLabel ? '#1D1D1D' : '#6B675D' }) },
    { key: 'tracksCount', label: 'Aantal tracks', cell: (b) => parseSelectedTracks(b).length || '—' },
    {
      key: 'toneOfVoice', label: 'Tone of voice',
      cell: (b) => {
        try {
          const parsed = b.toneOfVoice ? JSON.parse(b.toneOfVoice) : [];
          if (!Array.isArray(parsed) || !parsed.length) return '—';
          return parsed.map((t) => TONE_LABELS[t] || t).join(', ');
        } catch (e) {
          return '—';
        }
      },
    },
    { key: 'internalNotesCount', label: 'Interne notities', cell: (b) => parseInternalNotes(b).length || '—' },
    {
      key: 'productionStatus', label: 'Productiestatus',
      cell: (b) => PRODUCTION_STATUS_LABELS[b.productionStatus || ''] || b.productionStatus || '—',
    },
    {
      key: 'isUnseen', label: 'Nieuw',
      cell: (b) => (isUnseenBrief(b) ? 'Ja' : 'Nee'),
      cellStyle: (b) => (isUnseenBrief(b) ? { color: '#6E5410', fontWeight: 700 } : { color: '#6B675D' }),
    },
    {
      // How long a brief has been sitting open — handy sorted descending to
      // surface whatever's been waiting longest without anyone touching it.
      key: 'daysOpen', label: 'Dagen open',
      cell: (b) => {
        const days = SORT_GETTERS.daysOpen(b);
        return days >= 0 ? days : '—';
      },
    },
  ];
  const activeColumns = COLUMN_DEFS.filter((c) => c.core || visibleColumns.includes(c.key));

  // Test briefs live in their own view and never count in the dashboard, the archive or the tiles.
  // Delivered briefs (staff only) are listed in the Afgerond table, not here.
  // Test briefs and agency logins keep seeing them in the main list.
  const inMainTable = (b) => readOnly || b.isTest || !b.deliveredAt;
  const archivedCount = useMemo(() => rows.filter((b) => !!b.archivedAt && !b.isTest && inMainTable(b)).length, [rows, readOnly]);
  const testCount = useMemo(() => rows.filter((b) => !!b.isTest).length, [rows]);
  // Never sent by the client (staff only; agency logins keep seeing their clients' unfinished briefs).
  const isDraft = (b) => !readOnly && !b.submittedAt;
  const draftCount = useMemo(() => rows.filter((b) => !b.isTest && !b.archivedAt && isDraft(b)).length, [rows, readOnly]);
  const scopeRows = useMemo(() => rows.filter((b) => {
    if (!inMainTable(b)) return false;
    if (showTests) return !!b.isTest;
    if (b.isTest) return false;
    if (showDrafts) return !b.archivedAt && isDraft(b);
    if (showArchived) return !!b.archivedAt;
    return !b.archivedAt && !isDraft(b);
  }), [rows, showArchived, showTests, showDrafts, readOnly]);

  const filtered = useMemo(() => {
    const ms = rangeToMs(range);
    if (!ms) return scopeRows;
    const cutoff = Date.now() - ms;
    return scopeRows.filter((b) => new Date(b.createdAt).getTime() >= cutoff);
  }, [scopeRows, range]);

  const visible = useMemo(() => {
    if (!activeTile) return filtered;
    const tile = STAT_TILE_DEFS.find((t) => t.key === activeTile);
    return tile ? filtered.filter(tile.filterFn) : filtered;
  }, [filtered, activeTile]);

  const searched = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter((b) => {
      const haystack = [b.companyName, b.contactPerson, b.contactEmail].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [visible, searchQuery]);

  const sorted = useMemo(() => {
    const list = searched.slice();
    list.sort((a, b) => {
      const getter = SORT_GETTERS[sortField];
      let av = getter ? getter(a) : a[sortField] || '';
      let bv = getter ? getter(b) : b[sortField] || '';
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [searched, sortField, sortDir]);

  // Voice and music the client chose. One card each, side by side; staff can
  // copy both for the voice-over brief and mark which track was actually used.
  function renderCreatief() {
    const tracks = parseSelectedTracks(selected);
    const used = finalTrackOf(selected);
    const multi = tracks.length > 1;
    const dash = <span style={{ color: '#767167' }} aria-label="Nog niet gekozen" role="img">—</span>;
    const updateSelectedFields = (updated) => {
      setRows((cur) => cur.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
      setSelected((cur) => (cur && cur.id === updated.id ? { ...cur, ...updated } : cur));
    };
    const voiceMatch = mediaPool && selected.selectedVoiceId ? mediaPool.voices.find((v) => v.id === selected.selectedVoiceId) : null;
    const trackUrl = (t) => {
      const m = mediaPool ? mediaPool.tracks.find((x) => x.id === t.id) : null;
      return (m && m.audioUrl) || t.audioUrl || '';
    };
    const PlayBtn = ({ id, url }) => {
      const on = playing.id === id;
      return (
        <button
          type="button"
          onClick={() => togglePlay(id, url)}
          disabled={!url}
          aria-label={on ? 'Pauzeer voorbeeld' : 'Speel voorbeeld af'}
          title={url ? (on ? 'Pauzeer' : 'Beluister') : (mediaPool ? 'Geen audio beschikbaar' : 'Laden…')}
          style={{ width: 32, height: 32, borderRadius: '50%', border: '1px solid #D8D4C8', background: on ? '#1D1D1D' : '#FFFFFF', color: on ? '#FFFFFF' : '#1D1D1D', cursor: url ? 'pointer' : 'not-allowed', opacity: url ? 1 : 0.4, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
        >
          {on ? (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="2" y="1.5" width="3" height="9" rx="1" /><rect x="7" y="1.5" width="3" height="9" rx="1" /></svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M3 1.8v8.4a.5.5 0 0 0 .76.43l6.7-4.2a.5.5 0 0 0 0-.86l-6.7-4.2A.5.5 0 0 0 3 1.8z" /></svg>
          )}
        </button>
      );
    };
    const Progress = ({ id }) => (playing.id === id ? (
      <div aria-hidden="true" style={{ height: 3, borderRadius: 3, background: '#ECE9DF', marginTop: 6, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: Math.round(playing.progress * 100) + '%', background: '#D4AE2E' }} />
      </div>
    ) : null);
    return (
      <div style={refCardStyle}>
        {!readOnly && (
          <SuggestionCard
            brief={selected}
            pool={mediaPool}
            PlayBtn={PlayBtn}
            Progress={Progress}
            onUpdated={(updated) => {
              setRows((cur) => cur.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
              setSelected((cur) => (cur && cur.id === updated.id ? { ...cur, ...updated } : cur));
            }}
          />
        )}
        <div>
          <ModalSectionTitle>Stem</ModalSectionTitle>
          {selected.selectedVoiceLabel ? (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                {voiceMatch && voiceMatch.audioUrl && <PlayBtn id="voice" url={voiceMatch.audioUrl} />}
                <span style={FIELD_VALUE}>{selected.selectedVoiceLabel}</span>
                {!readOnly && <CopyButton text={selected.selectedVoiceLabel} />}
              </div>
              <div style={{ marginLeft: voiceMatch && voiceMatch.audioUrl ? 44 : 0, maxWidth: 360 }}><Progress id="voice" /></div>
              {!readOnly && <div style={{ marginTop: 8 }}><ChangeVoice brief={selected} onUpdated={updateSelectedFields} /></div>}
            </div>
          ) : (!readOnly ? <ChangeVoice brief={selected} onUpdated={updateSelectedFields} /> : dash)}
          {!readOnly && (
            <ExtraVoices
              brief={selected}
              poolVoices={mediaPool ? mediaPool.voices : null}
              poolTracks={mediaPool ? mediaPool.tracks : null}
              PlayBtn={PlayBtn}
              Progress={Progress}
              onUpdated={(updated) => {
                setRows((cur) => cur.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
                setSelected((cur) => (cur && cur.id === updated.id ? { ...cur, ...updated } : cur));
              }}
            />
          )}
        </div>
        <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid #ECE9DF' }}>
          <ModalSectionTitle>Muziek</ModalSectionTitle>
          {!tracks.length ? dash : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {multi && !readOnly && (
                <div style={{ ...META_TEXT, marginBottom: 8 }}>
                  Beluister de tracks en druk op Gebruikt bij de track die uiteindelijk is gebruikt.
                </div>
              )}
              {tracks.map((t, i) => {
                const isUsed = !multi || (used && used.id === t.id);
                const dim = multi && !!used && !isUsed;
                const url = trackUrl(t);
                return (
                  <div
                    key={t.id || i}
                    style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: i ? '1px solid #F0EEE6' : 'none' }}
                  >
                    <PlayBtn id={'t:' + (t.id || i)} url={url} />
                    <div style={{ minWidth: 0, flex: 1, opacity: dim ? 0.5 : 1, transition: 'opacity .15s' }}>
                      <div style={FIELD_VALUE}>{t.title || 'Onbekende track'}{t.artist ? ` (${t.artist})` : ''}</div>
                      <div style={META_TEXT}>{t.playlistName || 'categorie onbekend'}</div>
                      <Progress id={'t:' + (t.id || i)} />
                    </div>
                    {multi && !readOnly && (
                      <button
                        type="button"
                        aria-pressed={!!isUsed}
                        onClick={() => handleMetaChange(selected.id, { usedTrackId: isUsed ? '' : t.id })}
                        title={isUsed ? 'Klik om dit weer los te laten' : 'Markeer als gebruikte track'}
                        style={{ border: '1px solid ' + (isUsed ? '#D4AE2E' : '#D8D4C8'), background: isUsed ? '#E6C858' : '#FFFFFF', color: '#1D1D1D', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 500, cursor: 'pointer', flex: 'none', whiteSpace: 'nowrap' }}
                      >
                        {isUsed ? 'Gebruikt ✓' : 'Gebruikt'}
                      </button>
                    )}
                    {multi && readOnly && isUsed && <span style={{ ...META_TEXT, fontWeight: 500 }}>Gebruikt</span>}
                    {isUsed && !readOnly && <CopyButton text={trackText(t)} />}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  const scriptsWaiting = !!(selected && !readOnly && selected.submittedAt && !selected.scriptsReleasedAt && !selected.finalizedAt);

  // Previous / next client in the list as currently filtered and sorted.
  const briefNav = (() => {
    const index = selected ? sorted.findIndex((b) => b.id === selected.id) : -1;
    return { index, total: sorted.length, prev: index > 0 ? sorted[index - 1] : null, next: index >= 0 && index < sorted.length - 1 ? sorted[index + 1] : null };
  })();

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  // Only briefs that are in the current view count as selected.
  const checkedList = useMemo(() => searched.filter((b) => checkedIds.has(b.id)), [searched, checkedIds]);
  const pageItems = sorted.slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE);

  // One count per STAT_TILE_DEFS entry, keyed by tile key — replaces the
  // old fixed { total, todo, pendingCustomer, inProgress, done } shape now
  // that the set of tiles is data-driven/configurable rather than four
  // hardcoded fields.
  const stats = useMemo(() => {
    const byTile = {};
    for (const tile of STAT_TILE_DEFS) byTile[tile.key] = filtered.filter(tile.filterFn).length;
    // The "Afgerond" tile is the number in the Afgerond table (delivered briefs), not a filter on the main table.
    byTile.done = doneRows.length;
    return { total: filtered.length, ...byTile };
  }, [filtered, doneRows]);

  function toggleSort(field) {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
    setPage(1);
  }

  const cardStyle = { background: '#FFFFFF', borderRadius: 10, padding: '16px 18px', border: '1px solid #D2CFC8', boxShadow: '0 1px 8px rgba(29,29,29,.07)' };
  // Two card styles inside the brief modal, used deliberately for two
  // different kinds of content — every card used to share modalCardStyle
  // (the gold-accented one), which is exactly why the modal read as "one
  // flat wall of identical boxes" regardless of whether a section was just
  // reference info or something the producer needed to act on. Now: gold
  // ONLY marks something actionable (an input, a dropdown, the Productie
  // tab), plain marks read-only reference info (Contact, Levering, Script,
  // Stem, Muziek) — so the gold accent actually means something again.
  const modalCardStyle = { background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 12, padding: '20px 22px' };
  const refCardStyle = { background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 12, padding: '20px 22px' };
  // Active tile always highlights in the brand's gold, regardless of that
  // status's own accent color (used only for its number/label) — one
  // consistent "this is the active filter" signal instead of a color that
  // changes depending on which tile you clicked.
  function tileStyle(key) {
    const active = activeTile === key;
    return {
      ...cardStyle,
      padding: '13px 16px',
      cursor: 'pointer',
      textAlign: 'left',
      width: '100%',
      font: 'inherit',
      color: 'inherit',
      background: active ? '#FBF0C8' : cardStyle.background,
      border: active ? '1.5px solid #E6C858' : cardStyle.border,
      boxShadow: active ? '0 2px 14px rgba(230,200,88,.45)' : cardStyle.boxShadow,
      transition: 'background .12s ease, border-color .12s ease, box-shadow .12s ease',
    };
  }

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20, alignItems: 'center' }}>
        {RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => { setRange(r.key); setPage(1); }}
            style={{
              border: '1px solid #C9C5B9', borderRadius: 999, padding: '7px 14px', fontSize: 12.5, cursor: 'pointer',
              background: range === r.key ? '#1D1D1D' : '#FFFFFF', color: range === r.key ? '#FFFFFF' : '#5C5850',
            }}
          >
            {r.label}
          </button>
        ))}
        {!readOnly && (
          <>
            <span aria-hidden="true" style={{ width: 1, height: 22, background: '#D8D4C8', margin: '0 6px' }} />
            {!showTests && !showDrafts && (
              <button
                type="button"
                onClick={() => { setShowArchived((v) => !v); setCleanupOpen(false); setPage(1); setCheckedIds(new Set()); }}
                style={{ border: '1px solid #C9C5B9', borderRadius: 999, padding: '7px 14px', fontSize: 12.5, cursor: 'pointer', background: showArchived ? '#1D1D1D' : '#FFFFFF', color: showArchived ? '#FFFFFF' : '#5C5850' }}
              >
                {showArchived ? '← Terug naar dashboard' : `Archief (${archivedCount})`}
              </button>
            )}
            {!showArchived && !showTests && (draftCount > 0 || showDrafts) && (
              <button
                type="button"
                onClick={() => { setShowDrafts((v) => !v); setCleanupOpen(false); setPage(1); setCheckedIds(new Set()); }}
                style={{ border: '1px solid #C9C5B9', borderRadius: 999, padding: '7px 14px', fontSize: 12.5, cursor: 'pointer', background: showDrafts ? '#1D1D1D' : '#FFFFFF', color: showDrafts ? '#FFFFFF' : '#5C5850' }}
              >
                {showDrafts ? '← Terug naar dashboard' : `Concepten (${draftCount})`}
              </button>
            )}
            {!showArchived && !showDrafts && (testCount > 0 || showTests) && (
              <button
                type="button"
                onClick={() => { setShowTests((v) => !v); setCleanupOpen(false); setPage(1); setCheckedIds(new Set()); }}
                style={{ border: '1px solid #C9C5B9', borderRadius: 999, padding: '7px 14px', fontSize: 12.5, cursor: 'pointer', background: showTests ? '#1D1D1D' : '#FFFFFF', color: showTests ? '#FFFFFF' : '#5C5850' }}
              >
                {showTests ? '← Terug naar dashboard' : `Tests (${testCount})`}
              </button>
            )}
            {!showArchived && !showTests && !showDrafts && (
              <button
                type="button"
                onClick={() => { setCleanupOpen((v) => !v); setExportDone(false); setArchiveError(''); }}
                style={{ border: '1px solid #C9C5B9', borderRadius: 999, padding: '7px 14px', fontSize: 12.5, cursor: 'pointer', background: cleanupOpen ? '#FBF0C8' : '#FFFFFF', color: '#5C5850' }}
              >
                Opruimen…
              </button>
            )}
          </>
        )}
        {/* Free-text search — filters on top of whichever range/status
            filter is already active, rather than replacing them, so
            "find this client within the last month" still works. */}
        <div style={{ marginLeft: 'auto', position: 'relative', width: 'min(360px, 100%)' }}>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
            placeholder="Zoek bedrijf, contact of e-mail" aria-label="Zoek in briefs"
            style={{ width: '100%', border: '1px solid #C9C5B9', borderRadius: 999, padding: '8px 14px', fontSize: 12.5, background: '#FFFFFF' }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              title="Zoekopdracht wissen"
              aria-label="Zoekopdracht wissen"
              style={{
                position: 'absolute', top: '50%', right: 8, transform: 'translateY(-50%)', border: 'none', background: 'transparent',
                color: '#6B675D', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: 2,
              }}
            >
              ×
            </button>
          )}
        </div>
      </div>

      {!readOnly && cleanupOpen && !showArchived && !showTests && !showDrafts && (
        <div style={{ ...cardStyle, marginBottom: 20, border: '1.5px solid #E6C858', background: '#FBF9EC' }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 6 }}>Dashboard opruimen</div>
          <div style={{ fontSize: 12.5, color: '#5C5850', lineHeight: 1.55, marginBottom: 12 }}>
            Er wordt niets verwijderd. De briefs in de huidige weergave ({searched.length}) gaan naar het archief en kunnen daar op elk moment worden teruggezet. Download eerst een export, zodat je de gegevens ook buiten de app hebt.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <a
              href="/api/dashboard/reports/export"
              onClick={() => setExportDone(true)}
              style={{ border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 12.5, fontWeight: 600, color: '#1D1D1D', textDecoration: 'none' }}
            >
              1. Download export (CSV, alle briefs)
            </a>
            <button
              type="button"
              disabled={!exportDone || archiveBusy || searched.length === 0}
              onClick={() => setArchived(searched.map((b) => b.id), true)}
              className="btn-primary"
              style={{ padding: '9px 16px', flex: 'none', opacity: !exportDone || searched.length === 0 ? 0.5 : 1 }}
            >
              {archiveBusy ? 'Bezig…' : `2. Archiveer ${searched.length} brief${searched.length === 1 ? '' : 's'}`}
            </button>
          </div>
          <div style={{ fontSize: 11.5, color: '#6B675D', marginTop: 8 }}>
            Tip: gebruik de periode- of statusfilters en de zoekbalk om precies te kiezen wat er in het archief komt.
          </div>
          {archiveError && <div style={{ fontSize: 12.5, color: '#C2513F', fontWeight: 600, marginTop: 8 }}>{archiveError}</div>}
        </div>
      )}

      {!readOnly && showDrafts && (
        <div style={{ ...cardStyle, marginBottom: 20, fontSize: 12.5, color: '#5C5850', lineHeight: 1.55 }}>
          Je bekijkt de concepten ({searched.length}): briefs die de klant is begonnen maar nog niet heeft verstuurd. Ze tellen niet mee in de tegels of in Nakijken (daarom staan de tegels hier verborgen) en komen vanzelf in het dashboard zodra de klant de brief verstuurt. Er wordt niets verwijderd. Vink briefs aan om ze te archiveren.
        </div>
      )}

      {!readOnly && showTests && (
        <div style={{ ...cardStyle, marginBottom: 20, fontSize: 12.5, color: '#5C5850', lineHeight: 1.55 }}>
          Je bekijkt de testbriefs ({searched.length}). Ze tellen niet mee in rapporten, de export, de tegels en Slack. Vink briefs aan om ze weer als gewone brief te markeren of definitief te verwijderen.
        </div>
      )}

      {!readOnly && showArchived && (
        <div style={{ ...cardStyle, marginBottom: 20, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 12.5, color: '#5C5850' }}>Je bekijkt het archief ({searched.length}). Hier staat alles veilig; selecteer briefs om ze terug te zetten of definitief te verwijderen.</div>
          <button
            type="button"
            disabled={archiveBusy || searched.length === 0}
            onClick={() => setArchived(searched.map((b) => b.id), false)}
            style={{ border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
          >
            {archiveBusy ? 'Bezig…' : `Zet ${searched.length} brief${searched.length === 1 ? '' : 's'} terug`}
          </button>
          {archiveError && <div style={{ width: '100%', fontSize: 12.5, color: '#C2513F', fontWeight: 600 }}>{archiveError}</div>}
        </div>
      )}

      <div
        style={{ display: showDrafts ? 'none' : 'grid', gridTemplateColumns: `repeat(${Math.min(STAT_TILE_DEFS.filter((d) => visibleStatTiles.includes(d.key)).length + 1, 6)}, 1fr)`, gap: 14, marginBottom: 26 }}
        className="tfa-stats-grid"
      >
        <div style={{ ...cardStyle, padding: '13px 16px' }}>
          <div className="tfa-stat-label" style={{ fontSize: 12.5, color: '#5C5850', display: 'flex', alignItems: 'center', gap: 7 }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: '#1D1D1D' }} />Totaal briefs
          </div>
          <div className="tfa-stat-num" style={{ fontSize: 26, fontWeight: 500, marginTop: 4, letterSpacing: '-.01em', fontFeatureSettings: '"ss01","ss03"' }}>{stats.total}</div>
        </div>
        {/* Data-driven, and editable — see STAT_TILE_DEFS/visibleStatTiles
            above. Each tile doubles as a click-to-filter toggle (the whole
            point being to make clear these ARE clickable, not just numbers
            — see the glow-on-hover .tfa-stat-tile CSS below) and as a live
            count of exactly what it filters to. */}
        {STAT_TILE_DEFS.filter((t) => visibleStatTiles.includes(t.key)).map((t) => (
          <button key={t.key} type="button" onClick={() => { if (t.key === 'done') { const el = document.getElementById('tfa-done-title'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; } toggleStatTile(t.key); }} style={tileStyle(t.key)} className="tfa-stat-tile">
            <div className="tfa-stat-label" style={{ fontSize: 12.5, color: '#5C5850', display: 'flex', alignItems: 'center', gap: 7 }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: t.color, flex: 'none' }} />{t.label}
            </div>
            <div className="tfa-stat-num" style={{ fontSize: 26, fontWeight: 500, marginTop: 4, letterSpacing: '-.01em', color: t.color }}>{stats[t.key]}</div>
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: showDrafts ? 0 : -14, marginBottom: 18 }}>
        {activeTile ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#5C5850' }}>
            Gefilterd op <b style={{ color: (STAT_TILE_DEFS.find((t) => t.key === activeTile) || {}).color }}>{(STAT_TILE_DEFS.find((t) => t.key === activeTile) || {}).label}</b>
            <button type="button" onClick={() => setActiveTile(null)} style={{ border: '1px solid #C9C5B9', borderRadius: 999, background: '#FFFFFF', padding: '3px 10px', fontSize: 11.5, cursor: 'pointer', color: '#5C5850' }}>
              ✕ Wis filter
            </button>
          </div>
        ) : <div />}

        {/* Both pickers live together on the right: "⚙ Kaarten" (which
            summary tiles show above, see STAT_TILE_DEFS/visibleStatTiles)
            and "⚙ Kolommen" (which table columns show below, unchanged from
            before). */}
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setStatTilesMenuOpen((o) => !o)}
              style={{ border: '1px solid #C9C5B9', borderRadius: 8, background: '#FFFFFF', padding: '7px 14px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D', display: 'flex', alignItems: 'center', gap: 6 }}
            >
              ⚙ Kaarten
            </button>
            {statTilesMenuOpen && (
              <>
                <div onClick={() => setStatTilesMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 20 }} />
                <div
                  style={{
                    position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 21, width: 300, maxHeight: 380, overflowY: 'auto',
                    background: '#FFFFFF', border: '1px solid #E3E0D5', borderRadius: 8, boxShadow: '0 8px 24px rgba(29,29,29,.12)', padding: '10px 0',
                  }}
                >
                  <div style={{ padding: '4px 14px 8px', fontSize: 12, fontWeight: 500, color: '#5C5850' }}>
                    Kies welke kaarten je ziet
                  </div>
                  {STAT_TILE_DEFS.map((t) => (
                    <label key={t.key} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 14px', fontSize: 13, cursor: 'pointer', color: '#1D1D1D' }}>
                      <input type="checkbox" checked={visibleStatTiles.includes(t.key)} onChange={() => toggleStatTileVisible(t.key)} />
                      {t.label}
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Column picker — which of the optional columns in COLUMN_DEFS
              show up in the table below, saved per-browser via toggleColumn
              (see COLUMN_STORAGE_KEY above). 'Bedrijf' and 'Status' aren't
              listed here since they're core and always shown. */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setColumnsMenuOpen((o) => !o)}
              style={{ border: '1px solid #C9C5B9', borderRadius: 8, background: '#FFFFFF', padding: '7px 14px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D', display: 'flex', alignItems: 'center', gap: 6 }}
            >
              ⚙ Kolommen
            </button>
            {columnsMenuOpen && (
              <>
                <div onClick={() => setColumnsMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 20 }} />
                <div
                  style={{
                    position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 21, width: 280, maxHeight: 380, overflowY: 'auto',
                    background: '#FFFFFF', border: '1px solid #E3E0D5', borderRadius: 8, boxShadow: '0 8px 24px rgba(29,29,29,.12)', padding: '10px 0',
                  }}
                >
                  <div style={{ padding: '4px 14px 8px', fontSize: 12, fontWeight: 500, color: '#5C5850' }}>
                    Kies welke kolommen je ziet
                  </div>
                  {COLUMN_DEFS.filter((c) => !c.core).map((c) => (
                    <label key={c.key} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 14px', fontSize: 13, cursor: 'pointer', color: '#1D1D1D' }}>
                      <input type="checkbox" checked={visibleColumns.includes(c.key)} onChange={() => toggleColumn(c.key)} />
                      {c.label}
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {!readOnly && checkedList.length > 0 && (
        <div role="region" aria-label="Geselecteerde briefs" style={{ background: '#FFFFFF', border: '1px solid #D2CFC8', borderRadius: 8, padding: '10px 14px', marginBottom: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, boxShadow: '0 1px 8px rgba(29,29,29,.07)' }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{checkedList.length} geselecteerd</span>
          {!showTests && (
            <button type="button" disabled={archiveBusy} onClick={() => setArchived(checkedList.map((b) => b.id), !showArchived)} style={selBtn}>
              {archiveBusy ? 'Bezig…' : showArchived ? 'Terugzetten' : 'Archiveren'}
            </button>
          )}
          <button type="button" disabled={archiveBusy} onClick={() => setTest(checkedList.map((b) => b.id), !showTests)} style={selBtn}>
            {showTests ? 'Geen test' : 'Markeer als test'}
          </button>
          {(showArchived || showTests) && (
            <button type="button" disabled={archiveBusy} onClick={() => setDeleteAsk(checkedList.map((b) => b.id))} style={{ ...selBtn, color: '#C2513F', borderColor: '#E3B9B0' }}>
              Definitief verwijderen…
            </button>
          )}
          <button type="button" onClick={() => setCheckedIds(new Set())} style={{ ...selBtn, border: 'none', background: 'transparent', color: '#5C5850', textDecoration: 'underline' }}>Selectie wissen</button>
          {archiveError && <span style={{ fontSize: 12.5, color: '#C2513F', fontWeight: 600 }}>{archiveError}</span>}
        </div>
      )}

      <div className="tfa-dash-card" style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E8E5DA', overflow: 'clip' }}>
        <div className="tfa-dash-scroll" style={{ overflowX: 'auto', overscrollBehaviorX: 'contain' }}>
          <table className={'tfa-dash-table' + (checkedIds.size > 0 ? ' tfa-has-sel' : '')} style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 820 }}>
            <thead>
              <tr style={{ textAlign: 'left' }}>
                {!readOnly && (
                  <th className="tfa-sel-col" style={{ padding: '10px 0 10px 16px', width: 34 }}>
                    <input
                      type="checkbox"
                      aria-label="Selecteer alle briefs op deze pagina"
                      checked={pageItems.length > 0 && pageItems.every((b) => checkedIds.has(b.id))}
                      onChange={(e) => setCheckedIds((cur) => { const n = new Set(cur); pageItems.forEach((b) => (e.target.checked ? n.add(b.id) : n.delete(b.id))); return n; })}
                    />
                  </th>
                )}
                {activeColumns.map((c, ci) => (
                  <th
                    key={c.key}
                    className={[c.sortable === false ? '' : 'tfa-sortable-th', ci === 0 ? 'tfa-first-col' : ''].filter(Boolean).join(' ') || undefined}
                    onClick={() => (c.sortable === false ? null : toggleSort(c.key))}
                    style={{ padding: '10px 16px', cursor: c.sortable === false ? 'default' : 'pointer', color: '#6B675D', fontWeight: 500, fontSize: 12, whiteSpace: 'nowrap' }}
                    aria-sort={sortField === c.key ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {c.label}{sortField === c.key ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageItems.map((b) => {
                const ctx = { due: deliveryDeadlineMeta(b, b.status), unseen: isUnseenBrief(b), draftView: showDrafts, reminder: readOnly ? null : reminderState(b) };
                return (
                  <tr key={b.id} onClick={() => handleOpenBrief(b)} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); handleOpenBrief(b); } }} tabIndex={0} aria-label={'Open brief van ' + (b.companyName || 'klant')} className="tfa-dash-row" data-unseen={ctx.unseen ? '1' : undefined} style={{ cursor: 'pointer' }}>
                    {!readOnly && (
                      <td className="tfa-sel-col" onClick={(e) => e.stopPropagation()} style={{ padding: '11px 0 11px 16px', width: 34 }}>
                        <input type="checkbox" aria-label={'Selecteer ' + (b.companyName || 'brief')} checked={checkedIds.has(b.id)} onChange={() => toggleChecked(b.id)} />
                      </td>
                    )}
                    {activeColumns.map((c, ci) => (
                      <td key={c.key} className={ci === 0 ? 'tfa-first-col' : undefined} style={{ padding: '11px 16px', ...(c.cellStyle ? c.cellStyle(b, ctx) : null) }}>
                        {c.cell(b, ctx)}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {pageItems.length === 0 && (
                <tr>
                  <td colSpan={activeColumns.length + (readOnly ? 0 : 1)} style={{ padding: '44px 16px', textAlign: 'center', color: '#6B675D' }}>{showDrafts ? 'Geen concepten.' : 'Geen briefs gevonden.'}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderTop: '1px solid #F1EFE8', fontSize: 12.5, color: '#5C5850' }}>
          <span>Pagina {pageSafe} van {totalPages}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={pageSafe <= 1} onClick={() => setPage((p) => p - 1)} style={{ border: '1px solid #C9C5B9', borderRadius: 8, background: '#FFFFFF', padding: '6px 12px', cursor: pageSafe <= 1 ? 'not-allowed' : 'pointer' }}>← Vorige</button>
            <button type="button" disabled={pageSafe >= totalPages} onClick={() => setPage((p) => p + 1)} style={{ border: '1px solid #C9C5B9', borderRadius: 8, background: '#FFFFFF', padding: '6px 12px', cursor: pageSafe >= totalPages ? 'not-allowed' : 'pointer' }}>Volgende →</button>
          </div>
        </div>
        )}
      </div>

      {!readOnly && !showArchived && !showTests && !showDrafts && reviewQueue.length > 0 && (
        <section aria-labelledby="tfa-review-title" style={{ marginTop: 34 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <h2 id="tfa-review-title" style={{ fontSize: 16, fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              Nakijken
              <span style={{ color: '#6B675D', fontWeight: 400 }}>{reviewQueue.length}</span>
              <span className="tfa-info" tabIndex={0} role="note" aria-label="Uitleg" data-tip="Briefs waarvan de scripts door jou nagekeken moeten worden: een nieuwe brief, een script dat de klant aanpaste, of 'geen voorstel past'. Dezelfde briefs staan ook in de tabel hierboven. Ze verdwijnen hier zodra je ze hebt vrijgegeven of goedgekeurd.">ⓘ</span>
            </h2>
          </div>
          <div style={{ background: '#FFFFFF', border: '1px solid #E8E5DA', borderRadius: 12, overflowX: 'auto', overscrollBehaviorX: 'contain' }}>
            <table className="tfa-dash-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left' }}>
                  {['Bedrijf', 'Reden', 'Wacht', 'Toegewezen'].map((h) => (
                    <th key={h} style={{ padding: '10px 16px', color: '#6B675D', fontWeight: 500, fontSize: 12, whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reviewQueue.map(({ b, reason, since }) => {
                  const days = daysSince(since);
                  const hours = Math.max(0, Math.floor((Date.now() - Date.parse(since || '')) / 3600000));
                  const wait = !since ? '—' : days >= 1 ? days + ' d' : hours >= 1 ? hours + ' u' : 'zojuist';
                  return (
                    <tr key={b.id} className="tfa-dash-row" tabIndex={0} onClick={() => handleOpenBrief(b)} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); handleOpenBrief(b); } }} style={{ cursor: 'pointer', borderTop: '1px solid #F0EEE6' }}>
                      <td style={{ padding: '12px 16px', fontWeight: 500, color: b.companyName ? '#1D1D1D' : '#6B675D' }}>{b.companyName || 'Nog geen bedrijfsnaam'}</td>
                      <td style={{ padding: '12px 16px', color: '#4A473F' }}>{reason}{b.finalizedAt && scriptTooLong(b) && <span style={{ marginLeft: 8, fontSize: 11.5, fontWeight: 600, color: '#8E2F20', background: '#F6DDD7', borderRadius: 6, padding: '2px 7px' }}>Te lang</span>}</td>
                      <td style={{ padding: '12px 16px', color: days >= 3 ? '#C2513F' : '#4A473F', whiteSpace: 'nowrap' }}>{wait}</td>
                      <td style={{ padding: '12px 16px', color: b.assignedTo ? '#1D1D1D' : '#767167', whiteSpace: 'nowrap' }}>{b.assignedTo || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!readOnly && doneRows.length > 0 && (
        <section aria-labelledby="tfa-done-title" style={{ marginTop: 34 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
            <h2 id="tfa-done-title" style={{ fontSize: 16, fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              Afgerond
              <span style={{ color: '#6B675D', fontWeight: 400 }}>{doneRows.length}</span>
              <span className="tfa-info" tabIndex={0} role="note" aria-label="Uitleg" data-tip="Alle geleverde briefs, ook gearchiveerde. Kopieer stem en muziek voor de factuur en vink daarna af.">ⓘ</span>
            </h2>
            <div role="group" aria-label="Afgerond filter" style={{ marginLeft: 'auto', display: 'inline-flex', border: '1px solid #C9C5B9', borderRadius: 999, overflow: 'hidden', background: '#FFFFFF' }}>
              {[['all', 'Alles'], ['open', toInvoice.length > 0 ? 'Te factureren (' + toInvoice.length + ')' : 'Te factureren']].map(([k, label]) => (
                <button key={k} type="button" aria-pressed={doneFilter === k} onClick={() => { setDoneFilter(k); setDoneShown(DONE_PAGE); setJustInvoiced(new Set()); }}
                  style={{ border: 0, padding: '6px 14px', fontSize: 12.5, cursor: 'pointer', background: doneFilter === k ? '#1D1D1D' : 'transparent', color: doneFilter === k ? '#FFFFFF' : '#1D1D1D' }}>{label}</button>
              ))}
            </div>
          </div>
          {invoiceError && <div role="alert" style={{ fontSize: 12.5, color: '#C2513F', marginBottom: 8 }}>{invoiceError}</div>}
          {doneVisible.length === 0 ? (
            <div style={{ background: '#FFFFFF', border: '1px solid #E3E0D5', borderRadius: 12, padding: '22px 18px', color: '#5C5850', fontSize: 13.5 }}>
              <b style={{ display: 'block', color: '#1D1D1D', marginBottom: 2 }}>Alles gefactureerd</b>
              Nieuw geleverde briefs verschijnen hier.
            </div>
          ) : (
            <div style={{ background: '#FFFFFF', border: '1px solid #E8E5DA', borderRadius: 12, overflowX: 'auto', overscrollBehaviorX: 'contain' }}>
              <table className="tfa-dash-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left' }}>
                    {['Bedrijf', 'Stem', 'Muziek', 'Agentschap', 'Spot', 'Geleverd', 'Geleverd aan'].map((h) => (
                      <th key={h} style={{ padding: '10px 16px', color: '#6B675D', fontWeight: 500, fontSize: 12, whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                    <th style={{ padding: '10px 16px', color: '#6B675D', fontWeight: 500, fontSize: 12, whiteSpace: 'nowrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        Gefactureerd
                        {toInvoice.length > 0 && doneVisible.some((b) => !b.invoicedAt) && (
                          <button type="button" onClick={handleInvoiceAll} disabled={invoiceBusy} style={{ border: '1px solid #C9C5B9', background: '#FFFFFF', borderRadius: 6, padding: '2px 8px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D' }}>
                            Alles afvinken
                          </button>
                        )}
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {doneVisible.slice(0, doneShown).map((b) => (
                    <tr key={b.id} className="tfa-dash-row" onClick={() => handleOpenBrief(b)} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); handleOpenBrief(b); } }} tabIndex={0} aria-label={'Open brief van ' + (b.companyName || 'klant')} style={{ cursor: 'pointer' }}>
                      <td style={{ padding: '11px 16px', fontWeight: 500, color: b.companyName ? '#1D1D1D' : '#6B675D' }}>{b.companyName || 'Nog geen bedrijfsnaam'}</td>
                      <td style={{ padding: '12px 16px' }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        {(() => {
                          const extras = extraVoiceNames(b);
                          if (!b.selectedVoiceLabel && !extras.length) return <span style={{ color: '#6B675D' }}>—</span>;
                          const all = [b.selectedVoiceLabel].concat(extras).filter(Boolean);
                          const items = extraVoiceItems(b);
                          return (
                            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
                              <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                {b.selectedVoiceLabel && <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{b.selectedVoiceLabel}</span>}
                                {items.map((x, xi) => (
                                  <span key={x.name + xi} style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                                    {x.name}
                                    {(x.part || x.music) && <span style={{ fontWeight: 400, color: '#6B675D', fontSize: 12 }}>{' · ' + [x.part, x.music ? 'muziek: ' + x.music : ''].filter(Boolean).join(' · ')}</span>}
                                  </span>
                                ))}
                              </span>
                              <button type="button" aria-label={(extras.length ? 'Kopieer stemmen van ' : 'Kopieer stem van ') + (b.companyName || 'klant')} onClick={() => copyText(all.join(', '), b.id + ':voice')} style={copyBtn}>{copied === b.id + ':voice' ? 'Gekopieerd' : (extras.length ? 'Kopieer alle' : 'Kopieer')}</button>
                            </span>
                          );
                        })()}
                      </td>
                      <td style={{ padding: '12px 16px' }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        {(() => {
                          const tracks = parseSelectedTracks(b);
                          const used = finalTrackOf(b);
                          if (!tracks.length) return <span style={{ color: '#6B675D' }}>—</span>;
                          if (used) {
                            return (
                              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
                                <span style={{ fontWeight: 600 }}>{trackText(used)}</span>
                                <button type="button" aria-label={'Kopieer muziek van ' + (b.companyName || 'klant')} onClick={() => copyText(trackText(used), b.id + ':music')} style={copyBtn}>{copied === b.id + ':music' ? 'Gekopieerd' : 'Kopieer'}</button>
                              </span>
                            );
                          }
                          // The client picked several tracks and nobody has marked the one that was used.
                          return (
                            <select
                              aria-label={'Welke track is gebruikt voor ' + (b.companyName || 'klant')}
                              value=""
                              onChange={(e) => e.target.value && handleMetaChange(b.id, { usedTrackId: e.target.value })}
                              style={{ fontSize: 12.5, padding: '5px 8px', borderRadius: 6, border: '1px solid #C9C5B9', background: '#FFFFFF', maxWidth: 220 }}
                            >
                              <option value="">Kies gebruikte track…</option>
                              {tracks.map((tr, i) => <option key={tr.id || i} value={tr.id}>{trackText(tr)}</option>)}
                            </select>
                          );
                        })()}
                      </td>
                      <td style={{ padding: '12px 16px' }}>{agencyNameOf(b)}</td>
                      <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>{b.hoofdspotLength || '20'}″{variationsSummaryLabel(b)}</td>
                      <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>{fmtDay(b.deliveredAt)}</td>
                      <td style={{ padding: '12px 16px', color: '#5C5850' }}>{b.deliveryRecipientEmail ? emailWithBreaks(b.deliveryRecipientEmail) : '—'}</td>
                      <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                          <input type="checkbox" checked={!!b.invoicedAt} disabled={invoiceBusy} onChange={(e) => handleInvoiced([b.id], e.target.checked)} aria-label={'Gefactureerd: ' + (b.companyName || 'klant')} />
                          {b.invoicedAt && <span style={{ fontSize: 12, color: '#6B675D' }} title={b.invoicedBy ? 'Door ' + b.invoicedBy : undefined}>{fmtDay(b.invoicedAt)}</span>}
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {doneVisible.length > doneShown && (
                <div style={{ padding: '12px 16px', borderTop: '1px solid #EEECE3' }}>
                  <button type="button" onClick={() => setDoneShown((n) => n + DONE_PAGE)} style={{ border: '1px solid #C9C5B9', borderRadius: 8, background: '#FFFFFF', padding: '6px 12px', fontSize: 12.5, cursor: 'pointer' }}>Toon meer ({doneVisible.length - doneShown})</button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {deleteAsk && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="tfa-delete-title"
          onKeyDown={(e) => { if (e.key === 'Escape') setDeleteAsk(null); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(29,29,29,.55)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
        >
          <div style={{ background: '#FFFFFF', borderRadius: 14, padding: '24px 24px 20px', maxWidth: 420, width: '100%', boxShadow: '0 20px 60px rgba(29,29,29,.3)' }}>
            <h3 id="tfa-delete-title" style={{ margin: '0 0 10px', fontSize: 17, fontWeight: 600 }}>
              {deleteAsk.length === 1 ? 'Deze brief definitief verwijderen?' : `${deleteAsk.length} briefs definitief verwijderen?`}
            </h3>
            <p style={{ margin: '0 0 8px', fontSize: 13, lineHeight: 1.55, color: '#5C5850' }}>
              Dit kan niet ongedaan worden gemaakt. De brief, de scripts, de geschiedenis en de bijbehorende verzonden e-mails verdwijnen. Alleen gearchiveerde briefs en testbriefs worden verwijderd.
            </p>
            <p style={{ margin: '0 0 18px', fontSize: 12.5, color: '#6B675D' }}>
              Wil je de gegevens bewaren? Download dan eerst de export (CSV).
            </p>
            {archiveError && <div style={{ fontSize: 12.5, color: '#C2513F', fontWeight: 600, marginBottom: 10 }}>{archiveError}</div>}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" autoFocus disabled={archiveBusy} onClick={() => setDeleteAsk(null)} style={selBtn}>Annuleren</button>
              <button type="button" disabled={archiveBusy} onClick={() => deleteArchived(deleteAsk)} style={{ ...selBtn, background: '#C2513F', borderColor: '#C2513F', color: '#FFFFFF' }}>
                {archiveBusy ? 'Bezig…' : 'Ja, definitief verwijderen'}
              </button>
              <a href="/api/dashboard/reports/export" style={{ fontSize: 12.5, color: '#5C5850', marginLeft: 'auto' }}>Export downloaden</a>
            </div>
          </div>
        </div>
      )}

      {mailOpen && selected && !readOnly && (
        <MailComposer key={selected.id} brief={selected} preselect={mailOpen.preselect} onClose={() => setMailOpen(null)} />
      )}

      {remindMsg && !selected && (
        <div role="status" style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 60, background: '#1D1D1D', color: remindMsg.ok ? '#FFFFFF' : '#F4B9AE', borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 600, boxShadow: '0 8px 24px rgba(29,29,29,.25)' }}>{remindMsg.text}</div>
      )}

      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          aria-label={'Brief van ' + (selected.companyName || 'klant')}
          className="tfa-brief-ws"
          style={{ position: 'fixed', top: 0, right: 0, bottom: 0, background: '#F6F4EC', display: 'flex', zIndex: 50, outline: 'none' }}
        >
          {/* Fixed-height dialog, split into a fixed header/tabs block and a
              scrollable body — this used to just be maxHeight+overflow on
              the whole thing, so the dialog itself grew or shrank to fit
              whichever tab's content happened to be showing (a short
              "Team" tab, then a tall "Creatief" tab), which read as the
              window "jumping around" every time you switched tabs. Now the
              dialog is always the same size regardless of tab; only the
              inner content area scrolls, and it resets to the top on every
              tab switch (see setModalTab below) so you're never left
              scrolled halfway down a tab you just arrived at. */}
          <div
            style={{ background: '#F6F4EC', width: '100%', height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
          >
            <div style={{ padding: '24px ' + PAGE_GUTTER + ' 0', flex: 'none' }}>
              {(() => {
                const next = readOnly ? null : nextStepOf(selected);
                const rem = readOnly ? null : reminderState(selected);
                // Waiting on the client: the one thing worth a button is a reminder.
                // What TFA has to do is shown by the dot on the tab itself.
                let primary = null;
                if (next && next.who === 'client' && rem && rem.target) {
                  const since = (rem.waitingDays >= 1 ? 'Wacht ' + rem.waitingDays + ' d. ' : '') + (rem.lastAt ? (rem.count > 1 ? rem.count + '× herinnerd, laatst ' : 'Herinnerd ') + agoLabel(rem.lastAt) + '. ' : '');
                  if (rem.canSend) primary = { label: rem.lastAt ? 'Herinner opnieuw' : 'Herinner klant', onClick: () => handleRemind(selected), busy: remindBusy, title: since + 'Vraagt de klant om ' + rem.target.ask + '. Gaat naar ' + selected.contactEmail + '.' };
                  else if (rem.tooSoon) primary = { label: 'Herinnerd ' + agoLabel(rem.lastAt), disabled: true, title: since };
                  else primary = { label: 'Herinner klant', disabled: true, title: !rem.hasEmail ? 'Er is geen e-mailadres bekend.' : '' };
                }
                const renderPrimary = (cls, extra) => primary && (
                  <button
                    type="button"
                    className={cls}
                    title={primary.title}
                    disabled={primary.disabled || primary.busy}
                    onClick={primary.onClick}
                    style={{ border: 0, background: '#1D1D1D', color: '#FFFFFF', borderRadius: 8, padding: '8px 14px', fontSize: 13.5, fontWeight: 500, cursor: primary.disabled ? 'not-allowed' : 'pointer', opacity: primary.disabled ? 0.55 : 1, whiteSpace: 'nowrap', ...extra }}
                  >
                    {primary.busy ? 'Bezig…' : primary.label}
                  </button>
                );
                const iconBtn = { border: 0, background: 'transparent', borderRadius: 8, width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, lineHeight: 1, color: '#4A473F', cursor: 'pointer', padding: 0 };
                const hasNav = briefNav.index >= 0 && briefNav.total > 1;
                return (
                  <>
                  <div className="tfa-ws-title-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                    <h2 style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-.01em', margin: 0, lineHeight: 1.25, minWidth: 0, overflowWrap: 'anywhere', marginLeft: -2 }}>{selected.companyName || 'Nog geen bedrijfsnaam'}</h2>
                    <div className="tfa-ws-controls" style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 'none', marginRight: -8 }}>
                      {renderPrimary('tfa-ws-primary', { marginRight: 10 })}
                      {readOnly && STATUS_META[selected.status || 'todo'] && (
                        <span style={{ fontSize: 13, color: '#5C5850', marginRight: 10 }}>{STATUS_META[selected.status || 'todo'].label}</span>
                      )}
                      {hasNav && (
                        <>
                          <button type="button" className="tfa-ghost" aria-label="Vorige klant" disabled={!briefNav.prev} onClick={() => briefNav.prev && handleOpenBrief(briefNav.prev)} title={briefNav.prev ? briefNav.prev.companyName || 'Vorige' : ''} style={{ ...iconBtn, opacity: briefNav.prev ? 1 : 0.3 }}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3.5L5.5 8l4.5 4.5" /></svg></button>
                          <span style={{ fontSize: 12.5, color: '#767167', whiteSpace: 'nowrap', minWidth: 34, textAlign: 'center' }}>{briefNav.index + 1}/{briefNav.total}</span>
                          <button type="button" className="tfa-ghost" aria-label="Volgende klant" disabled={!briefNav.next} onClick={() => briefNav.next && handleOpenBrief(briefNav.next)} title={briefNav.next ? briefNav.next.companyName || 'Volgende' : ''} style={{ ...iconBtn, opacity: briefNav.next ? 1 : 0.3 }}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" /></svg></button>
                        </>
                      )}
                      {!readOnly && (
                        <div style={{ position: 'relative' }}>
                          <button
                            type="button"
                            aria-haspopup="menu"
                            aria-expanded={briefMenuOpen}
                            aria-label="Meer acties"
                            disabled={archiveBusy}
                            onClick={() => setBriefMenuOpen((o) => !o)}
                            className="tfa-ghost" style={iconBtn}
                          >
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" /></svg>
                          </button>
                          {briefMenuOpen && (
                            <>
                              <div onClick={() => setBriefMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 20 }} />
                              <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 21, minWidth: 210, background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 10, boxShadow: '0 8px 24px rgba(29,29,29,.10)', padding: 6 }}>
                                <div style={{ padding: '6px 10px 2px', fontSize: 11.5, color: '#767167', textTransform: 'uppercase', letterSpacing: '.05em' }}>Status</div>
                                {STATUS_ORDER.map((k) => (
                                  <button key={k} type="button" role="menuitemradio" aria-checked={(selected.status || 'todo') === k} onClick={() => { setBriefMenuOpen(false); handleStatusChange(selected.id, k); }} style={{ ...briefMenuItem, display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                                    <span>{STATUS_META[k].label}</span>
                                    {(selected.status || 'todo') === k && <span aria-hidden="true">✓</span>}
                                  </button>
                                ))}
                                <div style={{ height: 1, background: '#ECE9DF', margin: '6px 4px' }} />
                                <a role="menuitem" href={`/api/dashboard/briefs/${selected.id}/pdf`} onClick={() => setBriefMenuOpen(false)} style={{ ...briefMenuItem, textDecoration: 'none', boxSizing: 'border-box' }}>Download PDF</a>
                                <button type="button" role="menuitem" onClick={() => { setBriefMenuOpen(false); setTest([selected.id], !selected.isTest); }} style={briefMenuItem}>
                                  {selected.isTest ? 'Geen test' : 'Markeer als test'}
                                </button>
                                <button type="button" role="menuitem" onClick={() => { setBriefMenuOpen(false); setArchived([selected.id], !selected.archivedAt); }} style={briefMenuItem}>
                                  {selected.archivedAt ? 'Terugzetten' : 'Archiveren'}
                                </button>
                                {(selected.archivedAt || selected.isTest) && (
                                  <button type="button" role="menuitem" onClick={() => { setBriefMenuOpen(false); setDeleteAsk([selected.id]); }} style={{ ...briefMenuItem, color: '#C2513F' }}>
                                    Verwijderen…
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      <button type="button" className="tfa-ghost" onClick={closeBrief} aria-label="Terug naar dashboard" title="Terug naar dashboard" style={{ ...iconBtn, marginLeft: 4 }}>
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
                      </button>
                    </div>
                  </div>
                  {primary && <div className="tfa-ws-primary-sm" style={{ display: 'none', marginTop: 12 }}>{renderPrimary('', {})}</div>}
                  </>
                );
              })()}

              {remindMsg && (
                <div role="status" style={{ marginTop: 10, fontSize: 12.5, fontWeight: 500, color: remindMsg.ok ? '#1F6B4A' : '#C2513F' }}>{remindMsg.text}</div>
              )}

              {/* Underline tabs on one line (they used to be pills that
                  wrapped onto two rows in the narrow dialog). The small dot
                  after Productie / Uitlevering replaces the badge that used
                  to be embedded in the tab itself. */}
              <div role="tablist" className="tfa-modal-tabs" style={{ display: 'flex', alignItems: 'flex-end', gap: 26, marginTop: 20, overflowX: 'auto', boxShadow: 'inset 0 -1px 0 #ECE9DF' }}>
                {modalTabsFor(selected, readOnly).map((t) => {
                  const active = modalTab === t.key;
                  const nx = readOnly ? null : nextStepOf(selected);
                  const needsYou = !!nx && nx.who === 'us' && nx.tab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className="tfa-modal-tab"
                      onClick={(e) => { setModalTab(t.key); if (modalBodyRef.current) modalBodyRef.current.scrollTop = 0; if (e.currentTarget.scrollIntoView) e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }}
                      style={{
                        border: 0, borderBottom: '2px solid ' + (active ? '#E6C858' : 'transparent'), background: 'none', borderRadius: 0,
                        padding: '8px 0 11px', fontSize: 14, fontWeight: active ? 500 : 400, cursor: 'pointer', whiteSpace: 'nowrap', flex: 'none',
                        color: active ? '#1D1D1D' : '#6B675D', display: 'inline-flex', alignItems: 'center', gap: 7,
                      }}
                    >
                      {t.label}
                      {needsYou && <span role="img" aria-label="Actie nodig" title="Actie nodig" style={{ width: 7, height: 7, borderRadius: 999, background: '#D4AE2E' }} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div ref={modalBodyRef} tabIndex={0} role="region" aria-label="Briefinhoud" style={{ flex: 1, overflowY: 'auto', padding: '0 ' + PAGE_GUTTER + ' 48px', background: '#F6F4EC' }}>

            {modalTab === 'productie' && !readOnly && <div style={{ marginTop: 24 }}>{renderCreatief()}</div>}
            {modalTab === 'productie' && (
            <div
              style={{
                marginTop: 20, background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 12, padding: '20px 22px',
              }}
            >
              {(() => {
                const rounds = parseReviewRoundsOf(selected);
                const overCap = rounds.length > INCLUDED_REVISIONS;
                const statusLabel = selected.productionStatus === 'awaiting_review' ? 'Wacht op klant: review' : (PRODUCTION_STATUS_LABELS[selected.productionStatus || ''] || selected.productionStatus);
                return (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: '#5C5850' }}>{statusLabel}</span>
                      {rounds.length > 0 && (
                        <span style={{ fontSize: 11.5, color: '#6B675D' }}>· {rounds.length} {rounds.length === 1 ? 'ronde' : 'rondes'} gedeeld</span>
                      )}
                      {overCap && (
                        <span style={{ fontSize: 11, fontWeight: 600, color: '#6E5410', background: 'rgba(230,200,88,.32)', borderRadius: 4, padding: '2px 6px' }}>
                          Boven inbegrepen aantal ({INCLUDED_REVISIONS})
                        </span>
                      )}
                      {!readOnly && (
                        <button type="button" onClick={() => openMessages('productie')} style={{ marginLeft: 'auto', border: '1px solid #D4CFC0', background: '#FFFFFF', borderRadius: 8, fontWeight: 600, fontSize: 12.5, padding: '6px 12px', cursor: 'pointer', color: '#1D1D1D' }}>
                          Bericht aan klant
                        </button>
                      )}
                    </div>

                    {rounds.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
                        {rounds.slice().reverse().map((r) => (
                          <div key={r.id} style={{ background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 8, padding: '8px 10px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontSize: 12.5, fontWeight: 600, color: '#1D1D1D' }}>
                                {formatRoundLabel(r)}
                              </span>
                              {r.approvedAt ? (
                                <span style={{ fontSize: 11, fontWeight: 600, color: '#1D7A46' }}>Goedgekeurd {formatDateTime(r.approvedAt)}</span>
                              ) : (
                                <span style={{ fontSize: 11, color: '#6B675D' }}>gedeeld {formatDateTime(r.createdAt)}</span>
                              )}
                            </div>
                            <FeedbackStack feedback={r.feedback} onMail={readOnly ? null : (id) => setMailOpen({ preselect: [id] })} />
                          </div>
                        ))}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: '#6B675D' }}>
                            Frame.io-link {rounds.length > 0 ? '(zelfde link, alleen aanpassen indien nodig)' : ''}
                          </label>
                          {/* Moved here from the modal header, where it used to sit as its
                              own standalone row above the tabs — this is where the link
                              actually lives and gets edited, so opening it from right next
                              to that field reads clearer than a disconnected header chip. */}
                          {selected.frameioLink && (
                            <a
                              href={selected.frameioLink}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              style={{ fontSize: 11, fontWeight: 600, color: '#1F6F8C', textDecoration: 'none', whiteSpace: 'nowrap' }}
                            >
                              🎧 Open Frame.io ↗
                            </a>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <input
                            type="text"
                            value={reviewLinkDraft}
                            onChange={(e) => setReviewLinkDraft(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && !reviewBusy) handleAddReviewRound(selected.id); }}
                            placeholder="Plak hier de Frame.io-link…"
                            style={{ flex: 1, border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 13, background: '#FFFFFF' }}
                          />
                          <button
                            type="button"
                            onClick={() => handleAddReviewRound(selected.id)}
                            disabled={reviewBusy || !reviewLinkDraft.trim()}
                            style={{
                              border: 'none', borderRadius: 8, background: '#1D1D1D', color: '#FFFFFF', fontSize: 12.5, fontWeight: 600,
                              padding: '8px 16px', whiteSpace: 'nowrap', cursor: reviewBusy || !reviewLinkDraft.trim() ? 'not-allowed' : 'pointer', opacity: reviewBusy || !reviewLinkDraft.trim() ? 0.6 : 1,
                            }}
                          >
                            {rounds.length > 0 ? 'Nieuwe map delen' : 'Delen met klant'}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 600, color: '#6B675D', display: 'block', marginBottom: 4 }}>
                          Notitie voor de klant (optioneel)
                        </label>
                        <textarea
                          value={reviewNoteDraft}
                          onChange={(e) => setReviewNoteDraft(e.target.value)}
                          placeholder="Bijv. &quot;we hebben de intro ingekort en de muziek iets zachter gezet&quot;… verschijnt bij deze map op de reviewpagina en in de e-mail."
                          rows={2}
                          style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 12.5, fontFamily: 'inherit', resize: 'vertical', background: '#FFFFFF' }}
                        />
                      </div>
                      <div style={{ fontSize: 11, color: '#6B675D' }}>
                        Voegt nu ({formatDateTime(new Date().toISOString())}) toe als nieuwe map binnen dezelfde Frame.io-link.
                      </div>
                      <div style={{ fontSize: 11.5, color: '#6E5410', background: '#FBF9EC', border: '1px solid #EAE3C4', borderRadius: 8, padding: '8px 10px', lineHeight: 1.5 }}>
                        Zet in Frame.io de reacties uit voor deze share. De klant leest op de reviewpagina dat hij alleen kan luisteren en dat feedback in SpotFlow gaat.
                      </div>
                      {reviewError && (
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#C2513F' }}>
                          Delen is niet gelukt, probeer het opnieuw.
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
            )}

            {modalTab === 'uitlevering' && selected.reviewApprovedAt && (
            <div
              style={{
                marginTop: 20, background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 12, padding: '20px 22px',
              }}
            >
              {/* Deliberately generic, not Advision-specific — this same tab
                  is meant to work unchanged the day TFA delivers to a
                  different agency or straight to a client. The recipient
                  field is a free-text + datalist combo so a producer can
                  either pick a previously-used address (remembered
                  automatically by saveDelivery in lib/db.js, shared across
                  every brief, not just this one) or type a brand new one. */}
              {selected.deliveredAt ? (
                <div style={{ marginBottom: 12 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1D7A46' }}>
                    ✓ Verzonden naar {selected.deliveryRecipientEmail} op {formatDateTime(selected.deliveredAt)}
                  </span>
                  <div style={{ fontSize: 12, color: '#5C5850', marginTop: 4 }}>
                    {selected.archivedAt
                      ? 'Deze brief staat in het archief.'
                      : 'De brief gaat ' + AUTO_ARCHIVE_DAYS + ' dagen na de laatste levering vanzelf naar het archief. Je kunt hem altijd terugzetten.'}
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: 12.5, fontWeight: 600, color: '#5C5850', marginBottom: 12 }}>
                  Nog niet uitgeleverd
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#6B675D', display: 'block', marginBottom: 4 }}>
                    Frame.io-link (WAV-masters)
                  </label>
                  <input
                    type="text"
                    value={deliveryLinkDraft}
                    onChange={(e) => setDeliveryLinkDraft(e.target.value)}
                    placeholder="Plak hier de Frame.io-link met de WAV-bestanden…"
                    style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 13, background: '#FFFFFF' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#6B675D', display: 'block', marginBottom: 4 }}>
                    E-mailadres ontvanger
                  </label>
                  <input
                    type="text"
                    list="delivery-recipients-list"
                    value={deliveryEmailDraft}
                    onChange={(e) => setDeliveryEmailDraft(e.target.value)}
                    placeholder="bijv. delivery@advisionmedia.nl"
                    style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 13, background: '#FFFFFF' }}
                  />
                  <datalist id="delivery-recipients-list">
                    {deliveryRecipients.map((r) => (
                      <option key={r.id} value={r.email} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => handleSendDelivery(selected.id)}
                    disabled={deliveryBusy || !deliveryLinkDraft.trim() || !deliveryEmailDraft.trim()}
                    style={{
                      border: 'none', borderRadius: 8, background: '#1D1D1D', color: '#FFFFFF', fontSize: 12.5, fontWeight: 600,
                      padding: '8px 16px', cursor: deliveryBusy || !deliveryLinkDraft.trim() || !deliveryEmailDraft.trim() ? 'not-allowed' : 'pointer',
                      opacity: deliveryBusy || !deliveryLinkDraft.trim() || !deliveryEmailDraft.trim() ? 0.6 : 1,
                    }}
                  >
                    {selected.deliveredAt ? 'Opnieuw versturen' : 'Versturen'}
                  </button>
                </div>
                <div style={{ fontSize: 11, color: '#6B675D' }}>
                  Verstuurt direct een e-mail met deze link naar het opgegeven adres, met een overzicht van script, stem en gekozen muziek.
                </div>
                {deliveryError && (
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#C2513F' }}>
                    Versturen is niet gelukt, probeer het opnieuw.
                  </div>
                )}
              </div>
            </div>
            )}

            {modalTab === 'overzicht' && (
            <div className="tfa-modal-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginTop: 24 }}>
              {!readOnly && <div style={{ gridColumn: '1 / -1' }}><EmailStatusPanel briefId={selected.id} onlyProblems onOpenHistory={() => { setModalTab('historie'); if (modalBodyRef.current) modalBodyRef.current.scrollTop = 0; }} /></div>}
              {!readOnly && (
                <div style={{ ...refCardStyle, gridColumn: '1 / -1' }}>
                  <ModalSectionTitle>Voortgang</ModalSectionTitle>
                  <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 16 }}>
                    {progressOf(selected).map((st) => {
                      const col = st.state === 'done' ? '#1D7A46' : st.state === 'now' ? '#D4AE2E' : '#CFCBBE';
                      return (
                        <li key={st.key} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                          <span aria-hidden="true" style={{ height: 3, borderRadius: 3, background: col }} />
                          <span style={{ fontSize: 13.5, fontWeight: st.state === 'todo' ? 400 : 500, color: st.state === 'todo' ? '#8A8678' : '#1D1D1D' }}>
                            {st.label}
                          </span>
                          <span style={{ fontSize: 12, color: '#767167', lineHeight: 1.4 }}>
                            {st.state === 'done' ? formatShortDateTime(st.at) : ''}{st.sub && st.state !== 'now' ? (st.state === 'done' ? ' · ' : '') + st.sub : ''}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}

              {readOnly && (
              <div style={{ ...refCardStyle, gridColumn: '1 / -1' }}>
                <ModalSectionTitle>Over het bedrijf</ModalSectionTitle>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                  <Field label="Wat voor bedrijf" empty={!selected.companyDescription}>{selected.companyDescription || 'Nog niet opgegeven'}</Field>
                  <Field label="Website" empty={!selected.website}>
                    {selected.website
                      ? (safeWebsiteUrl(selected.website)
                        ? <a href={safeWebsiteUrl(selected.website)} target="_blank" rel="noopener noreferrer" style={{ color: '#1F6F8C', textDecoration: 'none', wordBreak: 'break-all' }}>{selected.website} ↗</a>
                        : selected.website)
                      : 'Nog niet opgegeven'}
                  </Field>
                </div>
              </div>
              )}

              <div style={refCardStyle}>
                <ModalSectionTitle>Contact</ModalSectionTitle>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <Field label="Contactpersoon" empty={!selected.contactPerson}>{selected.contactPerson || 'Nog niet opgegeven'}</Field>
                  <Field label="E-mail" empty={!selected.contactEmail}>
                    {selected.contactEmail || 'Nog niet opgegeven'}
                    {selected.contactEmail && !readOnly && (
                      <button type="button" onClick={() => setMailOpen({ preselect: 'latest' })} style={{ marginLeft: 10, border: '1px solid #D6D2C6', background: '#fff', borderRadius: 6, padding: '2px 9px', fontSize: 12, fontWeight: 600, color: '#383209', cursor: 'pointer', fontFamily: 'inherit' }}>Mail met context</button>
                    )}
                  </Field>
                  {parseAdditionalContacts(selected).map((c, i) => (
                    <Field key={i} label={c.name || `Extra contact ${i + 1}`} empty={!c.email}>{c.email || 'Nog niet opgegeven'}</Field>
                  ))}
                  {/* Which referring agency this brief came in through — see
                      /dashboard/agencies. Shown here rather than only as a
                      table column since this is where a producer looks for
                      "who does the finished audio actually go to". */}
                  <Field label="Agentschap" empty={!selected.agencyName}>{agencyNameOf(selected)}</Field>
                </div>
              </div>

              <div style={refCardStyle}>
                <ModalSectionTitle>Levering</ModalSectionTitle>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <Field label="Hoofdspot">{selected.hoofdspotLength || '20'}″{variationsSummaryLabel(selected)}</Field>
                  {selected.needsVariations && parseVariationInfo(selected).map((v, i, arr) => (
                    <Field key={'vi' + i} label={arr.length > 1 ? `Variatie ${i + 1}` : 'Variatie'} empty={!variationInfoLabelFull(v)}>{variationInfoLabelFull(v) || 'Nog niet toegelicht'}</Field>
                  ))}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <Field label="Op de radio" empty={!selected.airDate && !selected.dateUnknown}>{formatAirDate(selected)}</Field>
                    <Field label="Impressies" empty={!selected.impressions}>{impressionsShort(selected) || 'Nog niet opgegeven'}</Field>
                  </div>
                </div>
              </div>

              <div style={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: '2px 18px', fontSize: 12, color: '#6B675D', padding: '0 4px' }}>
                <span>Aangemaakt {formatShortDateTime(selected.createdAt)}</span>
                {selected.submittedAt && <span>Verzonden {formatShortDateTime(selected.submittedAt)}</span>}
                {!readOnly && (
                  <button type="button" onClick={() => { setModalTab('briefing'); if (modalBodyRef.current) modalBodyRef.current.scrollTop = 0; }} style={{ marginLeft: 'auto', border: 0, background: 'none', padding: 0, font: 'inherit', color: '#383209', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}>
                    Alle antwoorden van de klant: Briefing →
                  </button>
                )}
              </div>

              {readOnly && selected.audience && (
                <div style={{ ...refCardStyle, gridColumn: '1 / -1' }}>
                  <ModalSectionTitle>Doelgroep</ModalSectionTitle>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                    <Field label="Gekozen">{audienceLabel(selected)}</Field>
                    {selected.decisionMaker && <Field label="Beslisser (B2B)">{selected.decisionMaker}</Field>}
                    {selected.audienceAgeInterests && <Field label="Leeftijd en interesses (B2C)">{selected.audienceAgeInterests}</Field>}
                    {selected.genderSplit && (
                      <Field label="Man / vrouw">
                        {selected.genderSplit}
                        {describeGenderSplit(selected.genderSplit) ? ' → ' + describeGenderSplit(selected.genderSplit) : ''}
                      </Field>
                    )}
                  </div>
                </div>
              )}

              {readOnly && profileOfBrief(selected).extraQuestions.length > 0 && (
                <div style={{ ...refCardStyle, gridColumn: '1 / -1' }}>
                  <ModalSectionTitle>Extra vragen van {agencyNameOf(selected)}</ModalSectionTitle>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {profileOfBrief(selected).extraQuestions.map((q) => {
                      const a = answersOfBrief(selected)[q.key];
                      return <Field key={q.key} label={q.label} empty={!a}>{a || 'Nog niet ingevuld'}</Field>;
                    })}
                  </div>
                </div>
              )}
            </div>
            )}

            {modalTab === 'briefing' && <BriefingPanel brief={selected} showProof={!readOnly} />}

            {modalTab === 'overzicht' && !readOnly && (
            <div style={{ marginTop: 20 }}>
              <div style={refCardStyle}>
                <ModalSectionTitle>Team en notities</ModalSectionTitle>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 200px' }}>
                    <div style={{ ...FIELD_LABEL, marginBottom: 4 }}>Toegewezen aan</div>
                    <select
                      aria-label="Toegewezen aan"
                      value={ASSIGNEE_OPTIONS.includes(selected.assignedTo) ? selected.assignedTo : ''}
                      onChange={(e) => handleMetaChange(selected.id, { assignedTo: e.target.value })}
                      disabled={metaBusy}
                      style={{ width: '100%', border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 13, background: '#FFFFFF' }}
                    >
                      <option value="">Niet toegewezen</option>
                      {ASSIGNEE_OPTIONS.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                  <div style={{ flex: '1 1 160px' }}>
                    {/* Used to be a free-pick internal deadline here — but
                        production always works as fast as possible rather
                        than against a producer-chosen date, so it never
                        reflected anything real. Read-only now, showing the
                        one deadline that actually matters: when the client
                        needs this on air (see formatAirDate in flowData.js).
                        Set on the client's own delivery step, not editable
                        by the team. */}
                    <div style={{ ...FIELD_LABEL, marginBottom: 4 }}>Live-datum (op de radio)</div>
                    {/* The client often only knows a month when filling in the
                        form, so the real first live date is fixed here by the
                        team once it is known. */}
                    <input
                      type="date"
                      aria-label="Eerste uitzenddatum"
                      value={selected.dateUnknown ? '' : (selected.airDate || '')}
                      onChange={(e) => handleMetaChange(selected.id, { airDate: e.target.value, dateUnknown: e.target.value ? false : selected.dateUnknown, airMonth: e.target.value ? '' : selected.airMonth })}
                      disabled={metaBusy}
                      style={{
                        width: '100%', border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 13,
                        background: '#FFFFFF', color: deliveryDeadlineMeta(selected, selected.status).color,
                        fontWeight: deliveryDeadlineMeta(selected, selected.status).overdue ? 700 : 400,
                      }}
                    />
                    <div style={{ fontSize: 11.5, color: '#6B675D', marginTop: 4, lineHeight: 1.4 }}>
                      {deliveryDeadlineMeta(selected, selected.status).overdue ? '⚠ Datum is verstreken. ' : ''}
                      {selected.dateUnknown ? 'Klant gaf: ' + formatAirDate(selected) + '. Vul hier de definitieve datum in zodra die bekend is.' : 'Alleen hier aan te passen door het team.'}
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid #ECE9DF' }}>
                  <div style={{ fontSize: 12, fontWeight: 500, color: '#5C5850', marginBottom: 8 }}>
                    Interne notities <span style={{ opacity: 0.7 }}>(niet zichtbaar voor de klant)</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 180, overflowY: 'auto', marginBottom: 10 }}>
                    {parseInternalNotes(selected).slice().reverse().map((n) => (
                      <div key={n.id} style={{ background: '#FFFFFF', border: '1px solid #ECE9DF', borderRadius: 8, padding: '8px 10px' }}>
                        {editingNoteId === n.id ? (
                          <div>
                            <textarea
                              autoFocus
                              value={editNoteDraft}
                              onChange={(e) => setEditNoteDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey && !editNoteBusy) {
                                  e.preventDefault();
                                  handleEditNote(selected.id, n.id);
                                } else if (e.key === 'Escape') {
                                  cancelEditNote();
                                }
                              }}
                              style={{ width: '100%', minHeight: 50, border: '1px solid #C9C5B9', borderRadius: 6, padding: '6px 8px', fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }}
                            />
                            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                              <button
                                type="button"
                                onClick={() => handleEditNote(selected.id, n.id)}
                                disabled={editNoteBusy || !editNoteDraft.trim()}
                                style={{
                                  border: 'none', borderRadius: 6, background: '#1D1D1D', color: '#FFFFFF', fontSize: 12, fontWeight: 600,
                                  padding: '5px 12px', cursor: editNoteBusy || !editNoteDraft.trim() ? 'not-allowed' : 'pointer', opacity: editNoteBusy || !editNoteDraft.trim() ? 0.6 : 1,
                                }}
                              >
                                Opslaan
                              </button>
                              <button
                                type="button"
                                onClick={cancelEditNote}
                                disabled={editNoteBusy}
                                style={{ border: '1px solid #C9C5B9', borderRadius: 6, background: '#FFFFFF', color: '#5C5850', fontSize: 12, fontWeight: 600, padding: '5px 12px', cursor: 'pointer' }}
                              >
                                Annuleren
                              </button>
                            </div>
                            {editNoteError && (
                              <div style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: '#C2513F' }}>
                                Opslaan is niet gelukt, probeer het opnieuw.
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            onClick={() => startEditNote(n)}
                            title="Klik om te bewerken"
                            style={{ cursor: 'pointer' }}
                          >
                            <div style={{ fontSize: 13, color: '#1D1D1D', lineHeight: 1.5 }}>{n.text}</div>
                            <div style={{ fontSize: 11, color: '#6B675D', marginTop: 4 }}>
                              {n.author || 'Team'} · {formatShortDateTime(n.createdAt)}{n.editedAt ? ' · bewerkt' : ''}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                    {parseInternalNotes(selected).length === 0 && (
                      <div style={{ fontSize: 12.5, color: '#6B675D' }}>Nog geen notities.</div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !noteBusy) handleAddNote(selected.id); }}
                      placeholder="Voeg een interne notitie toe…"
                      style={{ flex: 1, border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 13, background: '#FFFFFF' }}
                    />
                    <button
                      type="button"
                      onClick={() => handleAddNote(selected.id)}
                      disabled={noteBusy || !noteDraft.trim()}
                      style={{
                        border: 'none', borderRadius: 8, background: '#1D1D1D', color: '#FFFFFF', fontSize: 12.5, fontWeight: 600,
                        padding: '8px 16px', cursor: noteBusy || !noteDraft.trim() ? 'not-allowed' : 'pointer', opacity: noteBusy || !noteDraft.trim() ? 0.6 : 1,
                      }}
                    >
                      Toevoegen
                    </button>
                  </div>
                  {noteError && (
                    <div style={{ marginTop: 8, fontSize: 12, fontWeight: 600, color: '#C2513F' }}>
                      Opslaan is niet gelukt, probeer het opnieuw.
                    </div>
                  )}
                </div>
              </div>
            </div>
            )}

            {modalTab === 'script' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 24 }}>
              {!selected.submittedAt && (
                <div style={{ ...refCardStyle, fontSize: 13.5, color: '#6B675D' }}>
                  De klant heeft de brief nog niet verstuurd, dus er is nog geen script.
                </div>
              )}
              {!readOnly && selected.submittedAt && !selected.finalizedAt && (
                <ScriptDraftsPanel
                  brief={selected}
                  cardStyle={refCardStyle}
                  onMessage={openMessages}
                  onUpdated={(updated) => {
                    setRows((cur) => cur.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
                    setSelected((cur) => (cur && cur.id === updated.id ? { ...cur, ...updated } : cur));
                  }}
                />
              )}
              <ScriptAuditPanel
                brief={selected}
                cardStyle={refCardStyle}
                onMessage={openMessages}
                onUpdated={(updated) => {
                  setRows((cur) => cur.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
                  setSelected((cur) => (cur && cur.id === updated.id ? { ...cur, ...updated } : cur));
                }}
              />
              {!(selected.submittedAt && !selected.scriptsReleasedAt) && !(selected.scriptsReleasedAt && !selected.finalizedAt && !/script_chosen/.test(String(selected.eventLog || ''))) && !(selected.finalizedAt && scriptCheckState(selected)) && (() => {
                // Was missing the brief's variations entirely — the client
                // could always see them on their own overview page and in
                // the confirmation email, but the dashboard's Script card
                // only ever rendered the main hoofdspot script. Same
                // "what's different" diff-against-the-main-script treatment
                // as those client-facing views (see overview/page.js),
                // since a producer needs to see what makes each variation
                // different at a glance, not read the whole thing again.
                const mainText = selected.editedScript !== null && selected.editedScript !== undefined ? selected.editedScript : selected.generatedScript;
                const variationCount = variationsCountOf(selected);
                const variationScripts = parseVariationScripts(selected);
                const variationInfos = parseVariationInfo(selected);
                const finalState = selected.finalizedAt ? scriptCheckState(selected) : null;
                const isFinal = !!selected.finalizedAt;
                const title = isFinal
                  ? (finalState ? 'Script (nog niet definitief)' : 'Definitief script om te produceren')
                  : selected.scriptsReleasedAt && !selected.scriptApproved ? 'Script (huidige keuze van de klant)' : 'Script';
                const metaBits = [
                  (selected.hoofdspotLength || '20') + '″',
                  variationCount > 0 ? variationCount + (variationCount === 1 ? ' variatie' : ' variaties') : '',
                  isFinal && !finalState ? 'Akkoord van de klant op ' + formatShortDateTime(selected.finalizedAt) : '',
                ].filter(Boolean);
                return (
                  <div style={refCardStyle}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: '#1D1D1D' }}>{title}</div>
                        <div style={{ ...META_TEXT, marginTop: 2 }}>{metaBits.join(' · ')}</div>
                      </div>
                      {mainText && <CopyButton text={mainText} />}
                    </div>
                    {isFinal && finalState && (
                      <div style={{ marginBottom: 10 }}><Indicator tone="attention" icon="alert" label="Eerst controleren: de klant paste het script aan" /></div>
                    )}
                    <div style={mainText ? SCRIPT_BOX : { fontSize: 13.5, color: '#6B675D' }}>
                      {mainText || 'Nog geen script goedgekeurd.'}
                    </div>
                    {variationCount > 0 && (
                      <div style={{ marginTop: 18 }}>
                        <div style={{ ...META_TEXT, marginBottom: 8 }}>
                          Variaties volgen het hoofdscript: een wijziging in gedeelde tekst zit al in elke variatie.
                        </div>
                        <div style={{ borderTop: '1px solid #EEECE3' }}>
                          {Array.from({ length: variationCount }).map((_, idx) => {
                            const varText = variationScripts[idx] !== undefined ? variationScripts[idx] : mainText;
                            const tokens = diffWords(mainText || '', varText || '');
                            const changed = hasDiff(tokens);
                            const infoLabel = variationInfoLabelFull(variationInfos[idx]);
                            return (
                              <details key={idx} open={variationCount <= 2} style={{ borderBottom: '1px solid #EEECE3', padding: '10px 0' }}>
                                <summary style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, listStyle: 'revert' }}>
                                  <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600 }}>
                                    {variationCount > 1 ? `Variatie ${idx + 1}` : 'Variatie'}
                                    {infoLabel && <span style={{ fontWeight: 400, color: '#6B675D' }}> · {infoLabel}</span>}
                                  </span>
                                </summary>
                                {varText && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}><CopyButton text={varText} /></div>}
                                <div style={{ ...SCRIPT_BOX, marginTop: 6, fontSize: 14 }}>{varText || ''}</div>
                                {changed && (
                                  <details style={{ marginTop: 6 }}>
                                    <summary style={{ cursor: 'pointer', fontSize: 11.5, color: '#6B675D' }}>Wat verschilt met het hoofdscript</summary>
                                    <div style={{ fontSize: 13.5, lineHeight: 1.65, marginTop: 6, whiteSpace: 'pre-wrap', maxWidth: '72ch' }}>
                                      <DiffPreview tokens={tokens} />
                                    </div>
                                  </details>
                                )}
                              </details>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div style={{ marginTop: 12, ...META_TEXT, fontSize: 11.5 }}>
                      Wie wat wanneer wijzigde, staat in <button type="button" onClick={() => setModalTab('historie')} style={{ border: 'none', background: 'none', padding: 0, color: '#383209', textDecoration: 'underline', cursor: 'pointer', fontSize: 11.5 }}>Historie</button>.
                    </div>
                  </div>
                );
              })()}
              {!readOnly && selected.finalizedAt && !scriptCheckState(selected) && (
                <ScriptTagsPanel
                  brief={selected}
                  cardStyle={refCardStyle}
                  onUpdated={(updated) => {
                    setRows((cur) => cur.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
                    setSelected((cur) => (cur && cur.id === updated.id ? { ...cur, ...updated } : cur));
                  }}
                />
              )}

            </div>
            )}

            {modalTab === 'berichten' && !readOnly && (
            <div style={{ marginTop: 24 }}>
              <MessagesPanel
                brief={selected}
                onLockScript={() => { setModalTab('script'); if (modalBodyRef.current) modalBodyRef.current.scrollTo({ top: 0 }); }}
                cardStyle={refCardStyle}
                initialTopic={messageTopic}
                onUpdated={(updated) => {
                  setRows((cur) => cur.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
                  setSelected((cur) => (cur && cur.id === updated.id ? { ...cur, ...updated } : cur));
                }}
              />
            </div>
            )}

            {modalTab === 'historie' && !readOnly && (
            <div style={{ marginTop: 24 }}>
              <EmailStatusPanel briefId={selected.id} />
              <div style={{ height: 20 }} />
              <HistoryPanel brief={selected} cardStyle={refCardStyle} />
            </div>
            )}

            {modalTab === 'creatief' && (
              <div style={{ marginTop: 24 }}>{renderCreatief()}</div>
            )}
            </div>
          </div>
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        @media (max-width: 900px) {
          .tfa-stats-grid { grid-template-columns: repeat(3, 1fr) !important; }
        }
        @media (max-width: 560px) {
          .tfa-stats-grid { grid-template-columns: repeat(3, 1fr) !important; gap: 8px !important; }
          .tfa-stats-grid > * { padding: 10px 11px !important; }
          .tfa-stats-grid .tfa-stat-label { font-size: 11px !important; gap: 5px !important; }
          .tfa-stats-grid .tfa-stat-num { font-size: 22px !important; margin-top: 2px !important; }
        }
        .tfa-modal-grid > div:empty { display: none; }
        @media (max-width: 560px) {
          .tfa-modal-tabs { gap: 12px !important; }
          .tfa-modal-tab { font-size: 13px !important; }
        }
        @media (max-width: 420px) {
          .tfa-modal-tabs { -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); padding-right: 22px; }
        }
        .tfa-dash-table { font-variant-numeric: tabular-nums; }
        .tfa-dash-table select, .tfa-dash-table button, .tfa-dash-table input { font-family: inherit; }
        .tfa-dash-table thead th { background: #FFFFFF; border-bottom: 1px solid #EEECE3; }
        .tfa-dash-table tbody tr { border-bottom: 1px solid #F3F1EA; }
        .tfa-dash-table tbody tr:last-child { border-bottom: 0; }
        .tfa-dash-row { transition: background .12s ease; }
        .tfa-dash-row:hover { background: #FAF8F1; }
        .tfa-dash-row:focus-visible { outline: 2px solid #1D1D1D; outline-offset: -2px; }
        .tfa-status-quiet:hover:not(:disabled), .tfa-status-quiet:focus-visible { border-color: #DAD6C8 !important; background: #FFFFFF url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' fill='none' stroke='%231D1D1D' stroke-width='1.6'%3E%3Cpath d='M1 1l4 4 4-4'/%3E%3C/svg%3E") no-repeat right 7px center !important; }
        @media (hover: hover) {
          .tfa-dash-table .tfa-sel-col input { opacity: 0; transition: opacity .12s ease; }
          .tfa-dash-table:hover thead .tfa-sel-col input, .tfa-dash-table tr:hover .tfa-sel-col input, .tfa-dash-table .tfa-sel-col input:focus-visible, .tfa-dash-table .tfa-sel-col input:checked, .tfa-dash-table.tfa-has-sel .tfa-sel-col input { opacity: 1; }
        }

        .tfa-btn-glow { transition: filter .12s ease; }
        .tfa-btn-glow:hover { filter: brightness(1.08); }
        /* Summary tiles ("To-do", "Geleverd", ...) act as click-to-filter
           toggles, which wasn't obvious before — per Karim's note, this
           glow (on top of tileStyle's own active-state highlight above) is
           what signals "this is clickable" on hover, same gold-glow
           language used on the sidebar and the client-portal step rail. */
        .tfa-stat-tile:hover { box-shadow: 0 0 0 1px rgba(230,200,88,.5), 0 4px 18px rgba(230,200,88,.4) !important; border-color: #E6C858 !important; }
        .tfa-brief-ws { left: 240px; }
        @media (min-width: 901px) and (max-width: 1100px) { .tfa-brief-ws { left: 72px; } }
        @media (max-width: 900px) { .tfa-brief-ws { left: 0; } }
        .tfa-modal-tab[aria-selected="false"]:hover { color: #1D1D1D !important; }
        .tfa-pick-row:hover { background: #F6F4EC; }
        .tfa-ghost:hover:not(:disabled) { background: #ECE9DF !important; }
        .tfa-ghost:focus-visible, .tfa-nextlink:focus-visible { outline: 2px solid #1D1D1D; outline-offset: 2px; }
        .tfa-nextlink:hover { text-decoration-color: #1D1D1D !important; }
        .tfa-modal-tab:focus-visible, .tfa-stat-tile:focus-visible { outline: 2px solid #1D1D1D; outline-offset: 2px; }
        /* Sortable table headers — another spot that was clickable with no
           visual hint at all. */
        .tfa-info { position: relative; font-size: 14px; font-weight: 400; color: #6B675D; cursor: help; line-height: 1; }
        .tfa-info::after { content: attr(data-tip); position: absolute; left: 0; top: calc(100% + 6px); width: max-content; max-width: 260px; background: #1D1D1D; color: #FFFFFF; font-size: 12px; line-height: 1.45; padding: 7px 10px; border-radius: 6px; opacity: 0; pointer-events: none; transition: opacity .12s ease; z-index: 30; }
        .tfa-info:hover::after, .tfa-info:focus::after { opacity: 1; }
        /* "Herinner" shows when the row is hovered or focused (always on touch screens). */
        @media (hover: hover) { .tfa-row-remind { opacity: 0; transition: opacity .12s ease; } .tfa-dash-row:hover .tfa-row-remind, .tfa-dash-row:focus-within .tfa-row-remind, .tfa-row-remind:focus-visible { opacity: 1; } }
        .tfa-sortable-th { transition: color .12s ease, box-shadow .12s ease; cursor: pointer; }
        .tfa-sortable-th:hover { color: #1D1D1D; box-shadow: inset 0 -2px 0 rgba(230,200,88,.7); }
        @media (max-width: 640px) {
          .tfa-hide-sm { display: none; }
          .tfa-ws-title-row { flex-wrap: nowrap !important; gap: 8px !important; }
          .tfa-ws-title-row h2 { font-size: 21px !important; flex: 1 1 auto; }
          .tfa-ws-controls { flex: none; }
          .tfa-ws-primary { display: none !important; }
          .tfa-ws-primary-sm { display: block !important; }
          .tfa-prop-card { padding: 12px !important; }
          .tfa-dash-table { min-width: 620px !important; }
          .tfa-dash-table td, .tfa-dash-table th { padding: 10px 12px !important; }
          .tfa-dash-table td.tfa-first-col, .tfa-dash-table th.tfa-first-col { position: sticky; left: 0; z-index: 1; background: #FFFFFF; box-shadow: 1px 0 0 #EEECE3; }
          .tfa-dash-table th.tfa-first-col { background: #FFFFFF; }
          .tfa-dash-table tr:hover td.tfa-first-col { background: #FAF8F1 !important; }
        }
        @media (max-width: 560px) {
          .tfa-modal-grid { grid-template-columns: 1fr !important; }
        }
      ` }} />
    </div>
  );
}
