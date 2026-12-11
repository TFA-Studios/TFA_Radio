// Pure input rules for the partner newsletters: what may be saved and how it is
// cleaned. No imports, so the browser, the API routes and the tests share it.

export const LANGUAGES = [['nl', 'Nederlands'], ['en', 'Engels']];
export const LIMITS = { name: 120, email: 200, voiceId: 80, instructions: 4000, title: 200, url: 1000, sourceText: 40000, note: 2000 };

const text = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

// Only real web links are stored, so a link can never run script when clicked.
export function safeUrl(value) {
  const s = text(value, LIMITS.url);
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch (e) { return ''; }
}

export function countWords(value) {
  return String(value || '').split(/\s+/).filter(Boolean).length;
}

// One per line: "name = how to say it".
export function parsePronunciations(value) {
  return String(value || '').split('\n').map((line) => {
    const i = line.indexOf('=');
    if (i < 0) return null;
    const word = line.slice(0, i).trim().slice(0, 100);
    const say = line.slice(i + 1).trim().slice(0, 150);
    return word && say ? { word, say } : null;
  }).filter(Boolean).slice(0, 300);
}
export function formatPronunciations(list) {
  return (list || []).map((p) => `${p.word} = ${p.say}`).join('\n');
}

const words = (v, fallback) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(5000, Math.max(50, n)) : fallback;
};

// Each returns database columns, only for the keys that were sent.
export function partnerColumns(body) {
  const out = {};
  if (has(body, 'name')) out.name = text(body.name, LIMITS.name);
  if (has(body, 'language')) out.language = LANGUAGES.some(([k]) => k === body.language) ? body.language : 'nl';
  if (has(body, 'contactEmail')) out.contact_email = text(body.contactEmail, LIMITS.email);
  if (has(body, 'voiceId')) out.voice_id = text(body.voiceId, LIMITS.voiceId);
  if (has(body, 'pronunciations')) out.pronunciations = JSON.stringify(parsePronunciations(body.pronunciations));
  if (has(body, 'scriptInstructions')) out.script_instructions = text(body.scriptInstructions, LIMITS.instructions);
  if (has(body, 'minWords')) out.min_words = words(body.minWords, 400);
  if (has(body, 'maxWords')) out.max_words = words(body.maxWords, 550);
  if (out.min_words !== undefined && out.max_words !== undefined && out.max_words < out.min_words) out.max_words = out.min_words;
  if (has(body, 'approvalRequired')) out.approval_required = body.approvalRequired === true;
  if (has(body, 'active')) out.active = body.active === true;
  return out;
}

export function editionColumns(body) {
  const out = {};
  if (has(body, 'title')) out.title = text(body.title, LIMITS.title);
  if (has(body, 'publishDate')) out.publish_date = /^\d{4}-\d{2}-\d{2}$/.test(body.publishDate) ? body.publishDate : '';
  return out;
}

export function storyColumns(body) {
  const out = {};
  if (has(body, 'title')) out.title = text(body.title, LIMITS.title);
  if (has(body, 'url')) out.url = safeUrl(body.url);
  if (has(body, 'sourceText')) out.source_text = text(body.sourceText, LIMITS.sourceText);
  if (has(body, 'partnerNote')) out.partner_note = text(body.partnerNote, LIMITS.note);
  if (has(body, 'isLead')) out.is_lead = body.isLead === true;
  return out;
}
