// An AI draft of the script that takes the client's feedback into account.
// Written for a producer to read and edit: it is only ever put in a text box,
// never saved as the script and never sent to the client.
//
// It is started automatically the moment the client's feedback arrives
// (autoCounterDraft), so it is already waiting when the producer opens the
// brief, and the producer can still ask for a fresh one with an extra hint
// (the script-assist route). The result is kept on the brief in the staff-only
// field `counterDraft` = { status: 'running'|'ready'|'failed', key, text?, message?, at }.
import { getBrief, saveStaffFields, logBriefEvent } from './db';
import { generateScript, aiEnabled } from './scriptgen';
import { clientScriptFeedback, buildAssistComment } from './scriptAssist';
import { mainNowOf, feedbackKeyOf } from './counterDraftState.js';

export { mainNowOf, feedbackKeyOf, counterDraftOf } from './counterDraftState.js';

// Writes the draft. { ok, text, usedFeedback } or { ok:false, status, error, message }.
export async function writeCounterDraft(brief, extra = '') {
  if (!aiEnabled) return { ok: false, status: 503, error: 'ai_off', message: 'De AI is niet ingesteld, dus er kan geen concept geschreven worden.' };
  const items = clientScriptFeedback(brief);
  if (!items.length && !extra) return { ok: false, status: 400, error: 'no_feedback', message: 'Er is nog geen feedback van de klant in SpotFlow. Voeg die toe in het tabblad Berichten, of schrijf zelf een aanwijzing.' };
  const mainNow = mainNowOf(brief);
  if (!String(mainNow).trim()) return { ok: false, status: 400, error: 'no_script', message: 'Er is nog geen script om aan te passen.' };
  const sources = [];
  if (brief.generatedScript && brief.generatedScript.trim() && brief.generatedScript.trim() !== String(mainNow).trim()) {
    sources.push({ label: 'Wat wij de klant eerder stuurden', main: brief.generatedScript });
  }
  const r = await generateScript(brief, { comment: buildAssistComment(items, extra), current: mainNow, sources, timeoutMs: 90000 });
  if (!r || r.source === 'error' || r.source === 'none' || !r.main || !String(r.main).trim()) {
    return { ok: false, status: 502, error: 'failed', message: (r && r.error) || 'Het is niet gelukt om een concept te schrijven. Probeer het nog eens.' };
  }
  return { ok: true, text: String(r.main).trim(), usedFeedback: items.length };
}

// Background: called right after the client's feedback was saved. Never throws.
export async function autoCounterDraft(id) {
  try {
    const brief = await getBrief(id);
    if (!brief || !brief.scriptsReleasedAt || !aiEnabled) return;
    if (!clientScriptFeedback(brief).length) return;
    const key = feedbackKeyOf(brief);
    await saveStaffFields(id, { counterDraft: JSON.stringify({ status: 'running', key, at: new Date().toISOString() }) });
    const r = await writeCounterDraft(brief);
    const at = new Date().toISOString();
    if (r.ok) {
      await saveStaffFields(id, { counterDraft: JSON.stringify({ status: 'ready', key, text: r.text, at }) });
      await logBriefEvent(id, { actor: 'tfa', type: 'script_assist_auto', text: 'Concept automatisch geschreven op basis van klantfeedback' });
    } else {
      await saveStaffFields(id, { counterDraft: JSON.stringify({ status: 'failed', key, message: r.message, at }) });
    }
  } catch (err) {
    console.error('[counterDraft] failed:', err && err.message);
    try { await saveStaffFields(id, { counterDraft: JSON.stringify({ status: 'failed', key: '', message: 'Het concept kon niet automatisch geschreven worden.', at: new Date().toISOString() }) }); } catch (e) {}
  }
}
