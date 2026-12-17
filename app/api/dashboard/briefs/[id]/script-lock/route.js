import { NextResponse } from 'next/server';
import { requireStaffApi, getViewer } from '../../../../../../lib/access';
import { getBrief, selectScriptVersion, saveEdit, saveScriptAudit, saveStaffFields, updateBrief, addBriefMessage, logBriefEvent } from '../../../../../../lib/db';
import { buildMessage } from '../../../../../../lib/messages';
import { sendScriptLockedEmail } from '../../../../../../lib/email';
import { variationsPhaseOf } from '../../../../../../lib/variationsFlow.js';

// Staff only. TFA locks the script on the client's behalf once it was agreed
// in Berichten (or by phone): the client does not have to press Akkoord again,
// they are told in the thread and by email, with a button to the next step.
//
// POST { versionId?, text?, note?, notify? }  -> lock the script
// DELETE { reason? }                           -> open it again (the client objected)
export const dynamic = 'force-dynamic';

function origin(request) {
  try { return new URL(request.url).origin; } catch (e) { return ''; }
}
function mainOf(brief) {
  return (brief.editedScript !== null && brief.editedScript !== undefined ? brief.editedScript : brief.generatedScript) || '';
}

export async function POST(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  let brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!brief.scriptsReleasedAt) return NextResponse.json({ error: 'not_released', message: 'De scripts zijn nog niet vrijgegeven aan de klant.' }, { status: 409 });
  if (brief.finalizedAt) return NextResponse.json({ error: 'already_finalized', message: 'De klant heeft de brief al bevestigd.' }, { status: 409 });
  const viewer = await getViewer();

  if (body.versionId && typeof body.versionId === 'string') {
    const picked = await selectScriptVersion(params.id, body.versionId);
    if (!picked) return NextResponse.json({ error: 'invalid_version_id' }, { status: 400 });
    brief = picked;
  }
  // The agreed wording, if it differs from the proposal.
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text && text !== mainOf(brief).trim()) {
    brief = (await saveEdit(params.id, { editedScript: text })) || brief;
  }
  brief = (await updateBrief(params.id, { scriptApproved: true })) || brief;
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1500) : '';
  const now = new Date().toISOString();
  brief = (await saveStaffFields(params.id, { scriptLockedAt: now, scriptLockedNote: note })) || brief;
  // A script check that was waiting on the client is settled by this.
  if (brief.scriptAuditStatus === 'nofit') brief = (await saveScriptAudit(params.id, { scriptAuditStatus: '' })) || brief;

  const locked = mainOf(brief);
  await logBriefEvent(params.id, { actor: 'tfa', type: 'script_locked', text: 'TFA zette het script vast namens de klant', who: viewer.email || '', detail: (note ? 'Afspraak: ' + note + '\n\n' : '') + locked });

  // On a brief where the variations still have to be written, the client waits for them.
  const variationsNext = variationsPhaseOf(brief) === 'make';
  const message = buildMessage({ from: 'tfa', who: viewer.email ? viewer.email.split('@')[0] : 'TFA', topic: 'script',
    text: 'We hebben het script vastgezet zoals we het hebben besproken:\n\n' + locked + '\n\n' + (variationsNext ? 'We maken nu de variaties en laten het je weten zodra ze klaarstaan.' : 'Je kunt nu verder met de stem en de muziek.') });
  let emailed = false;
  if (message) {
    await addBriefMessage(params.id, message);
    if (body.notify !== false) {
      try { emailed = !!(await sendScriptLockedEmail(brief, locked, origin(request), origin(request) + '/dashboard?brief=' + params.id, { variationsNext })); }
      catch (err) { console.error('[script-lock] email failed:', err && err.message); }
    }
  }
  const fresh = await getBrief(params.id);
  return NextResponse.json({ ok: true, emailed, brief: fresh });
}

export async function DELETE(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  let brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!brief.scriptLockedAt) return NextResponse.json({ error: 'not_locked', message: 'Het script is niet vastgezet.' }, { status: 409 });
  if (brief.finalizedAt) return NextResponse.json({ error: 'already_finalized', message: 'De klant heeft de brief al bevestigd.' }, { status: 409 });
  const viewer = await getViewer();
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 800) : '';
  await saveStaffFields(params.id, { scriptLockedAt: '', scriptLockedNote: '' });
  await updateBrief(params.id, { scriptApproved: false });
  await logBriefEvent(params.id, { actor: 'tfa', type: 'script_unlocked', text: 'TFA opende het script weer' + (reason ? '. Reden: ' + reason : ''), who: viewer.email || '' });
  const fresh = await getBrief(params.id);
  return NextResponse.json({ ok: true, brief: fresh });
}
