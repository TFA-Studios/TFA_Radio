import { NextResponse } from 'next/server';
import { getViewer, requireStaffApi } from '../../../../../lib/access';
import { savePushSub, getPushSub } from '../../../../../lib/db';
import { seenKeyOf } from '../../../../../lib/seenState';
import { PUSH_CATEGORIES } from '../../../../../lib/push';

export const dynamic = 'force-dynamic';

// Saves (or updates) this device's subscription and what it wants to hear about.
export async function POST(request) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const sub = body && body.subscription;
  const keys = sub && sub.keys;
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000 || !keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') {
    return NextResponse.json({ error: 'invalid_subscription' }, { status: 400 });
  }
  const cats = (Array.isArray(body.categories) ? body.categories : []).filter((c) => PUSH_CATEGORIES.includes(c));
  const viewer = await getViewer();
  await savePushSub({ endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth, userKey: seenKeyOf(viewer), categories: cats.join(',') });
  return NextResponse.json({ ok: true, categories: cats });
}

// What this device currently has switched on.
export async function GET(request) {
  const denied = await requireStaffApi();
  if (denied) return denied;
  const endpoint = new URL(request.url).searchParams.get('endpoint') || '';
  const found = endpoint ? await getPushSub(endpoint) : null;
  return NextResponse.json({ subscribed: !!found, categories: found ? found.categories.split(',').filter(Boolean) : [] });
}
