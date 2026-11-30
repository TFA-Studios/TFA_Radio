// "Voeg v4-tags toe": takes the client's locked final script (and its
// variations) and asks Claude to add ElevenLabs v4 audio tags in English,
// using the brief as context. The Dutch words are verified to be untouched
// (see scriptTagsCore.js); the result is stored separately and never replaces
// the approved script.
import { fetchWithTimeout } from './http';
import { describeAiError } from './aiErrors.js';
import { TONE_LABELS, parseTones, parseVariationInfo, variationInfoLabelFull, variationsCountOf, parseVariationScripts } from '../components/flowData';
import { buildTagPrompt, onlyTagsAdded, tagStats, TAG_DENSITIES } from './scriptTagsCore.js';

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const MODEL = process.env.ANTHROPIC_TAGS_MODEL || process.env.ANTHROPIC_MODEL || 'claude-sonnet-5';

// The final text exactly as the dashboard shows it.
export function finalScriptsOf(brief) {
  const main = brief.editedScript !== null && brief.editedScript !== undefined ? brief.editedScript : brief.generatedScript || '';
  const out = [{ label: 'Hoofdscript', text: String(main || '').trim() }];
  const n = variationsCountOf(brief);
  const vars = parseVariationScripts(brief);
  const infos = parseVariationInfo(brief);
  for (let i = 0; i < n; i++) {
    const text = String(vars[i] !== undefined ? vars[i] : main || '').trim();
    const info = variationInfoLabelFull(infos[i]);
    out.push({ label: (n > 1 ? 'Variatie ' + (i + 1) : 'Variatie') + (info ? ' (' + info + ')' : ''), text });
  }
  return out.filter((s) => s.text);
}

export function tagContextOf(brief) {
  const l = [];
  if (brief.companyName) l.push('- Bedrijf: ' + brief.companyName);
  if (brief.product) l.push('- Product/dienst: ' + brief.product);
  const tones = parseTones(brief);
  if (tones.length) l.push('- Gekozen toon: ' + tones.map((t) => TONE_LABELS[t]).join(' & '));
  if (brief.audience === 'b2b') l.push('- Doelgroep: bedrijven (B2B)' + (brief.decisionMaker ? ', beslisser: ' + brief.decisionMaker : ''));
  else if (brief.audience === 'b2c') l.push('- Doelgroep: consumenten' + (brief.audienceAgeInterests ? ', profiel: ' + brief.audienceAgeInterests : ''));
  else if (brief.audience === 'both') l.push('- Doelgroep: bedrijven en consumenten' + (brief.audienceAgeInterests ? ', consumentenprofiel: ' + brief.audienceAgeInterests : ''));
  if (brief.genderSplit && String(brief.genderSplit).trim()) l.push('- Verdeling man/vrouw in de doelgroep (zoals de klant het invulde): ' + String(brief.genderSplit).trim());
  l.push('- Spotlengte: ' + (brief.hoofdspotLength || '20') + ' seconden');
  const voice = [brief.selectedVoiceLabel, brief.voiceGender, brief.voiceAgeRange, (brief.voiceStyleTags || '').split(',').filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  if (voice) l.push('- Gekozen stem: ' + voice);
  if (brief.voiceNote) l.push('- Opmerking van de klant over de stem: ' + brief.voiceNote);
  if (brief.extraNote) l.push('- Productie-opmerking van de klant: ' + brief.extraNote);
  if (brief.mainMessage) l.push('- Kernboodschap: ' + brief.mainMessage);
  return l.join('\n');
}

async function callClaude(prompt, timeoutMs) {
  const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: 4096, messages: [{ role: 'user', content: prompt }] }),
  }, timeoutMs);
  if (!res.ok) throw new Error('Anthropic API error ' + res.status + ': ' + (await res.text().catch(() => '')).slice(0, 300));
  const data = await res.json();
  if (data.stop_reason === 'max_tokens') throw new Error('AI response was truncated by max_tokens');
  return (data.content || []).map((b) => b.text || '').join('');
}

function parseReply(text, count) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no JSON in reply');
  const parsed = JSON.parse(m[0]);
  if (!Array.isArray(parsed.scripts) || parsed.scripts.length !== count || parsed.scripts.some((s) => typeof s !== 'string')) throw new Error('wrong number of scripts in reply');
  return parsed.scripts.map((s) => s.trim());
}

// Returns { ok: true, data } or { ok: false, message }. Never throws.
export async function generateScriptTags(brief, { density = 'normaal', instruction = '' } = {}) {
  if (!ANTHROPIC_API_KEY) return { ok: false, message: 'Voor v4-tags is een Claude-sleutel (ANTHROPIC_API_KEY) nodig.' };
  const scripts = finalScriptsOf(brief);
  if (!scripts.length) return { ok: false, message: 'Er is geen definitief script om te taggen.' };
  const dens = TAG_DENSITIES.includes(density) ? density : 'normaal';
  const prompt = buildTagPrompt({ context: tagContextOf(brief), scripts, density: dens, instruction });
  let results = null;
  let lastProblem = '';
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const extra = attempt && lastProblem ? '\n\nLET OP: je vorige antwoord was afgekeurd (' + lastProblem + '). Behoud elk woord en leesteken van het script exact en voeg alleen tags toe tussen rechte haken.' : '';
      let texts;
      try {
        texts = parseReply(await callClaude(prompt + extra, 80000), scripts.length);
      } catch (err) {
        lastProblem = 'ongeldig antwoord';
        if (attempt === 1) throw err;
        continue;
      }
      const bad = scripts.findIndex((s, i) => !onlyTagsAdded(s.text, texts[i]));
      if (bad === -1) { results = texts; break; }
      lastProblem = 'de tekst van "' + scripts[bad].label + '" was veranderd';
    }
  } catch (err) {
    console.error('[scriptTags] failed:', err && err.message);
    return { ok: false, message: describeAiError('claude', err) };
  }
  if (!results) return { ok: false, message: 'De AI hield de tekst niet ongewijzigd (' + lastProblem + '). Er is niets opgeslagen; probeer het opnieuw.' };
  return {
    ok: true,
    data: {
      createdAt: new Date().toISOString(),
      density: dens,
      instruction: instruction.trim(),
      model: MODEL,
      items: scripts.map((s, i) => ({ label: s.label, source: s.text, tagged: results[i], ...tagStats(results[i]) })),
    },
  };
}
