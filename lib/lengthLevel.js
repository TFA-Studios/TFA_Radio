// How a script's estimated reading time compares to the booked spot length.
// Strict: there is no tolerance. A script either fits the spot or it does not.
//   ok    fits (20" spot: up to 46 words)
//   long  too long (47 words or more): no more words may be added, and the
//         client cannot continue until it fits again
// ('check' is kept as a level for old callers but is never returned.)
export const CHECK_FACTOR = 1;
export const LONG_FACTOR = 1;

export function lengthLevel(seconds, target) {
  return seconds > target + 1e-6 ? 'long' : 'ok';
}

// True when an edit should be refused: the new text is too long AND it has
// more words than before. Removing or swapping words always works, so a
// client can always get back under the limit.
export function blocksEdit(oldWords, newWords, newSeconds, target) {
  return lengthLevel(newSeconds, target) === 'long' && newWords > oldWords;
}
