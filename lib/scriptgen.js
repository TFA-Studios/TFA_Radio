// Turns a brief into a radio script. Three AI providers are tried in this
// order, each configured by its own env var:
//
//  1. Claude (paid API): sends the structured brief to Claude and asks for
//     a natural, well-paced Dutch radio script. Runs when ANTHROPIC_API_KEY
//     is set.
//  2. Gemini (free API): same prompt, sent to Google's Gemini API instead.
//     Runs when ANTHROPIC_API_KEY is NOT set but GEMINI_API_KEY is. Get a
//     key at https://aistudio.google.com/apikey (double-check current
//     free-tier terms there, since they do change over time).
//  3. Ollama (free, self-hosted): sends the same brief to a locally-running
//     open model via Ollama (https://ollama.com). Runs when neither of the
//     above is set but OLLAMA_MODEL is. Only actually reachable if
//     OLLAMA_HOST points at a real, always-on Ollama server you host and
//     expose yourself — "localhost" resolves to wherever this code is
//     running, which on Vercel is NOT your own machine.
//
// If a provider is configured but the call fails (bad key, no credit,
// network hiccup, ...), that is now a hard failure, not a silent
// downgrade: the client sees an explicit "service unavailable" message
// with a short debug id (also logged server-side) instead of quietly
// getting a lower-quality deterministic script with no indication
// anything went wrong. The deterministic template is used ONLY when no AI
// provider is configured at all — useful for local dev/testing without
// any key, never as a hidden fallback in production once a key IS set.
//
// Whichever path runs, the result is one of:
//   { main, variation, source: 'ai' | 'template' | 'none' }
//   { main: '', variation: '', source: 'error', error, debugId }
// Ported near-verbatim from the original Express app's scriptgen.js — only
// require/module.exports were switched to ESM import/export.

import { describeAiError, isFatalAiError } from './aiErrors.js';
import { getLivePromptIntro, DEFAULT_PROMPT_INTRO } from './promptVersions';
import { fetchWithTimeout } from './http';
import { TONE_LABELS, parseTones, parseVariationInfo, variationsCountOf, variationInfoLabelFull, describeGenderSplit } from '../components/flowData';

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
// "-latest" alias: Google hot-swaps this to whatever the newest Flash
// release is, so it never needs bumping by hand as models are retired.
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';

const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || '';

// --- timing model -----------------------------------------------------
//
// Shared by the generator (to size a script to its target length) and every
// page that shows a live "estimated seconds" bar (the script step here, and
// Main.dc.html in the design canvas — keep all three in sync). Calibrated
// against an actual read-aloud timing test: the old formula (words + a
// flat 10-word "pause" pad, all over 2.7 wds/sec) was overestimating a
// ~16s real read as 18-19s. A flat word-pad skews short scripts far more
// than long ones, so it's replaced with a proportional pause allowance.
import { estimateSeconds, targetWordCount, wordCountOf, syllableCountOf, targetSyllables } from './spotLength.js';
export { estimateSeconds, targetWordCount, targetSyllables };

// --- template fallback ----------------------------------------------------

function wordCount(s) {
  return wordCountOf((s || '').toString());
}
function clean(s) {
  return (s || '').toString().trim().replace(/[.!?]+$/, '');
}
function sentence(s) {
  const c = clean(s);
  if (!c) return '';
  return c.charAt(0).toUpperCase() + c.slice(1) + '.';
}
function lower1(s) {
  const c = clean(s);
  if (!c) return '';
  return c.charAt(0).toLowerCase() + c.slice(1);
}
function upper1(s) {
  const c = clean(s);
  if (!c) return '';
  return c.charAt(0).toUpperCase() + c.slice(1);
}
// Slogans are intentional brand copy (custom capitalization/punctuation) —
// this only trims and ensures a trailing full stop, it never re-cases them.
function sloganSentence(s) {
  const c = (s || '').toString().trim();
  if (!c) return '';
  return /[.!?]$/.test(c) ? c : c + '.';
}
function audiencePhrase(brief) {
  if (brief.audience === 'b2b' && brief.decisionMaker) return clean(brief.decisionMaker);
  if (brief.audience === 'b2c' && brief.audienceAgeInterests) return clean(brief.audienceAgeInterests);
  if (brief.audience === 'both') {
    if (brief.audienceAgeInterests) return clean(brief.audienceAgeInterests);
    if (brief.decisionMaker) return clean(brief.decisionMaker);
  }
  return '';
}

// --- tone of voice anchor -----------------------------------------------
//
// The client picks up to 2 tone words on the brief step (brief.toneOfVoice,
// stored as a JSON array of ids, same pattern as selectedTracks). It anchors
// BOTH generation paths:
//  - the AI prompt (buildPrompt below) gets an explicit "Toon" instruction
//    line built from the chosen labels, so Claude/Ollama's word choice and
//    register actually follow the pick;
//  - the template fallback (buildMainSentences) approximates the same
//    effect with punctuation and connector-word shifts, so a client never
//    sees an unstyled script just because no AI provider is configured.
// TONE_LABELS itself now lives in components/flowData.js (imported above) —
// it used to be duplicated independently in this file, in lib/email.js and
// in lib/reports.js, which meant a new tone added on the client-facing brief
// form was invisible to the AI prompt unless someone remembered to copy it
// into three other places by hand. One source of truth now; see the comment
// there for the full list of consumers.
const EMPHATIC_TONES = ['energiek', 'urgent', 'speels', 'gedurfd', 'droogkomisch'];
const RESTRAINED_TONES = ['rustig', 'zakelijk', 'premium', 'betrouwbaar', 'oprecht'];

