// One source of truth for "how long does this script read". A 20-second spot
// holds 46 words: the old formula (51 words) let scripts through that came out
// rushed in the booth, because the voice needs air around the tagline and the
// legal text. Every length check in the app uses this file: the AI generator,
// the client's length bar and the dashboard.
// Real timed reads: 55 words = ~23.5s, 54 = 22s, 49 = 21s, i.e. 2.3 to 2.45 words
// per second. 2.3 keeps a deliberate safety buffer (numbers and web addresses
// are spoken slower than their word count suggests).
export const WORDS_PER_SECOND = 2.3;

export function estimateSeconds(words) {
  return words / WORDS_PER_SECOND;
}
// The most words that still fit the spot (20" = 46, 30" = 69, 10" = 23).
export function targetWordCount(targetSeconds) {
  return Math.floor(targetSeconds * WORDS_PER_SECOND + 1e-9);
}
// Text between brackets is direction for the voice (tags such as [warmly] or
// [excited, fast], or notes in (...)), not spoken words, so it never counts:
// [square], (round), {curly} and <angle> brackets, in the original script and
// in scripts with the ElevenLabs v4 tags alike. An opening bracket that is
// never closed is left alone, so a stray "[" cannot hide the rest of the text.
export function stripBracketed(text) {
  return String(text || '').replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|<[^>]*>/g, ' ');
}
export function wordCountOf(text) {
  const t = stripBracketed(text).trim();
  return t ? t.split(/\s+/).length : 0;
}
