import { NextResponse } from 'next/server';
import { requireStaffApi } from '../../../../../lib/access';
import { pushEnabled, pushPublicKey } from '../../../../../lib/push';

export const dynamic = 'force-dynamic';

// Tells the dashboard whether push is set up on the server, and the public key.
export async function GET() {
  const denied = await requireStaffApi();
  if (denied) return denied;
  return NextResponse.json({ enabled: pushEnabled(), key: pushEnabled() ? pushPublicKey() : '' });
}
