import { ownerRoute } from '../../../../lib/newsletterApi';
import { listPartners, createPartner, newsletterStorage } from '../../../../lib/newsletterDb';

// Owner-only, like every route under here.
export const dynamic = 'force-dynamic';

export async function GET() {
  return ownerRoute(null, async () => ({ ok: true, storage: newsletterStorage, partners: await listPartners() }));
}

export async function POST(request) {
  return ownerRoute(request, (body) => createPartner(body), { missing: 'missing_name', missingStatus: 400 });
}
