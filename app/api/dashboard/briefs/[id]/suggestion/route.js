import { NextResponse } from 'next/server';
import { requireStaffApi, getViewer } from '../../../../../../lib/access';
import { getBrief, saveStaffFields, addBriefMessage, logBriefEvent } from '../../../../../../lib/db';
import { listVoices, listTracks } from '../../../../../../lib/library';
import { buildMessage } from '../../../../../../lib/messages';
import { MAX_SUGGESTED, DEMO_WITH, cleanDemoLink } from '../../../../../../lib/suggestion';
import { sendSuggestionEmail } from '../../../../../../lib/email';

// Staff only. TFA pushes a voice and music shortlist (and optionally a demo link)
// to one client. The client still chooses; the voice and music steps open early on
// this brief and show these picks on top. Nothing else changes for the client.
//
// POST { voices: [id], music: [id], note?, demoLink?, demoWith?, notify? }
// DELETE                                   -> take the suggestion back (hidden again)
export const dynamic = 'force-dynamic';

function origin(request) {
  try { return new URL(request.url).origin; } catch (e) { return ''; }
}
const ids = (v) => Array.from(new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x))).slice(0, MAX_SUGGESTED);

export async function POST(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (brief.finalizedAt) return NextResponse.json({ error: 'already_finalized', message: 'De klant heeft de brief al bevestigd.' }, { status: 409 });
  const viewer = await getViewer();

  const [voicePool, trackPool] = await Promise.all([listVoices(), listTracks()]);
  const voices = ids(body.voices).filter((id) => voicePool.some((v) => v.id === id));
  const music = ids(body.music).filter((id) => trackPool.some((t) => t.id === id));
  if (!voices.length && !music.length) return NextResponse.json({ error: 'empty', message: 'Kies minstens één stem of één track.' }, { status: 400 });
  const demoLink = cleanDemoLink(body.demoLink);
  if (demoLink === null) return NextResponse.json({ error: 'bad_link', message: 'De demo-link moet een gewone https-link zijn.' }, { status: 400 });
  const demoWith = demoLink && DEMO_WITH[body.demoWith] ? body.demoWith : (demoLink ? 'stem-en-muziek' : '');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 800) : '';

  const now = new Date().toISOString();
  const updated = await saveStaffFields(params.id, {
    suggestedVoices: JSON.stringify(voices), suggestedMusic: JSON.stringify(music),
    suggestionNote: note, suggestionDemoLink: demoLink, suggestionDemoWith: demoWith, suggestionPushedAt: now,
  });
  const voiceNames = voices.map((id) => (voicePool.find((v) => v.id === id) || {}).name).filter(Boolean);
  const trackNames = music.map((id) => { const t = trackPool.find((x) => x.id === id); return t ? t.title : ''; }).filter(Boolean);
  await logBriefEvent(params.id, { actor: 'tfa', type: 'suggestion_pushed', text: 'TFA stelde stem en muziek voor aan de klant', who: viewer.email || '',
    detail: 'Stemmen: ' + (voiceNames.join(', ') || 'geen') + '\nMuziek: ' + (trackNames.join(', ') || 'geen') + (note ? '\nNotitie: ' + note : '') + (demoLink ? '\nDemo (' + DEMO_WITH[demoWith] + '): ' + demoLink : '') });

  // One line in the thread too, so the client can answer on the demo in Berichten.
  const message = buildMessage({ from: 'tfa', who: viewer.email ? viewer.email.split('@')[0] : 'TFA', topic: 'productie',
    text: 'We hebben alvast een voorstel voor stem en muziek klaargezet.' + (note ? '\n\n' + note : '') + (demoLink ? '\n\nEr staat ook een voorproefje voor je klaar.' : '') + '\n\nJe bekijkt het op je eigen pagina en kiest zelf wat je het beste vindt.' });
  if (message) await addBriefMessage(params.id, message);

  let emailed = false;
  if (body.notify !== false) {
    try { emailed = !!(await sendSuggestionEmail(updated || brief, { voices: voiceNames, tracks: trackNames, note, hasDemo: !!demoLink }, origin(request), origin(request) + '/dashboard?brief=' + params.id)); }
    catch (err) { console.error('[suggestion] email failed:', err && err.message); }
  }
  return NextResponse.json({ ok: true, emailed, brief: await getBrief(params.id) });
}

export async function DELETE(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!brief.suggestionPushedAt) return NextResponse.json({ error: 'not_pushed', message: 'Er staat geen voorstel bij de klant.' }, { status: 409 });
  const viewer = await getViewer();
  await saveStaffFields(params.id, { suggestionPushedAt: '' });
  await logBriefEvent(params.id, { actor: 'tfa', type: 'suggestion_withdrawn', text: 'TFA haalde het voorstel voor stem en muziek weg', who: viewer.email || '' });
  return NextResponse.json({ ok: true, brief: await getBrief(params.id) });
}
