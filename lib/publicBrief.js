import { variationsPhaseOf, variationsHiddenFromClient } from './variationsFlow.js';
// What the client-facing (unauthenticated) API may return about a brief.
// A brief comes back from the database with TFA-internal fields on it; the
// public routes are reachable by anyone holding the brief's link, so those
// must never leave the server. Add any new internal-only field here.
const INTERNAL_FIELDS = { internalNotes: '[]', eventLog: '[]', scriptJob: '', scriptTags: '', extraVoices: '[]', messagesStaffReadAt: null, archivedAt: null, isTest: false, invoicedAt: null, invoicedBy: '',
  scriptLockedNote: '', variationsGeneratedAt: '', variationsMainSnapshot: '', variationsAfterChoice: '', counterDraft: '' };

// The voice/music suggestion is only visible once TFA pushed it to the client.
const HIDDEN_SUGGESTION = { suggestedVoices: '[]', suggestedMusic: '[]', suggestionNote: '', suggestionDemoLink: '', suggestionDemoWith: '', suggestionPushedAt: '' };

function safeArray(text) {
  try { const v = JSON.parse(text || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}

// How many times the client asked for a change to the script ("Dit moet anders").
// Derived on the server from the history so the client page can decide when the
// Berichten card shows, without ever receiving the internal event log.
export function scriptChangeRoundsOf(brief) {
  return safeArray(brief && brief.eventLog).filter((e) => e && e.type === 'no_fit').length;
}
export function staffMessagedOf(brief) {
  return safeArray(brief && brief.messages).some((m) => m && m.from === 'tfa');
}

// Drafts are the producer's work in progress: until they are released (or the
// client has already finalized, for older briefs) the client must not get the
// texts, including drafts the producer decides not to send at all.
const UNRELEASED_SCRIPT_FIELDS = { scriptHistory: '[]', generatedScript: '', generatedVarScript: '', variationScripts: '', scriptSource: '' };

// While TFA still has to write or check the variations (client chose a main
// script first), the client gets no variation text at all, not even in the
// history of the proposals.
function stripVariations(brief) {
  let history = [];
  try { history = JSON.parse(brief.scriptHistory || '[]'); } catch (e) { history = []; }
  if (Array.isArray(history)) history = history.map((h) => (h && typeof h === 'object' ? { ...h, variations: [], variation: '' } : h));
  return { scriptHistory: JSON.stringify(history), generatedVarScript: '', variationScripts: '[]' };
}

export function toPublicBrief(brief) {
  if (!brief || typeof brief !== 'object') return brief;
  const phase = variationsPhaseOf(brief);
  const varHidden = variationsHiddenFromClient(brief) ? stripVariations(brief) : null;
  const hidden = !brief.scriptsReleasedAt && !brief.finalizedAt ? UNRELEASED_SCRIPT_FIELDS : null;
  const suggestionHidden = !brief.suggestionPushedAt ? HIDDEN_SUGGESTION : null;
  return {
    ...brief, ...(varHidden || {}), ...(hidden || {}), ...(suggestionHidden || {}), ...INTERNAL_FIELDS,
    variationsPhase: phase,
    scriptChangeRounds: scriptChangeRoundsOf(brief),
    staffMessaged: staffMessagedOf(brief),
  };
}