// A concrete, one-line stylistic directive per tone — the actual mechanism
// that makes the client's pick reshape the WHOLE script (word choice,
// rhythm, humor level), instead of the tone only ever showing up as a bare
// label the model is free to interpret however it likes (which in practice
// meant almost every script defaulted to the same safe "nieuwsradio"
// register regardless of what was picked). Each entry is written as a direct
// instruction to the model, in Dutch, so it can be dropped straight into the
// prompt. Keep every instruction compatible with "natuurlijke spreektaal,
// geen overdrijving" — even the most stylized tones (droogkomisch, gedurfd)
// must still read as a professional, broadcastable commercial, never as a
// parody or an actual joke at the brand's expense.
const TONE_GUIDE = {
  energiek: 'Kort, krachtige zinnen met veel voorwaartse energie: actieve werkwoorden, weinig bijzinnen, een tempo dat opbouwt naar de call-to-action.',
  rustig: 'Lange(re), rustig uitlopende zinnen zonder haast: geef de luisteraar de tijd, vermijd uitroeptekens en opzwepend taalgebruik.',
  warm: 'Persoonlijke, uitnodigende taal: spreek de luisteraar direct aan ("jij", "je"), gebruik zachte, menselijke woorden in plaats van zakelijke termen.',
  zakelijk: 'Feitelijk en to-the-point: concrete voordelen zonder overdrijving, geen emotionele opsmuk, geen uitroeptekens.',
  urgent: 'Nadruk op tijdsdruk en actie: korte, dwingende zinnen ("nu", "vandaag nog", "op is op"), bouw merkbaar op naar de call-to-action.',
  premium: 'Ingetogen en subtiel: nooit hard verkopen, laat kwaliteit spreken via woordkeuze (bijv. "vakmanschap", "verfijnd") in plaats van superlatieven, geen uitroeptekens.',
  speels: 'Licht en luchtig: losse, informele zinsbouw, mag best een kleine knipoog bevatten, maar blijft functioneel (verkoopt nog steeds iets).',
  grappig: 'Een duidelijke, vriendelijke grap of pointe ergens in het script. Humor die uitnodigt om mee te lachen, nooit ten koste van de klant of het merk.',
  betrouwbaar: 'Nuchtere, geruststellende taal: bewijs en garanties ("al jaren", "gecertificeerd") zwaarder laten wegen dan gevoel, rustige, volwassen toon.',
  gedurfd: 'Zelfverzekerde, directe taal die durft af te wijken van de standaard reclametoon: kort, stellig, een tikje brutaal, maar nooit onbeleefd naar de luisteraar.',
  inspirerend: 'Taal die een groter perspectief schetst dan alleen het product, namelijk wat het mogelijk maakt voor de luisteraar, bouwend naar een motiverende afsluiting.',
  nostalgisch: 'Warme, herinnering-oproepende woordkeuze ("al sinds", "die vertrouwde", "zoals vroeger"): een gevoel van tijd en traditie, zonder gedateerd te klinken.',
  droogkomisch: 'Drooghumoristisch en licht sarcastisch, maar altijd professioneel: een understatement of een ironische zijopmerking over een herkenbaar, alledaags ongemak (nooit over de klant, het merk of de luisteraar zelf), gevolgd door een serieuze, geloofwaardige boodschap. Dit is humor als stijlmiddel, geen grap om de grap; de commercial moet na het lachje nog steeds overkomen als een serieus, professioneel merk.',
  vriendelijk: 'Toegankelijke, laagdrempelige spreektaal: alsof een sympathieke medewerker het uitlegt, geen jargon, geen afstandelijke formuleringen.',
  oprecht: 'Eerlijke, ongepolijste taal zonder marketingclichés: benoem het probleem of de behoefte net zo direct als de oplossing, alsof het merk het rechtstreeks tegen één luisteraar zegt.',
};
function toneGuideLines(toneKeys) {
  return toneKeys.filter((t) => TONE_GUIDE[t]).map((t) => '  • ' + TONE_LABELS[t] + ': ' + TONE_GUIDE[t]);
}
function toneSentence(s, punct) {
  const c = clean(s);
  if (!c) return '';
  return c.charAt(0).toUpperCase() + c.slice(1) + (punct || '.');
}

// Weaves the brief's fields into a small number of flowing sentences —
// hook, reason to believe, offer, message, call to action, sign-off,
// mandatory disclaimer — instead of stapling one sentence onto the next per
// field. This is the same logic used by the design canvas's mockup
// template, kept in sync so a broken AI key or an offline Ollama server
// degrades to the same voice.
//
// Three things are treated as non-negotiable and are never trimmed for
// length, because the client asked for them by name: the call-to-action /
// website (if given), the slogan or at minimum the company name as a
// sign-off, and the mandatory disclaimer text — all three always land, in
// that order, at the very end of the script.
//
// Everything else (hook, USP, price, main message) is "body" content: it's
// built in priority order and then trimmed to fit the word budget implied
// by the chosen spot length (see targetWordCount above), so a 20-second
// spot doesn't run long and a 25-second spot doesn't run short.
function buildMainSentences(brief, targetWords, variant) {
  const company = clean(brief.companyName);
  const product = clean(brief.product);
  const audience = audiencePhrase(brief);
  const usp = clean(brief.usp);
  const hasPrice = brief.price === true && !!clean(brief.priceDetail);
  const hasSlogan = !!(brief.slogan && brief.slogan.trim());
  const hasDisclaimer = !!(brief.disclaimerText && brief.disclaimerText.trim());

  const tones = parseTones(brief);
  const emphatic = tones.some((t) => EMPHATIC_TONES.includes(t));
  const punct = emphatic ? '!' : '.';
  const isPremium = tones.indexOf('premium') !== -1;
  const isGrounded = tones.indexOf('zakelijk') !== -1 || tones.indexOf('betrouwbaar') !== -1;

  // --- body: trimmable, priority order ---
  // `variant` (0/1/2) only reorders the same facts — used when TFA drafts
  // several versions for the client to choose from (see draftScriptVersions)
  // and no AI provider is configured, so the three drafts aren't identical.
  // 0 = hook, reason, offer, message (the original order);
  // 1 = hook, message, reason, offer; 2 = reason first, then hook, offer, message.
  let hook = '';
  if (product && company && audience) {
    hook = upper1(product) + ' bij ' + company + ', speciaal voor ' + lower1(audience) + punct;
  } else if (product && company) {
    hook = upper1(product) + ', bij ' + company + punct;
  } else if (product && audience) {
    hook = upper1(product) + ', speciaal voor ' + lower1(audience) + punct;
  } else if (product) {
    hook = toneSentence(product, punct);
  } else if (company && audience) {
    hook = company + ', speciaal voor ' + lower1(audience) + punct;
  } else if (company) {
    hook = toneSentence(company, punct);
  }

  function uspSentence(afterSomething) {
    if (!usp) return '';
    let lead = afterSomething ? 'Want ' : '';
    let uspBody = afterSomething ? lower1(usp) : usp;
    if (afterSomething && isPremium) {
      lead = 'Ontdek waarom ';
    } else if (afterSomething && isGrounded) {
      lead = 'Reden: ';
      uspBody = upper1(usp);
    }
    return toneSentence(lead + uspBody, isGrounded ? '.' : punct);
  }
  const priceSentence = hasPrice ? toneSentence('Nu ' + lower1(brief.priceDetail), punct) : '';
  const messageSentence = brief.mainMessage ? toneSentence(brief.mainMessage, punct) : '';

  const body = [];
  if (variant === 1) {
    if (hook) body.push(hook);
    if (messageSentence) body.push(messageSentence);
    if (usp) body.push(uspSentence(body.length > 0));
    if (priceSentence) body.push(priceSentence);
  } else if (variant === 2) {
    if (usp) body.push(uspSentence(false));
    if (hook) body.push(hook);
    if (priceSentence) body.push(priceSentence);
    if (messageSentence) body.push(messageSentence);
  } else {
    if (hook) body.push(hook);
    if (usp) body.push(uspSentence(body.length > 0));
    if (priceSentence) body.push(priceSentence);
    if (messageSentence) body.push(messageSentence);
  }

  // --- tail: fixed, never trimmed, always in this order ---
  // The call-to-action / website comes FIRST in the tail, immediately after
  // the body — it's the actual instruction to the listener ("ga naar
  // merk.nl") and reads best as the direct next step right after the
  // message, not buried before a closing brand moment. The payoff (slogan,
  // or at minimum the company name as a sign-off) comes AFTER the
  // call-to-action, as the true final spoken line before only the legal
  // disclaimer, if there is one — the brand name/slogan is only repeated
  // there if the client's own payoff text doesn't already contain it (see
  // sloganMentionsCompany below), so the brand never gets said twice in a
  // row. This is the reverse of the previous ordering (payoff/slogan, then
  // CTA), which Karim asked to flip.
  const tail = [];
  if (brief.cta) tail.push(toneSentence(brief.cta, punct));
  if (hasSlogan) {
    const sloganMentionsCompany = company && clean(brief.slogan).toLowerCase().indexOf(company.toLowerCase()) !== -1;
    if (company && !sloganMentionsCompany) tail.push(sentence(company));
    tail.push(sloganSentence(brief.slogan));
  } else if (company && !hook) {
    tail.push(sentence(company));
  }
  if (hasDisclaimer) tail.push(sloganSentence(brief.disclaimerText));

  // --- fit the body to whatever's left of the word budget after the tail ---
  const tailWords = tail.reduce((n, s) => n + wordCount(s), 0);
  const budget = typeof targetWords === 'number' ? Math.max(targetWords - tailWords, 0) : Infinity;
  const chosen = [];
  let used = 0;
  body.forEach((s, i) => {
    const w = wordCount(s);
    if (i === 0 || used + w <= budget * 1.15) {
      chosen.push(s);
      used += w;
    }
  });

  return chosen.concat(tail);
}

