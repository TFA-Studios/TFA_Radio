import { ownerRoute } from '../../../../../../../lib/newsletterApi';
import { createStory } from '../../../../../../../lib/newsletterDb';

export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  return ownerRoute(request, (body) => createStory(params.editionId, body), { missing: 'empty_story', missingStatus: 400 });
}
