import { NextResponse } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { autoCounterDraft } from '../../../../../lib/counterDraft';
import { getBrief, addBriefMessage, markMessagesRead, logBriefEvent, markClientResponded } from '../../../../../lib/db';
import { buildMessage, messagesOf, MESSAGE_TOPICS } from '../../../../../lib/messages';
import { notifyClientMessage } from '../../../../../lib/slack';
import { rateLimit, clientIp, tooManyRequests } from '../../../../../lib/rateLimit';

// Public (like the rest of /api/briefs/*; the brief id is the key). The client's
// private page uses this to read the conversation with TFA and to reply or ask a
// question. Staff are pinged in Slack and by push.
//
// GET   -> { messages }
// POST  { text, topic } -> a message from the client
// PATCH { seen: true }  -> the client opened the thread (clears "new" on their side)
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ messages: messagesOf(brief), seenAt: brief.messagesClientSeenAt || null });
}

export async function POST(request, { params }) {
  const rl = rateLimit('msg:' + clientIp(request) + ':' + params.id, 10, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfter);
  const body = (await request.json().catch(() => ({}))) || {};
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const topic = MESSAGE_TOPICS[body.topic] ? body.topic : 'algemeen';
  const message = buildMessage({ from: 'klant', who: brief.contactName || 'Klant', text: body.text, topic });
  if (!message) return NextResponse.json({ error: 'missing_text' }, { status: 400 });

  const updated = await addBriefMessage(params.id, message);
  if (!updated) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  await markClientResponded(params.id);
  // A message about the script: have the AI draft ready as well.
  if (message.topic === 'script') waitUntil(autoCounterDraft(params.id));
  // Writing back means the client has seen everything up to now.
  await markMessagesRead(params.id, 'client');
  await logBriefEvent(params.id, { actor: 'klant', type: 'message_received', text: 'Klant stuurde een bericht (' + MESSAGE_TOPICS[topic] + ')', detail: message.text });

  let dashboardUrl;
  try { dashboardUrl = new URL(request.url).origin + '/dashboard'; } catch (e) { dashboardUrl = undefined; }
  try {
    await notifyClientMessage(updated, message.text, dashboardUrl);
  } catch (err) {
    console.error('[api/briefs/:id/messages] notify failed:', err && err.message);
  }
  return NextResponse.json({ ok: true, messages: messagesOf(updated) });
}

export async function PATCH(request, { params }) {
  const body = (await request.json().catch(() => ({}))) || {};
  if (body.seen !== true) return NextResponse.json({ error: 'nothing_to_do' }, { status: 400 });
  const updated = await markMessagesRead(params.id, 'client');
  if (!updated) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ ok: true, seenAt: updated.messagesClientSeenAt });
}