// The variations the client described on the brief step (one per requested
// variation); only those with a description count.
function variationBriefs(brief) {
  if (!brief || !brief.needsVariations) return [];
  return parseVariationInfo(brief).map((v) => ({ ...v, label: variationInfoLabelFull(v) })).filter((v) => v.detail.trim());
}

function buildVarSentences(brief, mainSentences, detail) {
  const text = detail !== undefined ? detail : brief.variationDetail;
  if (!text) return mainSentences;
  const hook = sentence(text);
  if (!hook) return mainSentences;
  return [hook].concat(mainSentences.slice(1));
}

function templateGenerate(brief, variant) {
  const target = parseInt(brief.hoofdspotLength, 10) || 20;
  const targetWords = targetWordCount(target);
  const mainSentences = buildMainSentences(brief, targetWords, variant || 0);
  const main = mainSentences.join(' ');
  const vbs = variationBriefs(brief);
  const variations = vbs.map((v) => buildVarSentences(brief, mainSentences, v.detail).join(' '));
  const variation = variations[0] || buildVarSentences(brief, mainSentences).join(' ');
  return { main, variation, variations, source: 'template' };
}

// --- AI generation ----------------------------------------------------

function briefHasEnoughContent(brief) {
  return !!(brief.product || brief.usp || brief.mainMessage);
}

