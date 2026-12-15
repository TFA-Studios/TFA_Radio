import { NextResponse } from 'next/server';
import { requireStaffApi, getViewer } from '../../../../../../lib/access';
import { getBrief, logBriefEvent } from '../../../../../../lib/db';
import { generateScript, aiEnabled } from '../../../../../../lib/scriptgen';
import { clientScriptFeedback, buildAssistComment } from '../../../../../../lib/scriptAssist';

// Staff only. Writes a DRAFT of the script that takes the client's feedback into
// account, so a producer can read it, change it and send it as a counter proposal.
// Nothing is saved on the brief and nothing is sent to the client here.
//
// POST { extra? } -> { text, usedFeedback } or an error message in Dutch.
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!aiEnabled) return NextResponse.json({ error: 'ai_off', message: 'De AI is niet ingesteld, dus er kan geen concept geschreven worden.' }, { status: 503 });

  const items = clientScriptFeedback(brief);
  const extra = typeof body.extra === 'string' ? body.extra.trim() : '';
  if (!items.length && !extra) {
    return NextResponse.json({ error: 'no_feedback', message: 'Er is nog geen feedback van de klant in SpotFlow. Voeg die toe in het tabblad Berichten, of schrijf zelf een aanwijzing.' }, { status: 400 });
  }

  const mainNow = brief.editedScript !== null && brief.editedScript !== undefined && brief.editedScript !== '' ? brief.editedScript : brief.generatedScript || '';
  if (!String(mainNow).trim()) return NextResponse.json({ error: 'no_script', message: 'Er is nog geen script om aan te passen.' }, { status: 400 });

  const sources = [];
  if (brief.generatedScript && brief.generatedScript.trim() && brief.generatedScript.trim() !== String(mainNow).trim()) {
    sources.push({ label: 'Wat wij de klant eerder stuurden', main: brief.generatedScript });
  }
  const r = await generateScript(brief, { comment: buildAssistComment(items, extra), current: mainNow, sources, timeoutMs: 90000 });
  if (!r || r.source === 'error' || r.source === 'none' || !r.main || !String(r.main).trim()) {
    return NextResponse.json({ error: 'failed', message: (r && r.error) || 'Het is niet gelukt om een concept te schrijven. Probeer het nog eens.' }, { status: 502 });
  }
  await logBriefEvent(params.id, { actor: 'tfa', type: 'script_assist', text: 'Concept geschreven met AI op basis van klantfeedback', who: (await getViewer()).email || '' });
  return NextResponse.json({ text: String(r.main).trim(), usedFeedback: items.length });
}
