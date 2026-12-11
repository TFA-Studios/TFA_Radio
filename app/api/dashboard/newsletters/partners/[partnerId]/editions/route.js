import { ownerRoute } from '../../../../../../../lib/newsletterApi';
import { createEdition } from '../../../../../../../lib/newsletterDb';

export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  return ownerRoute(request, (body) => createEdition(params.partnerId, body));
}