function buildPrompt(brief, introText, angle, steer) {
  const target = parseInt(brief.hoofdspotLength, 10) || 20;
  const targetWords = targetWordCount(target);
  const targetSyl = targetSyllables(target);
  const hasDisclaimer = !!(brief.disclaimerText && brief.disclaimerText.trim());
  const lines = [];
  // The "command" — editable per lib/promptVersions.js's version control
  // (managed from /dashboard/prompt). Falls back to the built-in default
  // if no version is live or the prompt store hiccups.
  lines.push((introText && introText.trim()) || DEFAULT_PROMPT_INTRO);
  lines.push('');
  lines.push('KLANTBRIEF:');
  if (brief.companyName) lines.push('- Bedrijfsnaam: ' + brief.companyName);
  if (brief.product) lines.push('- Product/dienst: ' + brief.product);
  if (brief.audience === 'b2b') lines.push('- Doelgroep: bedrijven (B2B)' + (brief.decisionMaker ? ', beslisser: ' + brief.decisionMaker : ''));
  if (brief.audience === 'b2c') lines.push('- Doelgroep: consumenten (B2C)' + (brief.audienceAgeInterests ? ', profiel: ' + brief.audienceAgeInterests : ''));
  if (brief.audience === 'both') {
    lines.push('- Doelgroep: zowel bedrijven (B2B) als consumenten (B2C)' + (brief.audienceBoth === 'variations' ? '. De hoofdspot blijft gelijk; het B2B/B2C-verschil zit alleen in de variaties.' : brief.audienceBoth === 'whole' ? '. Eén commercial die beide doelgroepen aanspreekt.' : ''));
    if (brief.decisionMaker) lines.push('  - Zakelijke beslisser: ' + brief.decisionMaker);
    if (brief.audienceAgeInterests) lines.push('  - Consumentenprofiel: ' + brief.audienceAgeInterests);
  }
  if (brief.genderSplit && brief.genderSplit.trim()) {
    const g = describeGenderSplit(brief.genderSplit);
    lines.push('- Verdeling man/vrouw in de doelgroep: ' + (g || brief.genderSplit.trim()));
  }
  if (brief.usp) lines.push('- Belangrijkste voordeel (USP): ' + brief.usp);
  if (brief.price && brief.priceDetail) lines.push('- Prijs/aanbieding: ' + brief.priceDetail);
  if (brief.mainMessage) lines.push('- Kernboodschap: ' + brief.mainMessage);
  if (brief.cta) lines.push('- Call-to-action / website: ' + brief.cta);
  if (brief.slogan) lines.push('- Slogan van het bedrijf: "' + brief.slogan + '"');
  if (hasDisclaimer) lines.push('- Verplichte tekst/disclaimer (wettelijk, woordelijk over te nemen): "' + brief.disclaimerText + '"');
  if (brief.extraNote) lines.push('- Productie-opmerking van de klant (dit is instructie voor TFA, GEEN gesproken tekst, bijv. "geen kinderstem"): ' + brief.extraNote);
  const tones = parseTones(brief);
  if (tones.length) {
    lines.push('- Gewenste toon (door de klant zelf gekozen): ' + tones.map((t) => TONE_LABELS[t]).join(' & '));
    const guideLines = toneGuideLines(tones);
    if (guideLines.length) {
      lines.push('  Concrete stijlinstructie per gekozen toon:');
      lines.push.apply(lines, guideLines);
    }
  }
  if (angle) {
    // One of several versions TFA drafts side by side for the client to
    // choose from — each takes a clearly different creative angle, but the
    // chosen toon, all required elements and the length target below still
    // apply to every one of them.
    lines.push('');
    lines.push('INVALSHOEK VAN DEZE VERSIE (er worden meerdere versies naast elkaar geschreven, deze moet duidelijk anders aanvoelen dan de andere): ' + angle);
  }
  if (steer && (steer.comment || steer.current || (steer.sources && steer.sources.length))) {
    // The producer is steering a rewrite of one proposal: their comment
    // adds to everything above (the brief and the base prompt stay valid).
    lines.push('');
    lines.push('BIJSTURING DOOR DE PRODUCENT (extra aanwijzing bovenop alle regels hierboven; volg deze, maar blijf binnen de brief en verzin geen feiten):');
    if (steer.current) lines.push('Huidige versie die bijgestuurd moet worden (schrijf een nieuwe versie, geen kleine variatie op deze tekst als de opmerking om iets anders vraagt):\n' + steer.current);
    if (steer.sources && steer.sources.length) {
      lines.push('Bestaande voorstellen om uit te putten (combineer de sterkste elementen tot één nieuw, samenhangend script; plak ze niet aan elkaar en neem geen zinnen over die elkaar herhalen):');
      steer.sources.forEach((src) => lines.push('--- ' + src.label + ' ---\n' + src.main));
    }
    if (steer.comment) lines.push('Opmerking: ' + steer.comment);
  }
  lines.push('');
  lines.push('OPBOUW (in deze volgorde, vloeiend aan elkaar geschreven, geen losse, korte zinnetjes per punt, geen kopjes):');
  lines.push('1. Pakkende opening: wat het is en voor wie, met de bedrijfsnaam erin verweven. Dit is de zin die de aandacht moet grijpen: geen generieke intro.');
  lines.push('2. De reden om te geloven: het belangrijkste voordeel (USP), als argument en niet als los feitje.');
  lines.push('3. Het aanbod, als dat er is: prijs of actie, natuurlijk ingeleid (bijv. "nu...").');
  lines.push('4. De kernboodschap van de klant.');
  lines.push('5. De call-to-action of website, direct na de kernboodschap. Dit is VERPLICHT als de brief hem geeft, laat hem nooit weg.');
  lines.push('6. Merkafsluiting: de bedrijfsnaam, gevolgd door de slogan exact zoals aangeleverd, als allerlaatste gesproken regel vóór een eventuele disclaimer. Dit is VERPLICHT als er een slogan is. Als de slogan (of het ontbreken ervan) de bedrijfsnaam al bevat, herhaal die naam er niet nog eens vlak voor: noem de merknaam maar één keer in deze afsluiting. BELANGRIJK: let ook op de website zelf uit stap 5: bevat die (bijv. "tfa.studio") de bedrijfsnaam al ("TFA" zit al in de domeinnaam), herhaal de bedrijfsnaam dan hier niet nog eens los. Dus niet "Kijk op TFA.studio. TFA." (dat klinkt als een stotterende herhaling), maar bijvoorbeeld gewoon de slogan alleen, of de merknaam op een andere, natuurlijke manier die niet direct tegen de website-naam aan botst.');
  if (hasDisclaimer) {
    lines.push('7. Helemaal aan het eind, als allerlaatste zin(nen), na de merkafsluiting: de verplichte tekst/disclaimer, WOORDELIJK en ONGEWIJZIGD overgenomen uit de brief. Dit is wettelijk verplichte tekst, herschrijf, parafraseer of verkort hem nooit.');
  }
  lines.push('Laat een stap uit de opbouw alleen weg als de bijbehorende informatie niet in de brief staat: verzin niets. Stappen 5, 6 en 7 zijn de uitzondering: die laat je NOOIT weg zolang de brief de informatie geeft, ook niet om binnen de doellengte te blijven: kort in dat geval liever de opening of de kernboodschap in (stap 1-4).');
  lines.push('');
  lines.push('EISEN:');
  lines.push('- Doellengte: ' + target + ' seconden = MAXIMAAL ' + targetSyl + ' lettergrepen (ongeveer ' + targetWords + ' woorden). De lengte wordt in LETTERGREPEN gemeten, niet in woorden: een lang woord als "vierhonderdvijftig" telt zwaarder dan een kort woord. Dit is een harde bovengrens, geen richtlijn: de voice-over moet rustig kunnen spreken, een gehaast ingesproken spot is erger dan een kort script. Mik op ' + Math.max(targetSyl - 8, 1) + ' tot ' + targetSyl + ' lettergrepen (ongeveer ' + Math.max(targetWords - 4, 1) + ' tot ' + targetWords + ' woorden). Tel de lettergrepen van je script (de slogan, de website en de verplichte tekst tellen mee; een website spreek je uit als "naam punt nl") en kort in als je erboven komt, nooit door de call-to-action, slogan of disclaimer te schrappen, alleen door de opening, USP of kernboodschap compacter te maken. Dit geldt voor het hoofdscript EN voor elke variatie afzonderlijk. Kom je ruim onder de ' + Math.round(targetSyl * 0.8) + ' lettergrepen, verzin dan geen extra inhoud: een korter script dat klopt is beter dan opvulzinnen.');
  lines.push('- Natuurlijke, gesproken spreektaal: variatie in zinslengte en -opbouw, geen opsomming, geen bullet points, geen kopjes.');
  lines.push('- Gebruik NOOIT een gedachtestreepje (—) in het script. Schrijf natuurlijke, gesproken Nederlandse interpunctie: komma\'s, punten, "en", "of dus" en dergelijke in plaats van een streepje. Een script vol gedachtestreepjes klinkt voor een luisteraar direct als AI-gegenereerde tekst en dat is precies wat dit script niet mag zijn.');
  lines.push('- Vermijd clichés en stockzinnen ("ontdek de wereld van...", "hét adres voor...", "kom snel langs").');
  if (tones.length) {
    lines.push('- De gekozen toon (' + tones.map((t) => TONE_LABELS[t]).join(' & ') + ') is LEIDEND voor woordkeuze, ritme en zinsbouw: belangrijker dan enige standaard "commercial-stijl" hierboven. Als de gekozen toon en de standaardstijl uit elkaar lopen (bijv. een luchtige of drooghumoristische toon versus een neutrale "nieuwsradio"-inleiding), kies dan voor de gekozen toon: het script moet duidelijk anders klinken dan een script zonder tonekeuze, of met een andere toon. Laat dit door het HELE script doorklinken, niet alleen in de opening.');
    if (tones.length > 1) {
      lines.push('- Bij meerdere gekozen tonen: meng ze door het script heen (bijv. een sarcastische observatie gevolgd door een geruststellende, betrouwbare afsluiting) in plaats van steeds voor maar één van de tonen te kiezen.');
    }
  }
  lines.push('- Verzin geen feiten, cijfers of claims die niet in de brief staan.');
  if (!hasDisclaimer) {
    lines.push('- Er is geen verplichte tekst/disclaimer in deze brief opgegeven: verzin er zelf geen.');
  }
  lines.push('- Neem de productie-opmerking (indien aanwezig) NIET op als gesproken tekst: die is alleen voor TFA, niet voor de luisteraar.');

  const vbs = variationBriefs(brief);
  if (vbs.length) {
    lines.push('');
    lines.push('Schrijf ook ' + (vbs.length === 1 ? 'een VARIATIE' : vbs.length + ' VARIATIES') + ' van dit script, in dezelfde volgorde als hieronder. Elke variatie is exact hetzelfde script als het hoofdscript, maar met alleen de passende onderdelen aangepast aan wat de klant over die variatie heeft verteld (een andere vestiging, website, actie of uitzendperiode). De toon, de structuur, de call-to-action, slogan en verplichte tekst blijven gelijk, behalve waar de variatie dat inhoudelijk vraagt (bijvoorbeeld een ander webadres of een andere locatie).');
    vbs.forEach((v, i) => {
      lines.push('- Variatie ' + (i + 1) + ': ' + v.label);
    });
  }

  lines.push('');
  lines.push('Antwoord ALLEEN met geldige JSON, in dit formaat, zonder markdown-codeblok eromheen:');
  lines.push(vbs.length
    ? '{"main": "...", "variations": [' + vbs.map(() => '"..."').join(', ') + ']}'
    : '{"main": "..."}');

  return lines.join('\n');
}

