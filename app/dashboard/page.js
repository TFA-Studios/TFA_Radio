import { listBriefs, listSeenBy } from '../../lib/db';
import { getViewer, scopeBriefs } from '../../lib/access';
import { toPublicBrief } from '../../lib/publicBrief';
import PushBell from '../../components/PushBell';
import KarimbaPanel from '../../components/KarimbaPanel';
import DashboardClient from '../../components/DashboardClient';
import DashboardSidebar, { DASHBOARD_SHELL_STYLES } from '../../components/DashboardSidebar';
import { isUnseenBrief } from '../../lib/briefState.js';
import { withPersonalSeen, seenKeyOf } from '../../lib/seenState';

// Real, changing data (submitted briefs) — never statically cache this page.
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const viewer = await getViewer();
  // Staff-archived briefs stay out of an agency's view; staff see them in the archive.
  const isAgency = viewer.role === 'agency';
  // An agency login never receives TFA's internal notes or history log.
  const briefs = scopeBriefs(viewer, await listBriefs())
    .filter((b) => !isAgency || (!b.archivedAt && !b.isTest))
    .map((b) => (isAgency ? toPublicBrief(b) : b));
  // "New" is personal for staff: only what this person has opened counts as seen.
  const shown = isAgency ? briefs : withPersonalSeen(briefs, await listSeenBy(seenKeyOf(viewer)));
  const unseenCount = shown.filter((b) => !b.archivedAt && !b.isTest && isUnseenBrief(b)).length;

  return (
    <div style={{ minHeight: '100vh', background: '#DEDCD7', display: 'flex' }} className="tfa-dash-shell">
      <DashboardSidebar active="dashboard" unseenCount={isAgency ? 0 : unseenCount} role={viewer.role} partnerLogo={isAgency ? viewer.agency.logoDark || '' : ''} />

      <main style={{ flex: 1, padding: '32px 36px', minWidth: 0 }} className="tfa-dash-main">
        <header style={{ margin: '0 0 22px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ fontWeight: 500, fontSize: 28, letterSpacing: '-.015em', lineHeight: 1.2, margin: 0, color: '#1D1D1D' }}>
            {isAgency ? viewer.agency.name : 'Dashboard'}
          </h1>
          {!isAgency && unseenCount > 0 && (
            <span style={{ fontSize: 12.5, fontWeight: 600, color: '#1D1D1D', background: '#E6C858', borderRadius: 999, padding: '3px 11px' }}>
              {unseenCount} nieuwe brief{unseenCount === 1 ? '' : 's'}
            </span>
          )}
          {!isAgency && (
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
              <KarimbaPanel />
              <PushBell />
            </div>
          )}
        </header>
        <DashboardClient briefs={shown} readOnly={isAgency} />
      </main>

      <style dangerouslySetInnerHTML={{ __html: DASHBOARD_SHELL_STYLES }} />
    </div>
  );
}
