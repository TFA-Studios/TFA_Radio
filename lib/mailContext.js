// Helpers for "mail the client with context": pick which pieces of feedback to
// take along, turn them into quoted lines, and build the links that open the
// mail in Outlook. Pure functions so they can be tested.
//
// Items: [{ id, label, at, text }] newest first. `label` is e.g. the round
// ("Map van 3 dec"), `at` an already formatted date ("3 dec 14:20", may be '').

// Quote a piece of text with "> " in front of every line.
export function quoteLines(text) {
  return String(text || '').replace(/\r\n/g, '\n').split('\n').map((l) => '> ' + l).join('\n');
}

// Plain text body: greeting, room to write, then the selected feedback quoted
// below, each with where and when it was said.
export function buildMailBody(items, { firstName = '' } = {}) {
  const lines = [];
  lines.push(firstName ? 'Hoi ' + firstName + ',' : 'Hoi,');
  lines.push('', '', '');
  if (items && items.length) {
    lines.push('Ter herinnering, dit schreef je eerder:', '');
    items.forEach((it, i) => {
      const head = [it.label, it.at].filter(Boolean).join(' · ');
      if (head) lines.push(head);
      lines.push(quoteLines(it.text));
      if (i < items.length - 1) lines.push('');
    });
  }
  return lines.join('\n');
}

function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// The same, as simple HTML for pasting into Outlook (a proper quote block).
export function buildMailHtml(items, { firstName = '' } = {}) {
  const parts = ['<p>' + esc(firstName ? 'Hoi ' + firstName + ',' : 'Hoi,') + '</p><p><br></p>'];
  if (items && items.length) {
    parts.push('<p>Ter herinnering, dit schreef je eerder:</p>');
    items.forEach((it) => {
      const head = [it.label, it.at].filter(Boolean).join(' · ');
      parts.push('<blockquote style="margin:0 0 12px 0;padding:2px 0 2px 12px;border-left:3px solid #C9C5B9;color:#4A473F">'
        + (head ? '<div style="font-size:12px;color:#767167;margin-bottom:2px">' + esc(head) + '</div>' : '')
        + '<div>' + esc(it.text).replace(/\n/g, '<br>') + '</div></blockquote>');
    });
  }
  return parts.join('');
}

// Outlook (and most mail apps) cut off very long mailto links, so past this
// length the body is left out and copied to the clipboard instead.
export const MAX_LINK_LENGTH = 1800;

function query(params) {
  return params.filter(([, v]) => v).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
}

// kind: 'mailto' (the default mail app, usually Outlook) or 'web' (Outlook on the web).
// Returns { url, bodyIncluded }.
export function buildMailLink(kind, { to, cc, subject, body }) {
  const make = (withBody) => {
    if (kind === 'web') {
      return 'https://outlook.office.com/mail/deeplink/compose?' + query([['to', to], ['cc', cc], ['subject', subject], ['body', withBody ? body : '']]);
    }
    // mailto wants the recipient list as-is (commas), not percent-encoded.
    const q = query([['cc', cc], ['subject', subject], ['body', withBody ? body : '']]);
    return 'mailto:' + (to || '') + (q ? '?' + q : '');
  };
  const full = make(true);
  if (full.length <= MAX_LINK_LENGTH) return { url: full, bodyIncluded: true };
  return { url: make(false), bodyIncluded: false };
}

// Presets for the picker.
export function presetIds(items, preset) {
  if (!items || !items.length) return [];
  if (preset === 'none') return [];
  if (preset === 'all') return items.map((i) => i.id);
  if (preset === 'latest') return [items[0].id];
  if (preset === 'latest_round') return items.filter((i) => i.group === items[0].group).map((i) => i.id);
  return [];
}
