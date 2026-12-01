import { requireStaffApi, getViewer } from '../../../../../lib/access';
import { NextResponse } from 'next/server';
import { setBriefsInvoiced, logBriefEvent } from '../../../../../lib/db';

// Producer-only. Ticks (or unticks) "Gefactureerd" on delivered briefs in the
// dashboard's Afgerond table. Only delivered, non-test briefs can be changed.
export const dynamic = 'force-dynamic';

export async function POST(request) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const ids = body && body.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x) => typeof x === 'string')) {
    return NextResponse.json({ error: 'invalid_ids' }, { status: 400 });
  }
  const invoiced = body.invoiced !== false;
  const viewer = await getViewer();
  const changed = await setBriefsInvoiced(ids, invoiced, viewer.email || '');
  // One history line per brief, except for a big batch (a bulk tick of the backlog).
  if (changed.length <= 10) {
    for (const id of changed) {
      await logBriefEvent(id, { actor: 'tfa', type: 'invoiced', text: invoiced ? 'Gemarkeerd als gefactureerd' : 'Gefactureerd weer weggehaald', who: viewer.email || '' });
    }
  }
  return NextResponse.json({ ok: true, ids: changed, invoiced, invoicedAt: invoiced ? new Date().toISOString() : null, invoicedBy: invoiced ? viewer.email || '' : '' });
}
