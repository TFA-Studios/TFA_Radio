import { NextResponse } from 'next/server';
import { getViewer, requireStaffApi } from '../../../../lib/access';
import { listBriefs, listSeenBy } from '../../../../lib/db';
import { withPersonalSeen, seenKeyOf } from '../../../../lib/seenState';
import { attentionCount } from '../../../../lib/attention';

export const dynamic = 'force-dynamic';

// The number on the installed app's icon for the person asking. Staff only.
export async function GET() {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const viewer = await getViewer();
  const briefs = withPersonalSeen(await listBriefs(), await listSeenBy(seenKeyOf(viewer)));
  return NextResponse.json({ count: attentionCount(briefs) });
}
