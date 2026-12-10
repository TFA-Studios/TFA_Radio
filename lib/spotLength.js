// One source of truth for "how long does this script read". A 20-second spot
// holds 46 words: the old formula (51 words) let scripts through that came out
// rushed in the booth, because the voice needs air around the tagline and the
// legal text. Every length check in the app uses this file: the AI generator,
// the client's length bar and the dashboard.
// Real timed reads: 55 words = ~23.5s, 54 = 22s, 49 = 21s, i.e. 2.3 to 2.45 words
// per second. 2.3 keeps a deliberate safety buffer (numbers and web addresses
// are spoken slower than their word count suggests).
export const WORDS_PER_SECOND = 2.3;

// Reading time in seconds for a number of SYLLABLES (see syllableCountOf).
export function estimateSeconds(syllables) {
  return syllables / SYLLABLES_PER_SECOND;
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

// --- syllables ------------------------------------------------------------
// Reading time follows syllables much better than words: "vierhonderdvijftig"
// and "ja" are one word each but not the same amount of speech. Timed reads of
// real scripts came out at about 4.6 syllables per second (4.4 to 4.95 over
// four texts), against a spread of 23% when counting words. A 20" spot holds
// 92 syllables (30" = 138, 10" = 46).
export const SYLLABLES_PER_SECOND = 4.6;

export function targetSyllables(targetSeconds) {
  return Math.floor(targetSeconds * SYLLABLES_PER_SECOND + 1e-9);
}

// Dutch vowel groups: the two-letter vowels count as one sound.
function syllablesInWord(raw) {
  let w = String(raw).toLowerCase().replace(/[^a-zàáâäèéêëïíîöóôüúû]/g, '');
  if (!w) return 0;
  // No vowel at all (an abbreviation such as "pvt", "hr", "nl"): spoken letter by letter.
  if (!/[aeiouyàáâäèéêëïíîöóôüúû]/.test(w)) return w.length;
  w = w.replace(/ij/g, 'y').replace(/ie/g, 'i').replace(/ei/g, 'y').replace(/ui/g, 'u').replace(/ou/g, 'o')
    .replace(/eu/g, 'e').replace(/oe/g, 'u').replace(/au/g, 'o').replace(/aa/g, 'a').replace(/ee/g, 'e')
    .replace(/oo/g, 'o').replace(/uu/g, 'u');
  const groups = w.match(/[aeiouyàáâäèéêëïíîöóôüúû]+/g);
  return Math.max(groups ? groups.length : 1, 1);
}

export function syllableCountOf(text) {
  let t = stripBracketed(text);
  // A web address is spoken "naam punt nl".
  t = t.replace(/https?:\/\/|www\./gi, ' ').replace(/\.(nl|com|be|eu|org|net|de)\b/gi, ' punt $1 ');
  let total = 0;
  for (const tok of t.split(/[^A-Za-zÀ-ÿ0-9&]+/)) {
    if (!tok) continue;
    if (tok === '&') { total += 1; continue; }
    if (/^[0-9]+$/.test(tok)) { total += tok.length * 2; continue; }
    // Short all-capitals (TFA, BV, PVT) are spelled out letter by letter.
    if (/^[A-Z]{2,4}$/.test(tok)) { total += tok.length; continue; }
    total += syllablesInWord(tok);
  }
  return total;
}
