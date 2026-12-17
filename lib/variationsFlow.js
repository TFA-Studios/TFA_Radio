// Variations are written AFTER the client chose a main script. These pure
// helpers say where a brief is in that flow, for the client's pages, the
// producer's screens and the status line.
import { variationsCountOf } from '../components/flowData.js';

export function variationsRequiredFor(brief) {
  return !!(brief && brief.needsVariations) && variationsCountOf(brief) > 0;
}

// The history entry the client chose: the one selectScriptVersion copied onto
// the brief's live fields (same createdAt as scriptGeneratedAt).
export function chosenEntryOf(brief) {
  let h = brief && brief.scriptHistory;
  if (typeof h === 'string') { try { h = JSON.parse(h); } catch (e) { h = []; } }
  if (!Array.isArray(h)) h = [];
  if (!h.length) return null;
  return h.find((e) => e && e.createdAt && e.createdAt === brief.scriptGeneratedAt) || h[0];
}

function entryHasVariations(entry, count) {
  if (!entry) return false;
  let list = Array.isArray(entry.variations) ? entry.variations : [];
  if (!list.length && typeof entry.variation === 'string' && entry.variation.trim()) list = [entry.variation];
  return list.filter((v) => typeof v === 'string' && v.trim()).length >= Math.max(1, count);
}

// 'none'     variations are not part of this brief
// 'legacy'   released with variations already written: shown as they always were
// 'choosing' released, the client has not approved a main script yet
// 'make'     main approved, TFA still has to write the variations
// 'review'   written, TFA has not released them to the client yet
// 'released' the client can see and approve them
export function variationsPhaseOf(brief) {
  if (!variationsRequiredFor(brief)) return 'none';
  if (!brief.scriptsReleasedAt) return brief.finalizedAt ? 'legacy' : 'drafting';
  if (brief.variationsAfterChoice !== '1') return 'legacy';
  if (brief.variationsReleasedAt || brief.finalizedAt) return 'released';
  if (!brief.scriptApproved) return 'choosing';
  return entryHasVariations(chosenEntryOf(brief), variationsCountOf(brief)) ? 'review' : 'make';
}

// While these phases last the client must not see variations, and cannot get
// past the script step to the later steps.
export function variationsHiddenFromClient(brief) {
  return ['choosing', 'make', 'review'].includes(variationsPhaseOf(brief));
}

// The client approved the main and now waits for TFA.
export function clientWaitsForVariations(brief) {
  return ['make', 'review'].includes(variationsPhaseOf(brief));
}
