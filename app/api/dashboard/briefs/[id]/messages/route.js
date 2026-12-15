import { NextResponse } from 'next/server';
import { requireStaffApi, getViewer } from '../../../../../../lib/access';
import { getBrief, addBriefMessage, markMessagesRead, logBriefEvent } from '../../../../../../lib/db';
import { buildMessage, MESSAGE_TOPICS, VIA_CHANNELS } from '../../../../../../lib/messages';
import { sendClientMessageEmail } from '../../../../../../lib/email';

// Staff only (middleware gates /api/dashboard, and requireStaffApi keeps agency
// logins out). The conversation with the client lives on the brief.
//
// POST { text, topic, notify? }          -> a message TO the client. By default the
//                                           client also gets an email with a link to
//                                           their page, where they read and reply.
// POST { onBehalf: true, via, text, topic } -> feedback the client gave outside
//                                           SpotFlow (email, Frame.io, phone), logged
//                                           on their behalf. Nothing is sent.
// PATCH { markRead: true }                -> staff opened the thread.
export const dynamic = 'force-dynamic';

// The brief fields the dashboard needs to refresh after a write (same shape as the brief row).
async function freshFields(id) {
  const fresh = await getBrief(id);
  return { messages: (fresh && fresh.messages) || '[]', eventLog: (fresh && fresh.eventLog) || '[]', messagesStaffReadAt: (fresh && fresh.messagesStaffReadAt) || null };
}

function origin(request) {
  try { return new URL(request.url).origin; } catch (e) { return ''; }
}

export async function POST(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const viewer = await getViewer();
  const topic = MESSAGE_TOPICS[body.topic] ? body.topic : 'algemeen';
  const onBehalf = body.onBehalf === true;
  const via = onBehalf ? (VIA_CHANNELS.includes(body.via) ? body.via : 'anders') : '';
  const message = buildMessage({
    from: onBehalf ? 'klant' : 'tfa',
    who: onBehalf ? (brief.contactName || 'Klant') : (viewer.email ? viewer.email.split('@')[0] : 'TFA'),
    text: body.text, topic, via,
  });
  if (!message) return NextResponse.json({ error: 'missing_text' }, { status: 400 });

  const updated = await addBriefMessage(params.id, message);
  if (!updated) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  if (onBehalf) {
    await logBriefEvent(params.id, { actor: 'tfa', type: 'message_logged', text: 'Feedback van de klant toegevoegd (via ' + via + ')', who: viewer.email || '', detail: message.text });
    return NextResponse.json({ ok: true, emailed: false, ...(await freshFields(params.id)) });
  }

  let emailed = false;
  if (body.notify !== false) {
    try {
      emailed = !!(await sendClientMessageEmail(updated, message, origin(request), origin(request) + '/dashboard?brief=' + params.id));
    } catch (err) {
      console.error('[api/dashboard/briefs/:id/messages] email failed:', err && err.message);
    }
  }
  await logBriefEvent(params.id, {
    actor: 'tfa', type: 'message_sent',
    text: 'Bericht aan de klant (' + MESSAGE_TOPICS[topic] + ')' + (body.notify === false ? ', zonder e-mailmelding' : emailed ? ', klant per e-mail op de hoogte gebracht' : ''),
    who: viewer.email || '', detail: message.text,
  });
  return NextResponse.json({ ok: true, emailed, ...(await freshFields(params.id)) });
}

export async function PATCH(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) || {};
  if (body.markRead !== true) return NextResponse.json({ error: 'nothing_to_do' }, { status: 400 });
  const updated = await markMessagesRead(params.id, 'staff');
  if (!updated) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ ok: true, messagesStaffReadAt: updated.messagesStaffReadAt });
}
