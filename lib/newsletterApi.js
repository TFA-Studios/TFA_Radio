// Every newsletter API route goes through this: owner check first, then the
// work, with one error shape. `work` returns the data, or null for not found.
import { NextResponse } from 'next/server';
import { requireOwnerApi } from './access';

export async function ownerRoute(request, work, { missing = 'not_found', missingStatus = 404 } = {}) {
  const denied = await requireOwnerApi();
  if (denied) return denied;
  try {
    const body = request && request.method !== 'GET' && request.method !== 'DELETE' ? await request.json().catch(() => ({})) : {};
    const result = await work(body || {});
    if (result === null || result === false) return NextResponse.json({ error: missing }, { status: missingStatus });
    return NextResponse.json(result === true ? { ok: true } : result);
  } catch (e) {
    console.error('[newsletters] request failed:', e && e.message);
    return NextResponse.json({ error: 'storage_failed' }, { status: 500 });
  }
}
