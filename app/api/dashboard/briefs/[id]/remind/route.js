import { requireStaffApi } from '../../../../../../lib/access';
import { NextResponse } from 'next/server';
import { getBrief, logBriefEvent } from '../../../../../../lib/db';
import { sendClientReminderEmail } from '../../../../../../lib/email';
import { reminderState, agoLabel } from '../../../../../../lib/reminders';

// Producer-only (staff, not agencies). Sends ONE reminder e-mail to the main
// contact of a brief, for whichever step the client is holding up. Always
// started by a person; there is no automatic reminder. At most one per 24
// hours per brief.
export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const brief = await getBrief(params.id);
  if (!brief) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const state = reminderState(brief);
  if (!state.target) return NextResponse.json({ error: 'nothing_to_remind', message: 'De klant hoeft nu niets te doen.' }, { status: 409 });
  if (!state.hasEmail) return NextResponse.json({ error: 'no_email', message: 'Er is geen e-mailadres bekend.' }, { status: 400 });
  if (state.tooSoon) return NextResponse.json({ error: 'too_soon', message: 'Er is al een herinnering verstuurd (' + agoLabel(state.lastAt) + ').', lastAt: state.lastAt }, { status: 429 });

  let appUrl;
  try { appUrl = new URL(request.url).origin; } catch (e) { appUrl = undefined; }
  const result = await sendClientReminderEmail(brief, state.target, appUrl);
  if (!result.ok) return NextResponse.json({ error: 'send_failed', message: result.reason || 'Versturen is niet gelukt.' }, { status: 502 });

  await logBriefEvent(params.id, { actor: 'tfa', type: 'reminder', text: 'TFA herinnerde de klant om ' + state.target.ask, detail: 'Aan ' + result.to });
  return NextResponse.json(await getBrief(params.id));
}
