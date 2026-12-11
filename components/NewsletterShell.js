// The dashboard frame around the newsletter pages.
import DashboardSidebar, { DASHBOARD_SHELL_STYLES } from './DashboardSidebar';
import PageHeader from './PageHeader';

export default function NewsletterShell({ title, intro, children }) {
  return (
    <div style={{ minHeight: '100vh', background: '#DEDCD7', display: 'flex' }} className="tfa-dash-shell">
      <DashboardSidebar active="newsletters" />
      <main style={{ flex: 1, padding: '32px 36px', minWidth: 0 }} className="tfa-dash-main">
        <PageHeader title={title}>{intro}</PageHeader>
        {children}
      </main>
      <style dangerouslySetInnerHTML={{ __html: DASHBOARD_SHELL_STYLES }} />
    </div>
  );
}
