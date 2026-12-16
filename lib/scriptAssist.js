// What the AI gets to see when a producer asks for a draft "from the client's
// feedback". Pure functions. The client's own words are quoted, never rewritten,
// and the draft is only ever put in a text box for a producer to read and edit.
import { messagesOf } from './messages.js';

const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// Everything the client told us about the script, newest last: the reply to our
// counter proposal or the "none fit" message, then their messages in SpotFlow
// (including feedback we logged on their behalf).
export function clientScriptFeedback(brief, { limit = 5 } = {}) {
  const out = [];
  if (brief && brief.scriptAuditReply && String(brief.scriptAuditReply).trim()) {
    out.push({ source: 'reply', label: brief.scriptAuditStatus === 'nofit' ? 'Klant: geen voorstel past' : 'Klant reageerde op ons tegenvoorstel', text: String(brief.scriptAuditReply).trim(), at: brief.scriptAuditedAt || '' });
  }
  for (const m of messagesOf(brief)) {
    if (m.from !== 'klant') continue;
    if (m.topic && m.topic !== 'script' && m.topic !== 'algemeen') continue;
    out.push({ label: 'Klant' + (m.via ? ' (via ' + m.via + ')' : ''), text: m.text, at: m.at });
  }
  return out.slice(-limit);
}

// The instruction text sent along with the draft request (the generator caps it at 1000 characters).
export function buildAssistComment(items, extra) {
  const lines = ['Verwerk deze feedback van de klant in het script. Behoud wat de klant goed vond, houd tagline en juridische tekst intact en maak het script niet langer.'];
  items.forEach((it) => lines.push('Klant: "' + clip(it.text, 380) + '"'));
  const e = clip(extra, 200);
  if (e) lines.push('Extra aanwijzing van TFA: ' + e);
  let out = lines.join('\n');
  if (out.length > 990) out = out.slice(0, 989) + '…';
  return out;
}
