// "Voorstel aan klant": for clients TFA wants to give extra attention, staff can
// push a voice and music shortlist (and a demo link) before the script is
// approved. The client still chooses for themselves; this only puts TFA's
// picks on top, with a note. Stored on the brief, visible to the client only
// once it has been pushed (see lib/publicBrief.js).
export const MAX_SUGGESTED = 3;
export const DEMO_WITH = { 'stem-en-muziek': 'Stem en muziek', 'alleen-stem': 'Alleen stem' };

function parseIds(raw) {
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).slice(0, MAX_SUGGESTED) : [];
  } catch (e) { return []; }
}

export function suggestionOf(brief) {
  const b = brief || {};
  return {
    voices: parseIds(b.suggestedVoices),
    music: parseIds(b.suggestedMusic),
    note: typeof b.suggestionNote === 'string' ? b.suggestionNote : '',
    demoLink: typeof b.suggestionDemoLink === 'string' ? b.suggestionDemoLink : '',
    demoWith: DEMO_WITH[b.suggestionDemoWith] ? b.suggestionDemoWith : '',
    pushedAt: b.suggestionPushedAt || '',
  };
}

// Only plain https links, so a pasted value can never become a script link.
export function cleanDemoLink(raw) {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return '';
  try {
    const u = new URL(v);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch (e) { return null; }
}
