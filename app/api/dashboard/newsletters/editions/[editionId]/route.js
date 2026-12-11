import { ownerRoute } from '../../../../../../lib/newsletterApi';
import { updateEdition, deleteEdition } from '../../../../../../lib/newsletterDb';

export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  return ownerRoute(request, (body) => updateEdition(params.editionId, body));
}
export async function DELETE(request, { params }) {
  return ownerRoute(request, () => deleteEdition(params.editionId));
}
