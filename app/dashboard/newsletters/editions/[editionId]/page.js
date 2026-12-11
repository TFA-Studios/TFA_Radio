import { notFound } from 'next/navigation';
import { requireOwnerPage } from '../../../../../lib/access';
import { getEdition, getPartner, listStories } from '../../../../../lib/newsletterDb';
import NewsletterShell from '../../../../../components/NewsletterShell';
import { EditionClient } from '../../../../../components/NewsletterClients';

export const dynamic = 'force-dynamic';

export default async function EditionPage({ params }) {
  await requireOwnerPage();
  const edition = await getEdition(params.editionId);
  const partner = edition && (await getPartner(edition.partnerId));
  if (!partner) notFound();
  const stories = await listStories(edition.id);
  return (
    <NewsletterShell title={edition.title || 'Editie'} intro={edition.publishDate ? 'Publicatie: ' + edition.publishDate : null}>
      <EditionClient key={edition.id} edition={edition} partner={partner} stories={stories} />
    </NewsletterShell>
  );
}
