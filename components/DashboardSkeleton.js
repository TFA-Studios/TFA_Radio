// Loading skeleton in the dashboard's own shell (dark sidebar, page title, a
// few placeholder blocks). Each dashboard page passes its own title and layout,
// so a refresh never shows the wrong page while the real one loads.
const bar = (w, h = 12, extra = {}) => (
  <div className="tfa-skel" style={{ width: w, height: h, borderRadius: 6, ...extra }} />
);

export default function DashboardSkeleton({ title = 'Dashboard', kind = 'table' }) {
  return (
    <div style={{ minHeight: '100vh', background: '#DEDCD7', display: 'flex' }} className="tfa-dash-shell" role="status" aria-live="polite" aria-label={title + ' wordt geladen'}>
      <aside className="tfa-dash-sidebar" style={{ flex: '0 0 240px', background: '#1D1D1D', padding: '30px 18px' }}>
        <div style={{ color: '#fff', fontSize: 17, fontWeight: 600, padding: '0 8px 26px' }}>
          <span style={{ color: '#E6C858' }}>TFA</span> SpotFlow
        </div>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} style={{ height: 14, width: `${60 + (i % 3) * 12}%`, background: 'rgba(255,255,255,.08)', borderRadius: 6, margin: '16px 10px' }} />
        ))}
      </aside>
      <main style={{ flex: 1, padding: '32px 36px', minWidth: 0 }} className="tfa-dash-main">
        <h1 style={{ fontWeight: 500, fontSize: 28, letterSpacing: '-.015em', lineHeight: 1.2, margin: '0 0 22px', color: '#1D1D1D' }}>{title}</h1>
        {(kind === 'table' || kind === 'cards') && (
        <div style={{ display: 'flex', gap: 12, marginBottom: 22, flexWrap: 'wrap' }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ flex: '1 1 120px', background: '#fff', border: '1px solid #E3E0D5', borderRadius: 10, padding: '14px 16px' }}>
              {bar(36, 22, { marginBottom: 8 })}
              {bar('70%', 11)}
            </div>
          ))}
        </div>
        )}
        {kind !== 'text' && kind !== 'cards' && (
        <div style={{ background: '#fff', border: '1px solid #E3E0D5', borderRadius: 12, overflow: 'hidden' }}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} style={{ display: 'flex', gap: 24, alignItems: 'center', padding: '16px 18px', borderTop: i ? '1px solid #EEECE3' : 'none' }}>
              {bar('24%')}
              {bar('18%')}
              {bar('12%', 12, { marginLeft: 'auto' })}
            </div>
          ))}
        </div>
        )}
        {kind === 'text' && (
          <div style={{ background: '#fff', border: '1px solid #E3E0D5', borderRadius: 12, padding: '22px 24px', maxWidth: 760 }}>
            {bar('40%', 18, { marginBottom: 18 })}
            {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} style={{ marginBottom: 12 }}>{bar(i % 3 === 2 ? '62%' : '100%')}</div>)}
          </div>
        )}
        <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{title} wordt geladen</span>
      </main>
      <style dangerouslySetInnerHTML={{ __html: `
        .tfa-skel { background: linear-gradient(90deg,#ECE9DE,#F6F4EC,#ECE9DE); background-size: 200% 100%; animation: tfa-skel 1.4s ease-in-out infinite; }
        @keyframes tfa-skel { to { background-position: -200% 0; } }
        @media (prefers-reduced-motion: reduce) { .tfa-skel { animation: none; } }
        @media (min-width: 901px) and (max-width: 1100px) { .tfa-dash-sidebar { flex: 0 0 72px !important; } }
        @media (max-width: 900px) { .tfa-dash-shell { flex-direction: column; } .tfa-dash-sidebar { flex: none !important; width: 100%; min-height: auto !important; padding: 14px 16px !important; } .tfa-dash-sidebar > div:not(:first-child) { display: none; } .tfa-dash-main { padding: 20px 16px !important; } }
      ` }} />
    </div>
  );
}
