import { parseJsonArray } from './jsonArray.js';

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

// Every voice used on a brief: the one the client chose plus any extra voices
// the team added. Used by the reports, which count by name (case-insensitive):
// an extra voice that is not in the library yet still counts, and once it is
// linked to an audio in the library under the same name it stays one entry.
export function voiceNamesOf(b) {
  const names = [];
  const seen = new Set();
  const add = (n) => {
    const name = String(n || '').trim();
    if (!name || seen.has(name.toLowerCase())) return;
    seen.add(name.toLowerCase());
    names.push(name);
  };
  if (b.selectedVoiceId || b.selectedVoiceLabel) add(b.selectedVoiceLabel || 'Onbekende stem');
  parseJsonArray(b.extraVoices).forEach((v) => add(v && v.name));
  return names;
}
