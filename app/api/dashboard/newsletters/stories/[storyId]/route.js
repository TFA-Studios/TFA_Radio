import { ownerRoute } from '../../../../../../lib/newsletterApi';
import { updateStory, moveStory, deleteStory } from '../../../../../../lib/newsletterDb';

export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  return ownerRoute(request, (body) => (body.move === 'up' || body.move === 'down' ? moveStory(params.storyId, body.move) : updateStory(params.storyId, body)));
}
export async function DELETE(request, { params }) {
  return ownerRoute(request, () => deleteStory(params.storyId));
}
