import { requireStaffPage } from '../../../lib/access';
import { listBriefs } from '../../../lib/db';
import { buildCompanies } from '../../../lib/companies';
import CompaniesClient from '../../../components/CompaniesClient';
import PageHeader from '../../../components/PageHeader';
import DashboardSidebar, { DASHBOARD_SHELL_STYLES } from '../../../components/DashboardSidebar';

// Real, changing data: never statically cache this page.
export const dynamic = 'force-dynamic';

// Staff only (agency logins are turned away by requireStaffPage). The company
// profiles are built on the fly from the briefs, see lib/companies.js.
export default async function CompaniesPage() {
  await requireStaffPage();
  const companies = buildCompanies(await listBriefs());

  return (
    <div style={{ minHeight: '100vh', background: '#DEDCD7', display: 'flex' }} className="tfa-dash-shell">
      <DashboardSidebar active="companies" />

      <main style={{ flex: 1, padding: '32px 36px', minWidth: 0 }} className="tfa-dash-main">
        <PageHeader title="Bedrijven">
          Alle bedrijven die een brief hebben ingediend, met hun eerdere spots, stemmen en muziek. Bedrijven worden herkend aan hun website of bedrijfsnaam; testbriefs en niet-ingediende concepten tellen niet mee.
        </PageHeader>
        <CompaniesClient companies={companies} />
      </main>

      <style dangerouslySetInnerHTML={{ __html: DASHBOARD_SHELL_STYLES }} />
    </div>
  );
}
