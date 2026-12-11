import { notFound } from 'next/navigation';
import { requireOwnerPage } from '../../../../lib/access';
import { getPartner, listEditions } from '../../../../lib/newsletterDb';
import NewsletterShell from '../../../../components/NewsletterShell';
import { PartnerClient } from '../../../../components/NewsletterClients';

export const dynamic = 'force-dynamic';

export default async function PartnerPage({ params }) {
  await requireOwnerPage();
  const partner = await getPartner(params.partnerId);
  if (!partner) notFound();
  const editions = await listEditions(partner.id);
  return (
    <NewsletterShell title={partner.name}>
      <PartnerClient key={partner.id} partner={partner} editions={editions} />
    </NewsletterShell>
  );
}
