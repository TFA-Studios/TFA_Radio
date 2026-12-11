import { requireOwnerPage } from '../../../lib/access';
import { listPartners } from '../../../lib/newsletterDb';
import NewsletterShell from '../../../components/NewsletterShell';
import { PartnersClient } from '../../../components/NewsletterClients';

export const dynamic = 'force-dynamic';

export default async function NewslettersPage() {
  await requireOwnerPage();
  const partners = await listPartners();
  return (
    <NewsletterShell title="Nieuwsbrieven" intro="Audionieuwsbrieven per partner. Alleen jij ziet dit onderdeel.">
      <PartnersClient partners={partners} />
    </NewsletterShell>
  );
}
