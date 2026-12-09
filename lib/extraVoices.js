// Extra voices on a brief: the client picks one main voice, but a spot with a
// conversation or background voices often uses more. Producers add those by
// name (staff only). A list is [{ id?, name }]; `id` links to a library voice
// so its audio can be played.
export const MAX_EXTRA_VOICES = 12;

export function normalizeExtraVoices(input, mainLabel = '') {
  const out = [];
  const seen = new Set();
  const main = String(mainLabel || '').trim().toLowerCase();
  for (const raw of Array.isArray(input) ? input : []) {
    const name = String(raw && raw.name != null ? raw.name : '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key) || key === main) continue;
    seen.add(key);
    const id = raw && typeof raw.id === 'string' ? raw.id.slice(0, 40) : '';
    out.push(id ? { id, name } : { name });
    if (out.length >= MAX_EXTRA_VOICES) break;
  }
  return out;
}
