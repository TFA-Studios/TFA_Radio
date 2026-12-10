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

// Numbers are spoken as Dutch words: "40.000" is "veertigduizend" (4), the year
// 1984 "negentien vierentachtig" (7), not one syllable per digit.
const ONES = ['nul', 'een', 'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf', 'dertien', 'veertien', 'vijftien', 'zestien', 'zeventien', 'achttien', 'negentien'];
const TENS = ['', '', 'twintig', 'dertig', 'veertig', 'vijftig', 'zestig', 'zeventig', 'tachtig', 'negentig'];
function numberSyllables(n, asYear = false) {
  if (n < 20) return syllablesInWord(ONES[n]);
  if (n < 100) { const o = n % 10; return (o ? syllablesInWord(ONES[o]) + 1 : 0) + syllablesInWord(TENS[Math.floor(n / 10)]); }
  // A year is said in two halves: 1784 "zeventien vierentachtig", 2026 "twintig zesentwintig".
  if (asYear && n >= 1100 && n <= 2099 && !(n >= 2000 && n <= 2009)) {
    const r = n % 100, h = Math.floor(n / 100);
    return r ? numberSyllables(h) + numberSyllables(r) : numberSyllables(h) + 2; // 1900 "negentienhonderd"
  }
  if (n < 1000) { const h = Math.floor(n / 100), r = n % 100; return (h > 1 ? numberSyllables(h) : 0) + 2 + (r ? numberSyllables(r) : 0); }
  if (n < 1e6) { const th = Math.floor(n / 1000), r = n % 1000; return (th > 1 ? numberSyllables(th) : 0) + 2 + (r ? numberSyllables(r) : 0); }
  if (n < 1e9) { const m = Math.floor(n / 1e6), r = n % 1e6; return numberSyllables(m) + 2 + (r ? numberSyllables(r) : 0); }
  return String(n).length * 2;
}
// Replaces every number in the text by its spoken syllable count (as "x" marks
// that are counted later), so digits never get counted one by one.
function numbersToMarks(t) {
  return t.replace(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g, (m, offset, whole) => {
    const [intPart, frac] = m.replace(/\./g, '').split(',');
    const n = parseInt(intPart, 10);
    const grouped = /\./.test(m);
    // Amounts are not years: "1500 euro" is "vijftienhonderd", not "vijftien nul nul".
    const before = whole.slice(Math.max(0, offset - 3), offset);
    const after = whole.slice(offset + m.length, offset + m.length + 9);
    const isAmount = /[€$]\s*$/.test(before) || /^\s*(euro|eur\b|€|procent|%|korting|stuks|keer)/i.test(after);
    let syl = Number.isFinite(n) ? numberSyllables(n, !grouped && !frac && !isAmount) : m.length * 2;
    if (frac) syl += 2 + numberSyllables(parseInt(frac, 10) || 0); // "komma" + the decimals
    return ' ' + 'ja '.repeat(Math.min(syl, 40)); // "ja" is one syllable each
  });
}

export function syllableCountOf(text) {
  let t = numbersToMarks(stripBracketed(text));
  // A web address is spoken "naam punt nl".
  t = t.replace(/https?:\/\/|www\./gi, ' ').replace(/\.(nl|com|be|eu|org|net|de)\b/gi, ' punt $1 ');
  let total = 0;
  for (const tok of t.split(/[^A-Za-zÀ-ÿ0-9&]+/)) {
    if (!tok) continue;
    if (tok === '&') { total += 1; continue; }
    // Short all-capitals (TFA, BV, PVT) are spelled out letter by letter.
    if (/^[A-Z]{2,4}$/.test(tok)) { total += tok.length; continue; }
    total += syllablesInWord(tok);
  }
  return total;
}
