// What the client-facing (unauthenticated) API may return about a brief.
// A brief comes back from the database with TFA-internal fields on it; the
// public routes are reachable by anyone holding the brief's link, so those
// must never leave the server. Add any new internal-only field here.
const INTERNAL_FIELDS = { internalNotes: '[]', eventLog: '[]', scriptJob: '', scriptTags: '', extraVoices: '[]', messagesStaffReadAt: null, archivedAt: null, isTest: false, invoicedAt: null, invoicedBy: '',
  scriptLockedNote: '', variationsGeneratedAt: '', variationsMainSnapshot: '' };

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

export function toPublicBrief(brief) {
  if (!brief || typeof brief !== 'object') return brief;
  const hidden = !brief.scriptsReleasedAt && !brief.finalizedAt ? UNRELEASED_SCRIPT_FIELDS : null;
  const suggestionHidden = !brief.suggestionPushedAt ? HIDDEN_SUGGESTION : null;
  return {
    ...brief, ...(hidden || {}), ...(suggestionHidden || {}), ...INTERNAL_FIELDS,
    scriptChangeRounds: scriptChangeRoundsOf(brief),
    staffMessaged: staffMessagedOf(brief),
  };
}