// Normalizes a parsed model reply into { main, variation, variations }.
function shapeParsed(parsed, source) {
  const variations = Array.isArray(parsed.variations) ? parsed.variations.map((v) => (typeof v === 'string' ? v.trim() : '')) : [];
  const single = typeof parsed.variation === 'string' ? parsed.variation.trim() : '';
  return { main: parsed.main.trim(), variation: variations[0] || single, variations: variations.length ? variations : (single ? [single] : []), source };
}

// Pulls { main, variation } out of a model's reply. Despite the prompt
// asking for strict JSON, a model occasionally answers in plain prose
// instead (no braces at all), or wraps valid content in JSON that has a
// small formatting slip (an unescaped newline inside a string value is the
// most common one) that trips up JSON.parse. Both used to be treated as a
// hard failure — falling all the way back to the plain template generator
// even though the model's actual script text was sitting right there in
// the response. Instead, in both cases, fall back to using the raw reply
// itself as the script: a slightly-less-clean AI script beats silently
// discarding a good response over a formatting technicality.
function extractJson(text) {
  const raw = (text || '').toString();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');

  if (start === -1) {
    // No opening brace anywhere — the model answered in plain prose despite
    // being asked for JSON. Use the reply itself as the script rather than
    // discarding a perfectly good response over a formatting technicality.
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('AI response was empty');
    return { main: trimmed };
  }

  if (end === -1 || end <= start) {
    // There IS an opening '{' but no matching closing '}' — this is a
    // response that got cut off mid-JSON (almost always the max_tokens
    // budget running out before the model finished), not plain prose. The
    // old behavior here fell through to "use the raw reply as the script",
    // which for a response starting '{"main": "...' meant the literal JSON
    // scaffolding (the '{"main": "' prefix, an unterminated sentence with
    // no closing punctuation) leaked straight into the visible script.
    // Fail loudly instead so the caller's retry/error handling kicks in.
    throw new Error('AI response was truncated before valid JSON could be formed (likely hit the max_tokens limit)');
  }

  const jsonSlice = candidate.slice(start, end + 1);
  try {
    return JSON.parse(jsonSlice);
  } catch (err) {
    // Most common slip: a literal newline/tab inside a string value (this
    // JSON payload never needs one, so collapsing them to a space is safe).
    try {
      return JSON.parse(jsonSlice.replace(/[\r\n\t]+/g, ' '));
    } catch (err2) {
      // Still broken — the reply had a script in it, so fall back to the
      // raw text rather than reverting all the way to the template.
      const trimmed = raw.trim();
      if (!trimmed) throw err2;
      return { main: trimmed };
    }
  }
}

// Which texts of a generated result are longer than `max` words (main and each variation).
function overLimit(r, max) {
  const out = [];
  if (!r || !r.main) return out;
  const w = syllableCountOf(r.main);
  if (w > max) out.push({ label: 'hoofdscript', syllables: w });
  (r.variations || []).forEach((v, i) => { const n = syllableCountOf(v); if (n > max) out.push({ label: 'variatie ' + (i + 1), syllables: n }); });
  return out;
}

