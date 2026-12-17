// Variations are written AFTER TFA checked the main proposals. These pure
// helpers decide, for the producer's screen and the release route, which of
// the proposals that will go to the client still lack variations, and which
// have a main text that changed after its variations were written.
import { variationsCountOf } from '../components/flowData.js';
import { isSending } from './scriptProposals.js';

export function variationsRequired(brief) {
  return !!(brief && brief.needsVariations) && variationsCountOf(brief) > 0;
}

export function hasVariations(entry, count) {
  let list = Array.isArray(entry && entry.variations) ? entry.variations : [];
  if (!list.length && entry && typeof entry.variation === 'string' && entry.variation.trim()) list = [entry.variation];
  return list.filter((v) => typeof v === 'string' && v.trim()).length >= count;
}

function snapshotOf(brief) {
  try {
    const parsed = brief && brief.variationsMainSnapshot ? JSON.parse(brief.variationsMainSnapshot) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) { return {}; }
}

// { required, count, missing: [ids], stale: [ids] } over the proposals that are going out.
export function variationsGate(brief, history) {
  const required = variationsRequired(brief);
  const out = { required, count: required ? variationsCountOf(brief) : 0, missing: [], stale: [] };
  if (!required) return out;
  const snap = snapshotOf(brief);
  (Array.isArray(history) ? history : []).filter((h) => isSending(h) && h.main && h.main.trim()).forEach((h) => {
    if (!hasVariations(h, out.count)) out.missing.push(h.id);
    else if (typeof snap[h.id] === 'string' && snap[h.id].trim() !== h.main.trim()) out.stale.push(h.id);
  });
  return out;
}
