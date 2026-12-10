import { requireStaffApi, getViewer } from '../../../../../../lib/access';
import { NextResponse } from 'next/server';
import { getBrief, updateBrief, setExtraVoices, logBriefEvent } from '../../../../../../lib/db';
import { listVoices, createVoice } from '../../../../../../lib/library';
import { normalizeExtraVoices } from '../../../../../../lib/extraVoices';

// Producer-only (middleware gates /api/dashboard, and requireStaffApi keeps
// agency logins out). Changes the MAIN voice of a brief, the one the client
// chose, with an optional reason that goes into the brief's history.
//
// PUT { name, voiceId?, reason? }. A name that is not in the library yet is
// saved there as a hidden voice (no audio), so it stays in the dropdown and is
// never offered to clients, same as extra voices.
export const dynamic = 'force-dynamic';

export async function PUT(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const reason = String(body.reason || '').trim().slice(0, 600);
  if (!name) return NextResponse.json({ error: 'empty_name' }, { status: 400 });

  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const library = await listVoices();
  let match = (body.voiceId && library.find((v) => v.id === body.voiceId)) || library.find((v) => String(v.name || '').trim().toLowerCase() === name.toLowerCase());
  if (!match) match = await createVoice({ name, hidden: true });
  const newLabel = match.name || name;
  if (String(brief.selectedVoiceLabel || '').trim().toLowerCase() === newLabel.toLowerCase()) {
    return NextResponse.json({ error: 'unchanged' }, { status: 400 });
  }

  const oldLabel = brief.selectedVoiceLabel || '';
  await updateBrief(params.id, {
    selectedVoiceId: match.id,
    selectedVoiceLabel: newLabel,
    selectedVoiceTags: Array.isArray(match.tags) ? match.tags.join(',') : '',
  });
  // The new main voice can no longer also be an extra voice.
  const extras = normalizeExtraVoices(brief.extraVoices ? JSON.parse(brief.extraVoices) : [], newLabel);
  if (extras.length !== (JSON.parse(brief.extraVoices || '[]') || []).length) await setExtraVoices(params.id, extras);

  const text = (oldLabel ? 'Stem gewijzigd van ' + oldLabel + ' naar ' + newLabel : 'Stem ingesteld op ' + newLabel) + (reason ? '. Reden: ' + reason.slice(0, 160) + (reason.length > 160 ? '…' : '') : '');
  await logBriefEvent(params.id, { actor: 'tfa', type: 'voice_changed', text, who: ((await getViewer()).email) || '', detail: reason.length > 160 ? 'Reden: ' + reason : undefined });

  const fresh = await getBrief(params.id);
  return NextResponse.json({
    eventLog: (fresh && fresh.eventLog) || '[]',
    selectedVoiceId: match.id,
    selectedVoiceLabel: newLabel,
    selectedVoiceTags: Array.isArray(match.tags) ? match.tags.join(',') : '',
    extraVoices: JSON.stringify(extras),
  });
}
