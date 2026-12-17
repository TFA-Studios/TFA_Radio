import { requireStaffPage } from '../../../../lib/access';
import { listVoices } from '../../../../lib/library';
import VoiceCheck from '../../../../components/VoiceCheck';
import PageHeader from '../../../../components/PageHeader';
import DashboardSidebar, { DASHBOARD_SHELL_STYLES } from '../../../../components/DashboardSidebar';

// Read-only check, always fresh.
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

export default async function VoiceCheckPage() {
  await requireStaffPage();
  const voices = await listVoices();
  return (
    <div style={{ minHeight: '100vh', background: '#DEDCD7', display: 'flex' }} className="tfa-dash-shell">
      <DashboardSidebar active="library" />
      <main style={{ flex: 1, padding: '32px 36px', minWidth: 0 }} className="tfa-dash-main">
        <PageHeader title="Stemmen controleren">Wat de bibliotheek heeft opgeslagen, naast wat een klant echt te zien krijgt. <a href="/dashboard/library" style={{ color: '#6E5410', fontWeight: 600 }}>Terug naar Bibliotheek</a></PageHeader>
        <VoiceCheck voices={voices} />
      </main>
      <style dangerouslySetInnerHTML={{ __html: DASHBOARD_SHELL_STYLES }} />
    </div>
  );
}
