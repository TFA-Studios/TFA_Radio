import { NextResponse } from 'next/server';
import { getViewer, requireStaffApi } from '../../../../lib/access';
import { listBriefs, listSeenBy } from '../../../../lib/db';
import { rateLimit } from '../../../../lib/rateLimit';
import { runAssistant } from '../../../../lib/assistant';
import { withPersonalSeen, seenKeyOf } from '../../../../lib/seenState';
import { isUnseenBrief } from '../../../../lib/briefState';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Staff only. Read-only questions about briefs, answered by a cheap model that
// looks things up (lib/assistant.js). Limits keep a stuck loop from costing money.
const PER_MINUTE = 10;
const PER_DAY = 80;

export async function POST(request) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const viewer = await getViewer();
  const userKey = seenKeyOf(viewer);

  const minute = rateLimit('assistant-m:' + userKey, PER_MINUTE, 60 * 1000);
  const day = rateLimit('assistant-d:' + userKey, PER_DAY, 24 * 3600 * 1000);
  if (!minute.ok || !day.ok) {
    return NextResponse.json({ error: 'rate_limited', message: !day.ok ? 'Je hebt de daglimiet voor vragen bereikt. Morgen kan het weer.' : 'Even rustig aan, probeer het over een paar seconden opnieuw.' }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const raw = Array.isArray(body && body.messages) ? body.messages : [];
  const messages = raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'invalid', message: 'Stel een vraag.' }, { status: 400 });
  }
  // The conversation must start with the user's turn for the API.
  while (messages.length && messages[0].role !== 'user') messages.shift();

  const briefs = withPersonalSeen(await listBriefs(), await listSeenBy(userKey));
  let result;
  try {
    result = await runAssistant(messages, { briefs, userKey, isUnseen: isUnseenBrief });
  } catch (err) {
    console.error('[api/dashboard/assistant] failed:', err && err.message);
    return NextResponse.json({ error: 'failed', message: 'Dat lukte niet. Probeer het zo nog eens. (' + String((err && err.message) || 'onbekende fout').slice(0, 160) + ')' }, { status: 502 });
  }
  if (result.error === 'not_configured') return NextResponse.json({ error: 'not_configured', message: 'Karimba staat nog niet aan: er is geen AI-sleutel ingesteld.' }, { status: 503 });
  if (result.error === 'bad_model') return NextResponse.json({ error: 'bad_model', message: 'Het ingestelde model bestaat niet. Controleer ASSISTANT_MODEL in Vercel.' }, { status: 502 });
  // Staff-only endpoint, so the real reason is shown: it makes a wrong setting easy to spot.
  if (result.error) return NextResponse.json({ error: 'failed', message: 'Dat lukte niet. Probeer het zo nog eens.' + (result.detail ? ' (' + result.detail + ')' : '') }, { status: 502 });
  return NextResponse.json({ reply: result.reply });
}
