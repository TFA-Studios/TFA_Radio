import { NextResponse } from 'next/server';
import { requireStaffApi, getViewer } from '../../../../../../lib/access';
import { getBrief, saveStaffFields, logBriefEvent } from '../../../../../../lib/db';
import { writeCounterDraft } from '../../../../../../lib/counterDraft';
import { feedbackKeyOf } from '../../../../../../lib/counterDraftState.js';

// Staff only. Writes a DRAFT of the script that takes the client's feedback into
// account, so a producer can read it, change it and send it as a counter proposal.
// (The same draft is also written automatically when the client's feedback
// arrives, see lib/counterDraft.js; this route is for a fresh one with a hint.)
// Nothing is sent to the client here.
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
  const extra = typeof body.extra === 'string' ? body.extra.trim() : '';
  const r = await writeCounterDraft(brief, extra);
  if (!r.ok) return NextResponse.json({ error: r.error, message: r.message }, { status: r.status || 502 });
  // Keep the newest draft with the brief so it is there the next time it is opened.
  await saveStaffFields(params.id, { counterDraft: JSON.stringify({ status: 'ready', key: feedbackKeyOf(brief), text: r.text, at: new Date().toISOString() }) });
  await logBriefEvent(params.id, { actor: 'tfa', type: 'script_assist', text: 'Concept geschreven met AI op basis van klantfeedback', who: (await getViewer()).email || '' });
  return NextResponse.json({ text: r.text, usedFeedback: r.usedFeedback });
}