async function aiGenerate(brief, introText, angle, steer, timeoutMs) {
  const prompt = buildPrompt(brief, introText, angle, steer);
  const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      // Generous headroom for a short radio script + JSON wrapper — a
      // truncated response (max_tokens cut off mid-string) is a common
      // cause of "no JSON object found"/JSON.parse failures. Bumped from
      // 2048: a longer spot (30-40s) plus a variation plus a verbatim legal
      // disclaimer easily pushes the JSON-escaped reply past 2048 tokens,
      // which was cutting responses off mid-sentence.
      max_tokens: 6144,
      messages: [{ role: 'user', content: prompt }],
    }),
  }, timeoutMs || 40000);

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error('Anthropic API error ' + res.status + ': ' + body.slice(0, 300));
  }

  const data = await res.json();
  const text = (data.content || []).map((b) => b.text || '').join('');
  // Claude reports explicitly when it ran out of room instead of finishing
  // naturally — catch that BEFORE trying to parse, since a truncated reply
  // can occasionally still contain a balanced-looking (but content-cut-off)
  // '{...}' that would otherwise slip past extractJson's own truncation
  // check.
  if (data.stop_reason === 'max_tokens') {
    throw new Error('AI response was truncated by the max_tokens limit — raw reply: ' + text.slice(0, 300));
  }
  let parsed;
  try {
    parsed = extractJson(text);
  } catch (err) {
    // Include a snippet of what Claude actually said — the old error here
    // ("no JSON object found in AI response") gave no way to tell why from
    // the Vercel logs alone.
    throw new Error(err.message + ' — raw reply: ' + text.slice(0, 300));
  }
  if (!parsed.main || typeof parsed.main !== 'string') {
    throw new Error('AI response missing "main" script text — raw reply: ' + text.slice(0, 300));
  }
  return shapeParsed(parsed, 'ai');
}

// --- free, hosted AI generation via Gemini ------------------------------

async function geminiGenerate(brief, introText, angle, steer) {
  const prompt = buildPrompt(brief, introText, angle, steer);
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + GEMINI_MODEL + ':generateContent?key=' + GEMINI_API_KEY;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
    }),
  }, 40000);

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error('Gemini API error ' + res.status + ': ' + body.slice(0, 300));
  }

  const data = await res.json();
  const candidate = (data.candidates || [])[0];
  const text = ((candidate && candidate.content && candidate.content.parts) || [])
    .map((p) => p.text || '')
    .join('');
  if (!text) throw new Error('Gemini response had no text (possibly blocked by safety filters)');
  const parsed = extractJson(text);
  if (!parsed.main || typeof parsed.main !== 'string') {
    throw new Error('Gemini response missing "main" script text');
  }
  return shapeParsed(parsed, 'ai');
}

// --- free, local AI generation via Ollama -------------------------------

async function ollamaGenerate(brief, introText, angle, steer) {
  const prompt = buildPrompt(brief, introText, angle, steer);
  const res = await fetchWithTimeout(OLLAMA_HOST + '/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      prompt,
      stream: false,
      format: 'json',
      options: { temperature: 0.7 },
    }),
  }, 120000);

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error('Ollama error ' + res.status + ': ' + body.slice(0, 300));
  }

  const data = await res.json();
  const text = data.response || '';
  const parsed = extractJson(text);
  if (!parsed.main || typeof parsed.main !== 'string') {
    throw new Error('Ollama response missing "main" script text');
  }
  return shapeParsed(parsed, 'ai');
}

// --- public entry point ----------------------------------------------------

// A short, log-greppable id attached to every failure so a producer report
// like "it broke just now" can be matched to the exact Vercel log line
// (search server logs for the same id) instead of guessing from a
// generic error message.
function makeDebugId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
}

// Always resolves — never throws. Once a real AI provider is configured,
// a failed call is surfaced as an explicit error result (source: 'error')
// rather than silently swapped for the lower-quality deterministic
// template — see the file header. The template is only ever used when NO
// AI provider is configured at all.
export async function generateScript(brief, opts) {
  // Main proposals are written first and checked by TFA; the variations follow in
  // a separate step (draftVariationsFor) from the checked main text.
  if (opts && opts.mainOnly) brief = { ...brief, needsVariations: false };
  const angle = opts && opts.angle ? opts.angle : '';
  const variant = opts && typeof opts.variant === 'number' ? opts.variant : 0;
  const sources = opts && Array.isArray(opts.sources) ? opts.sources.slice(0, 4).map((x) => ({ label: String(x.label || ''), main: String(x.main || '').slice(0, 3000) })) : [];
  const steer = opts && (opts.comment || opts.current || sources.length) ? { comment: String(opts.comment || '').slice(0, 1000), current: String(opts.current || '').slice(0, 3000), sources } : null;
  if (!briefHasEnoughContent(brief)) {
    return { main: '', variation: '', source: 'none' };
  }

  const introText = await getLivePromptIntro();

  // Runs the configured provider once. Always resolves (an error result on failure).
  const run = async (st, timeoutMs) => {
  if (ANTHROPIC_API_KEY) {
    try {
      return await aiGenerate(brief, introText, angle, st, timeoutMs);
    } catch (err) {
      const debugId = makeDebugId();
      console.error('[scriptgen] Claude generation failed [' + debugId + ']:', err.message);
      return { main: '', variation: '', source: 'error', error: describeAiError('Claude', err), fatal: isFatalAiError(err), debugId };
    }
  }
  if (GEMINI_API_KEY) {
    try {
      return await geminiGenerate(brief, introText, angle, st);
    } catch (err) {
      const debugId = makeDebugId();
      console.error('[scriptgen] Gemini generation failed [' + debugId + ']:', err.message);
      return { main: '', variation: '', source: 'error', error: describeAiError('Gemini', err), fatal: isFatalAiError(err), debugId };
    }
  }
  if (OLLAMA_MODEL) {
    try {
      return await ollamaGenerate(brief, introText, angle, st);
    } catch (err) {
      const debugId = makeDebugId();
      console.error('[scriptgen] Ollama generation failed [' + debugId + ']:', err.message);
      return { main: '', variation: '', source: 'error', error: describeAiError('Ollama', err), fatal: isFatalAiError(err), debugId };
    }
  }
    return null;
  };

  const started = Date.now();
  const firstTimeout = opts && opts.timeoutMs;
  const first = await run(steer, firstTimeout);
  if (first) {
    // Strict length: never hand over a script that is too long for the spot.
    // If the first answer overshoots, ask once for a shorter rewrite; if that
    // is still too long, keep the shorter of the two (the dashboard flags it).
    const target = parseInt(brief.hoofdspotLength, 10) || 20;
    const max = targetSyllables(target);
    const maxWords = targetWordCount(target);
    const over = overLimit(first, max);
    const left = firstTimeout ? firstTimeout - (Date.now() - started) : 60000;
    if (first.source !== 'error' && over.length && left > 15000) {
      const lines = over.map((o) => o.label + ': ' + o.syllables + ' lettergrepen');
      const comment = 'LENGTE-CORRECTIE: dit script is te lang voor ' + target + ' seconden (maximaal ' + max + ' lettergrepen per script, ongeveer ' + maxWords + ' woorden). Te lang: ' + lines.join('; ') + '. Schrijf het opnieuw en kort in tot maximaal ' + max + ' lettergrepen (liefst ' + Math.max(max - 6, 1) + '), per script geteld. Lange woorden tellen zwaarder dan korte: schrap liever een lang woord of bijzin dan een kort woordje. Houd de call-to-action, de slogan en de verplichte tekst volledig; kort de opening, USP en kernboodschap in. ' + ((steer && steer.comment) || '');
      const second = await run({ comment: comment.slice(0, 1000), current: first.main, sources: (steer && steer.sources) || [] }, left);
      if (second && second.source !== 'error' && second.main) {
        console.log('[scriptgen] length repair: ' + lines.join(', ') + ' -> ' + overLimit(second, max).length + ' still over');
        return overLimit(second, max).length <= over.length ? second : first;
      }
    }
    return first;
  }
  return templateGenerate(brief, variant);
}

