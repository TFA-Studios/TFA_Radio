import { requireStaffApi } from '../../../../../../lib/access';
import { NextResponse } from 'next/server';
import { getBrief, setScriptTags, logBriefEvent } from '../../../../../../lib/db';
import { generateScriptTags } from '../../../../../../lib/scriptTags';
import { scriptCheckState } from '../../../../../../components/flowData';

// Producer-only (middleware gates /api/dashboard). POST { density?, instruction? }
// adds ElevenLabs v4 audio tags to the client's locked final script and its
// variations. The result is stored next to, never over, the approved script.
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!brief.finalizedAt) return NextResponse.json({ error: 'not_final', message: 'De klant heeft het script nog niet definitief bevestigd.' }, { status: 409 });
  if (scriptCheckState(brief)) return NextResponse.json({ error: 'under_check', message: 'Het script wordt nog gecontroleerd. Rond dat eerst af.' }, { status: 409 });
  const instruction = typeof body.instruction === 'string' ? body.instruction.slice(0, 600) : '';
  const result = await generateScriptTags(brief, { density: body.density, instruction });
  if (!result.ok) return NextResponse.json({ error: 'failed', message: result.message }, { status: 502 });
  await setScriptTags(params.id, result.data);
  await logBriefEvent(params.id, {
    actor: 'tfa', type: 'script_tags',
    text: 'TFA liet v4-tags toevoegen aan het definitieve script (' + result.data.density + (instruction ? ', met aanwijzing' : '') + ')',
    detail: result.data.items.map((i) => i.label + '\n' + i.tagged).join('\n\n=====\n\n'),
  });
  return NextResponse.json({ scriptTags: JSON.stringify(result.data) });
}

export async function DELETE(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  await setScriptTags(params.id, null);
  return NextResponse.json({ scriptTags: '' });
}
