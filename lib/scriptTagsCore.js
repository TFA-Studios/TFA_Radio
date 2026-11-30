// Pure helpers for the ElevenLabs v4 audio-tag feature (no imports, so they
// can be unit tested). Audio tags are written in square brackets, in English,
// before the words they colour. The approved Dutch script must never change:
// we only ever ADD tags, and verify that by stripping them again.

export const TAG_DENSITIES = ['licht', 'normaal', 'expressief'];

const TAG_RE = /\[[^\[\]\n]{1,80}\]/g;

export function stripTags(text) {
  return String(text || '').replace(TAG_RE, ' ');
}

// Words only: whitespace and the space a removed tag leaves behind (also
// before punctuation) do not count as a change.
function normalise(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:…])/g, '$1')
    .trim();
}

// True when `tagged` is exactly `original` plus tags: same words, same order,
// same punctuation, and no stray or unbalanced brackets left over.
export function onlyTagsAdded(original, tagged) {
  if (typeof tagged !== 'string' || !tagged.trim()) return false;
  const stripped = stripTags(tagged);
  if (/[\[\]]/.test(stripped)) return false;
  return normalise(stripped) === normalise(original);
}

export function listTags(text) {
  return (String(text || '').match(TAG_RE) || []).map((t) => t.slice(1, -1).trim());
}

// How many tags per script, and whether any sits at the very end with nothing
// after it (useless in v4: a tag shapes the words that FOLLOW it).
export function tagStats(text) {
  const tags = listTags(text);
  const trailing = /\[[^\[\]\n]{1,80}\]\s*$/.test(String(text || '').trim());
  return { count: tags.length, trailing };
}

const DENSITY_LINES = {
  licht: 'Dichtheid: LICHT. Maximaal 2 tot 3 tags in het hele script: alleen waar het echt iets toevoegt (de opening en één accent).',
  normaal: 'Dichtheid: NORMAAL. Ongeveer 1 tag per 1 tot 2 zinnen; sla zinnen over waar de toon al vanzelf goed klinkt.',
  expressief: 'Dichtheid: EXPRESSIEF. Tot 1 tag per zin is toegestaan, met meer variatie in emotie en tempo, maar nooit tags die elkaar tegenspreken.',
};

export function buildTagPrompt({ context, scripts, density, instruction }) {
  const d = TAG_DENSITIES.includes(density) ? density : 'normaal';
  const lines = [];
  lines.push('Je bent regisseur van een Nederlandse radiocommercial en bereidt de tekst voor op ElevenLabs Eleven v4 (tekst-naar-spraak). Je voegt ELEVENLABS AUDIO TAGS toe aan een al goedgekeurd script, zodat de stem het zo uitspreekt als de klant het bedoelt.');
  lines.push('');
  lines.push('HARDE REGELS:');
  lines.push('- Behoud de tekst EXACT: elk Nederlands woord, elke leesteken en de volgorde blijven precies zoals ze zijn. Je mag alleen tags TOEVOEGEN. Niets verwijderen, herschrijven, vertalen of toevoegen aan de gesproken tekst, ook geen verplichte tekst of disclaimer aanpassen.');
  lines.push('- Tags staan tussen rechte haken, in het ENGELS, direct vóór de woorden die ze beïnvloeden. Voorbeeld: [warmly] Bij Bakkerij Jansen... of [excited, fast] Nu met korting!');
  lines.push('- Een tag werkt door tot de volgende tag. Zet dus geen tag aan het einde van het script of van een alinea zonder woorden erna.');
  lines.push('- Tags mogen vrije beschrijvingen zijn en mogen met een komma worden gecombineerd (emotie, tempo, stemkwaliteit). Beschrijf de stem (bijv. "warm", "confident", "hushed"), geen geluidseffecten.');
  lines.push('- Gebruik GEEN tags voor muziek, geluidseffecten of omgevingsgeluid ([music], [applause], [door slams] en dergelijke).');
  lines.push('- Geen tegenstrijdige tags op dezelfde woorden (zoals [whispers, shouting]). Herhaal een tag niet als de uitstraling hetzelfde blijft.');
  lines.push('- Pauzes: gebruik spaarzaam [pause] of [long pause]; verder werken puntjes (...) en leestekens al. Gebruik geen <break>-tags of SSML. Nadruk mag via een HOOFDLETTERWOORD alleen als dat woord in de tekst al zo staat, anders niet doen.');
  lines.push('- Geen onbedoelde stotter-, kuch- of lach-tags ([stammers], [coughs], [laughs]) tenzij de toon daar duidelijk om vraagt.');
  lines.push('- Verzin geen regieaanwijzingen in gewone tekst, alleen tags tussen haken.');
  lines.push('');
  lines.push(DENSITY_LINES[d]);
  lines.push('Kies tags die passen bij de toon, doelgroep, stem en lengte hieronder. Een korte spot heeft weinig tags nodig; de call-to-action en de merkafsluiting mogen duidelijker en rustiger worden gebracht.');
  if (instruction && instruction.trim()) {
    lines.push('');
    lines.push('EXTRA AANWIJZING VAN DE PRODUCENT (volg deze, binnen de harde regels): ' + instruction.trim());
  }
  lines.push('');
  lines.push('CONTEXT UIT DE BRIEF:');
  lines.push(context || '(geen extra context)');
  lines.push('');
  lines.push('SCRIPTS (de tekst tussen de aanhalingstekens is wat je tagt):');
  scripts.forEach((s) => lines.push('### ' + s.label + '\n"""' + s.text + '"""'));
  lines.push('');
  lines.push('Antwoord ALLEEN met geldige JSON zonder markdown-codeblok: {"scripts": [' + scripts.map(() => '"..."').join(', ') + ']}. Eén getagde tekst per script, in dezelfde volgorde als hierboven, zonder de ### kopjes of aanhalingstekens.');
  return lines.join('\n');
}