// --- variations, written AFTER TFA checked the main script ------------------
// The prompt reuses the brief and all the rules of the main script (length,
// call to action, slogan, disclaimer), but starts from the approved main text:
// each variation keeps its slogan, structure and length and only changes what
// its own description asks for.
export function buildVariationsPrompt(brief, introText, main) {
  const target = parseInt(brief.hoofdspotLength, 10) || 20;
  const targetSyl = targetSyllables(target);
  const described = variationBriefs({ ...brief, needsVariations: true });
  // A description is optional: the count is what the client asked for, a
  // variation without text just gets a generic instruction.
  const total = Math.max(variationCountFor(brief), described.length);
  const vbs = [];
  for (let i = 0; i < total; i++) {
    vbs.push(described[i] || { label: 'geen aparte beschrijving: kies zelf een logische variatie (bijvoorbeeld een andere invalshoek, doelgroep of aanbod uit de brief), met dezelfde slogan en afsluiting' });
  }
  const base = buildPrompt({ ...brief, needsVariations: false }, introText, '', null).split('\nOPBOUW')[0];
  const lines = [];
  lines.push(base);
  lines.push('');
  lines.push('DIT IS HET HOOFDSCRIPT. Het is al gecontroleerd en goedgekeurd door TFA en blijft precies zoals het is. Schrijf het NIET opnieuw:');
  lines.push(main);
  lines.push('');
  lines.push('JOUW OPDRACHT: schrijf ' + (vbs.length === 1 ? 'een VARIATIE' : vbs.length + ' VARIATIES') + ' op dit hoofdscript, in dezelfde volgorde als hieronder.');
  lines.push('- Een variatie is hetzelfde script als het hoofdscript, met dezelfde opbouw, dezelfde toon, dezelfde slogan en dezelfde afsluiting, waarin alleen verandert wat de beschrijving van die variatie vraagt (bijvoorbeeld een andere doelgroep, aanbieding of locatie).');
  lines.push('- Neem zoveel mogelijk de formuleringen van het hoofdscript over. Verander alleen wat nodig is.');
  lines.push('- Elke variatie is MAXIMAAL ' + targetSyl + ' lettergrepen (' + target + ' seconden). Geen enkele variatie mag langer zijn dan het hoofdscript.');
  lines.push('- Behoud een verplichte tekst/disclaimer en de call-to-action zoals in het hoofdscript, als die er in staan.');
  lines.push('- Gebruik NOOIT een gedachtestreepje (—). Verzin geen feiten die niet in de brief staan.');
  vbs.forEach((v, i) => { lines.push('- Variatie ' + (i + 1) + ': ' + v.label); });
  lines.push('');
  lines.push('Antwoord ALLEEN met geldige JSON, zonder markdown-codeblok eromheen:');
  lines.push('{"variations": [' + vbs.map(() => '"..."').join(', ') + ']}');
  return lines.join('\n');
}

// How many variations the brief asked for. A description is optional, so this
// counts what the client requested, not only the ones with text.
function variationCountFor(brief) {
  const n = variationsCountOf(brief);
  return n > 0 ? n : variationBriefs(brief).length;
}

// Fallback without AI: the main script with its first sentence swapped for the
// variation's own opening line (the same idea as the template generator).
function templateVariations(brief, main) {
  const vbs = variationBriefs({ ...brief, needsVariations: true });
  const sentences = String(main || '').split(/(?<=[.!?])\s+/).filter(Boolean);
  const count = variationCountFor(brief);
  const out = [];
  for (let i = 0; i < count; i++) {
    const detail = vbs[i] ? vbs[i].detail : '';
    const hook = detail ? sentence(detail) : '';
    out.push(hook ? [hook].concat(sentences.slice(1)).join(' ') : String(main || ''));
  }
  return out;
}

async function aiVariations(brief, introText, main, comment, timeoutMs) {
  let prompt = buildVariationsPrompt(brief, introText, main);
  if (comment) prompt += '\n\n' + comment;
  const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: ANTHROPIC_MODEL, max_tokens: 6144, messages: [{ role: 'user', content: prompt }] }),
  }, timeoutMs || 60000);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error('Anthropic API error ' + res.status + ': ' + body.slice(0, 300));
  }
  const data = await res.json();
  const text = (data.content || []).map((b) => b.text || '').join('');
  if (data.stop_reason === 'max_tokens') throw new Error('AI response was truncated by the max_tokens limit');
  const parsed = extractJson(text);
  const arr = Array.isArray(parsed.variations) ? parsed.variations.map((v) => (typeof v === 'string' ? v.trim() : '')) : [];
  if (!arr.length || arr.every((v) => !v)) throw new Error('AI response had no variations: ' + text.slice(0, 200));
  return arr;
}

