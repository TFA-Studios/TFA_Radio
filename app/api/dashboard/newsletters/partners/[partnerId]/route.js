import { ownerRoute } from '../../../../../../lib/newsletterApi';
import { updatePartner, deletePartner } from '../../../../../../lib/newsletterDb';

export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  return ownerRoute(request, (body) => updatePartner(params.partnerId, body));
}
export async function DELETE(request, { params }) {
  return ownerRoute(request, () => deletePartner(params.partnerId));
}
