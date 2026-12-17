// Pure helpers for the AI draft made from the client's feedback (see
// lib/counterDraft.js, which writes it). Safe to import in the browser.
import { clientScriptFeedback } from './scriptAssist.js';

export function mainNowOf(brief) {
  return brief.editedScript !== null && brief.editedScript !== undefined && brief.editedScript !== '' ? brief.editedScript : brief.generatedScript || '';
}

// Identifies "this feedback on this script", so an old draft is never shown for newer feedback.
export function feedbackKeyOf(brief) {
  const items = clientScriptFeedback(brief);
  const src = JSON.stringify([items.map((i) => i.text), String(mainNowOf(brief)).trim()]);
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h << 5) + h + src.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

// { status: 'running'|'ready'|'failed', text?, message?, at, current } or null.
// `current` is false when newer feedback arrived after the draft was written.
export function counterDraftOf(brief) {
  try {
    const d = brief && brief.counterDraft ? JSON.parse(brief.counterDraft) : null;
    if (!d || typeof d !== 'object' || !d.status) return null;
    return { ...d, current: d.key === feedbackKeyOf(brief) };
  } catch (e) { return null; }
}