// Writes the variations for one checked main text. Resolves { variations, source }
// or { variations: [], error, fatal }. A first answer that is too long gets one
// correction round, like the main script.
export async function draftVariationsFor(brief, main, { comment = '', timeoutMs = 90000 } = {}) {
  const count = variationCountFor(brief);
  if (!count || !main || !String(main).trim()) return { variations: [], source: 'none', error: 'Er zijn geen variaties gevraagd of het hoofdscript is leeg.' };
  const introText = await getLivePromptIntro();
  const max = targetSyllables(parseInt(brief.hoofdspotLength, 10) || 20);
  if (ANTHROPIC_API_KEY) {
    const started = Date.now();
    try {
      let arr = await aiVariations(brief, introText, main, comment, timeoutMs);
      const over = arr.map((v, i) => ({ i, n: syllableCountOf(v) })).filter((o) => o.n > max);
      const left = timeoutMs - (Date.now() - started);
      if (over.length && left > 20000) {
        const fix = 'LENGTE-CORRECTIE: deze variaties zijn te lang (maximaal ' + max + ' lettergrepen per variatie): ' + over.map((o) => 'variatie ' + (o.i + 1) + ' heeft ' + o.n).join(', ') + '. Schrijf alle variaties opnieuw, korter, met dezelfde inhoud.';
        try {
          const second = await aiVariations(brief, introText, main, (comment ? comment + '\n' : '') + fix, left);
          const still = second.filter((v) => syllableCountOf(v) > max).length;
          if (still <= over.length) arr = second;
        } catch (e) { /* keep the first answer, the dashboard flags the length */ }
      }
      while (arr.length < count) arr.push('');
      return { variations: arr.slice(0, count), source: 'ai' };
    } catch (err) {
      const debugId = makeDebugId();
      console.error('[scriptgen] variations failed [' + debugId + ']:', err.message);
      return { variations: [], source: 'error', error: describeAiError('Claude', err), fatal: isFatalAiError(err), debugId };
    }
  }
  return { variations: templateVariations(brief, main), source: 'template' };
}

// The creative angle of each drafted version (see draftScriptVersions). The
// client's chosen toon always stays leading — these only steer structure and
// opening, so the three proposals feel like three genuinely different takes
// instead of one script reworded.
// Longest a single attempt may take, and how many attempts a slot gets.
const ATTEMPT_MS = 90000;
const MAX_ATTEMPTS = 4;
const DRAFT_ANGLES = [
  'Helder en direct: kom meteen ter zake, het belangrijkste voordeel en de kernboodschap staan voorop, zonder omwegen.',
  'Warm en verhalend: open vanuit de luisteraar of een herkenbaar moment, en laat het aanbod daar pas natuurlijk uit volgen.',
  'Pakkend en ritmisch: korte, krachtige zinnen met een opvallende, onverwachte opening die blijft hangen.',
];

// Writes up to `count` different versions of the script in parallel (so the
// wait is one provider round-trip, not three) for the producer to review
// and release to the client — the "copywriter" workflow, see
// app/api/briefs/[id]/route.js. Versions that fail are retried (twice), then dropped
// rather than failing the whole batch; if every one fails the caller gets
// { versions: [], error } so the dashboard can show a clear "generate again"
// state instead of an empty brief.
export async function draftScriptVersions(brief, count, { budgetMs = 40000, comment = '' } = {}) {
  const n = Math.max(1, Math.min(count || 3, DRAFT_ANGLES.length));
  const deadline = Date.now() + budgetMs;
  const usable = (r) => r && r.source !== 'error' && r.source !== 'none' && r.main && r.main.trim();
  const results = new Array(n).fill(null);
  let fatal = false;
  // One attempt for one slot, cut off after ATTEMPT_MS so a hung or slow call
  // can never hold up the others or eat the whole budget: the slot simply
  // gets a fresh attempt.
  const attempt = async (slot, number) => {
    const left = deadline - Date.now();
    if (left < 15000) return null;
    const limit = Math.min(ATTEMPT_MS, left);
    const started = Date.now();
    let timer;
    const cutoff = new Promise((resolve) => { timer = setTimeout(() => resolve(null), limit); });
    const r = await Promise.race([generateScript(brief, { angle: DRAFT_ANGLES[slot], variant: slot, comment, timeoutMs: limit, mainOnly: true }), cutoff]).finally(() => clearTimeout(timer));
    console.log('[scriptgen] slot ' + (slot + 1) + ' attempt ' + number + ': ' + (usable(r) ? 'ok' : r ? 'error' : 'no answer') + ' after ' + Math.round((Date.now() - started) / 1000) + 's');
    if (r && r.fatal) fatal = true;
    return r;
  };
  // Keep going until every slot has a version, there is no time left, or the
  // problem is one that retrying cannot fix (bad key, unknown model).
  for (let number = 1; number <= MAX_ATTEMPTS; number++) {
    const open = results.map((r, i) => (usable(r) ? -1 : i)).filter((i) => i >= 0);
    if (!open.length || fatal || deadline - Date.now() < 30000) break;
    if (number > 1) await new Promise((resolve) => setTimeout(resolve, 2000 * (number - 1)));
    const answers = await Promise.all(open.map((slot) => attempt(slot, number)));
    open.forEach((slot, k) => { if (usable(answers[k]) || !results[slot]) results[slot] = answers[k]; });
  }
  const versions = results.filter(usable);
  const firstError = results.find((r) => r && r.source === 'error');
  return { versions, error: versions.length ? '' : (firstError ? firstError.error : 'Geen scriptversies kunnen genereren (tijdslimiet of ontbrekende briefgegevens).'), debugId: firstError ? firstError.debugId : '' };
}

// Writes ONE new proposal, optionally steered by the producer's comment, the
// text being replaced, or existing proposals to combine (`sources`). `slot`
// picks the creative angle so a replacement keeps the character of the
// position it takes.
export async function draftOneVersion(brief, { slot = 0, comment = '', current = '', sources = [] } = {}) {
  const angle = DRAFT_ANGLES[Math.max(0, slot) % DRAFT_ANGLES.length];
  const r = await generateScript(brief, { angle: sources.length ? '' : angle, variant: slot, comment, current, sources, timeoutMs: 120000, mainOnly: true });
  if (!r || r.source === 'error' || r.source === 'none' || !r.main || !r.main.trim()) {
    return { version: null, error: (r && r.error) || 'Geen script kunnen genereren: ontbrekende briefgegevens.', debugId: (r && r.debugId) || '' };
  }
  return { version: r, error: '', debugId: '' };
}

export const aiEnabled = !!ANTHROPIC_API_KEY || !!GEMINI_API_KEY || !!OLLAMA_MODEL;
export const aiProvider = ANTHROPIC_API_KEY ? 'claude' : (GEMINI_API_KEY ? 'gemini' : (OLLAMA_MODEL ? 'ollama' : 'none'));

export { templateGenerate };
