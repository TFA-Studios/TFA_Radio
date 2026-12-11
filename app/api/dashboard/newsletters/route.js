import { NextResponse } from 'next/server';
import { requireOwnerApi } from '../../../../lib/access';
import { listPartners, newsletterStorage } from '../../../../lib/newsletterDb';

// Owner-only. For now a check that the guard and the tables work; the admin
// page builds on it.
export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await requireOwnerApi();
  if (denied) return denied;
  try {
    const partners = await listPartners();
    return NextResponse.json({ ok: true, storage: newsletterStorage, partners });
  } catch (e) {
    console.error('[newsletters] storage failed:', e && e.message);
    return NextResponse.json({ error: 'storage_failed' }, { status: 500 });
  }
}
