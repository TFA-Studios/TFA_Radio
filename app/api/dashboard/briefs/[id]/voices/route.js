import { requireStaffApi } from '../../../../../../lib/access';
import { NextResponse } from 'next/server';
import { getBrief, setExtraVoices, logBriefEvent } from '../../../../../../lib/db';
import { listVoices, createVoice } from '../../../../../../lib/library';
import { normalizeExtraVoices } from '../../../../../../lib/extraVoices';

// Producer-only (middleware gates /api/dashboard). Extra voices on a brief,
// next to the voice the client chose.
//
// GET  -> every voice name we know (library voices, hidden ones included), for
//         the dropdown. A name added here that is not in the library yet is
//         saved there as a hidden voice, so it stays in the list next time and
//         is never offered to clients.
// PUT  { voices: [{ id?, name }] } -> replaces the brief's extra voices.
export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const voices = await listVoices();
  return NextResponse.json({
    voices: voices
      .map((v) => ({ id: v.id, name: v.name, hasAudio: !!v.audioUrl }))
      .filter((v) => v.name)
      .sort((a, b) => a.name.localeCompare(b.name, 'nl')),
  });
}

export async function PUT(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const wanted = normalizeExtraVoices(body.voices, brief.selectedVoiceLabel);
  const library = await listVoices();
  const byId = new Map(library.map((v) => [v.id, v]));
  const byName = new Map(library.map((v) => [String(v.name || '').trim().toLowerCase(), v]));

  const resolved = [];
  for (const item of wanted) {
    let match = (item.id && byId.get(item.id)) || byName.get(item.name.toLowerCase());
    if (!match) {
      // New name: remember it in the library (hidden, no audio) so it stays in the dropdown.
      match = await createVoice({ name: item.name, hidden: true });
      byName.set(item.name.toLowerCase(), match);
    }
    const entry = { id: match.id, name: match.name || item.name };
    if (item.part) entry.part = item.part;
    if (item.music) entry.music = item.music;
    resolved.push(entry);
  }

  const lineOf = (v) => v.name + (v.part ? ' [' + v.part + ']' : '') + (v.music ? ' {' + v.music + '}' : '');
  const before = (() => { try { return JSON.parse(brief.extraVoices || '[]').map(lineOf).join('|'); } catch (e) { return ''; } })();
  await setExtraVoices(params.id, resolved);
  if (before !== resolved.map(lineOf).join('|')) {
    await logBriefEvent(params.id, {
      actor: 'tfa', type: 'extra_voices',
      text: resolved.length ? 'Extra stemmen: ' + resolved.map((v) => v.name + (v.part ? ' (' + v.part + (v.music ? ', muziek: ' + v.music : '') + ')' : (v.music ? ' (muziek: ' + v.music + ')' : ''))).join(', ') : 'Extra stemmen verwijderd',
    });
  }
  const fresh = await getBrief(params.id);
  return NextResponse.json({ extraVoices: JSON.stringify(resolved), eventLog: (fresh && fresh.eventLog) || '[]' });
}
