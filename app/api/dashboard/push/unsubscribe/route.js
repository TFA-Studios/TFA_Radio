import { NextResponse } from 'next/server';
import { requireStaffApi } from '../../../../../lib/access';
import { deletePushSub } from '../../../../../lib/db';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  if (!body || typeof body.endpoint !== 'string') return NextResponse.json({ error: 'invalid' }, { status: 400 });
  await deletePushSub(body.endpoint);
  return NextResponse.json({ ok: true });
}
