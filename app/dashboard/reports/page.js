import { requireStaffPage } from '../../../lib/access';
import { listBriefs } from '../../../lib/db';
import { buildReportData } from '../../../lib/reports';
import PageHeader from '../../../components/PageHeader';
import DashboardSidebar, { DASHBOARD_SHELL_STYLES } from '../../../components/DashboardSidebar';
import { isRealBrief } from '../../../lib/briefState.js';
import { BTN_PRIMARY } from '../../../components/ui';

// Dutch decimals: 44,4 not 44.4
const nl = (n) => String(n).replace('.', ',');

// Real, changing data — never statically cache this page.
export const dynamic = 'force-dynamic';

const cardStyle = { background: '#FFFFFF', borderRadius: 12, padding: '16px 18px', border: '1px solid #D2CFC8', boxShadow: '0 1px 8px rgba(29,29,29,.07)' };

function StatTile({ label, value, color }) {
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 12.5, color: '#5C5850', display: 'flex', alignItems: 'center', gap: 7 }}>
        {color && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: color, flex: 'none' }} />}{label}
      </div>
      <div style={{ fontSize: 30, fontWeight: 500, marginTop: 6, letterSpacing: '-.01em', color: '#1D1D1D' }}>
        {value}
      </div>
    </div>
  );
}

// A labeled horizontal bar per breakdown row — count + percent-of-total,
// bar width driven by pct. No charting library: this is the whole "chart".
function BreakdownCard({ title, rows, emptyLabel }) {
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 14 }}>{title}</div>
      {rows.length === 0 ? (
        <div style={{ fontSize: 12.5, color: '#6B675D' }}>{emptyLabel || 'Nog geen data.'}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {rows.map((r) => (
            <div key={r.key || r.label}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                <span style={{ color: '#383209' }}>{r.label}</span>
                <span style={{ color: '#6B675D' }}>{r.count} · {nl(r.pct)}%</span>
              </div>
              <div style={{ background: '#EEECE3', borderRadius: 999, height: 8, overflow: 'hidden' }}>
                <div style={{ width: `${Math.max(r.pct, r.count > 0 ? 2 : 0)}%`, background: r.color, height: '100%', borderRadius: 999 }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Tone -> music/voice: one row per tone that's actually been chosen, with
// how often, and what music/voice tended to go with it. A plain table
// reads better here than bars — three different kinds of value (a count
// and two "most common" labels) don't compress into one bar length.
function ToneLinksTable({ rows }) {
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Tone of voice → muziek & stem</div>
      <div style={{ fontSize: 12, color: '#6B675D', marginBottom: 14, lineHeight: 1.5 }}>
        Van de briefs die deze tone kozen (brief-stap "Hoe moet de commercial klinken?"): welke playlist en stem kwamen het vaakst terug.
      </div>
      {rows.length === 0 ? (
        <div style={{ fontSize: 12.5, color: '#6B675D' }}>Nog geen data.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: '#6B675D', fontSize: 11, }}>
                <th style={{ padding: '0 10px 8px 0', fontWeight: 600 }}>Tone</th>
                <th style={{ padding: '0 10px 8px 0', fontWeight: 600 }}>Briefs</th>
                <th style={{ padding: '0 10px 8px 0', fontWeight: 600 }}>Populairste playlist</th>
                <th style={{ padding: '0 0 8px 0', fontWeight: 600 }}>Populairste stem</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} style={{ borderTop: '1px solid #EEECE3' }}>
                  <td style={{ padding: '8px 10px 8px 0', fontWeight: 600, color: '#383209', whiteSpace: 'nowrap' }}>{r.label}</td>
                  <td style={{ padding: '8px 10px', color: '#5C5850' }}>{r.count}</td>
                  <td style={{ padding: '8px 10px', color: '#1D1D1D' }}>{r.topPlaylist}</td>
                  <td style={{ padding: '8px 0', color: '#1D1D1D' }}>{r.topVoice}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TrendCard({ months }) {
  const max = Math.max(1, ...months.map((m) => m.count));
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 14 }}>Nieuwe briefs per maand (laatste 6 maanden)</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, height: 110 }}>
        {months.map((m) => (
          <div key={m.key} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
            <span style={{ fontSize: 11.5, color: '#6B675D' }}>{m.count}</span>
            <div
              style={{
                width: '100%', maxWidth: 34, borderRadius: '6px 6px 0 0', background: '#E6C858',
                height: `${Math.max((m.count / max) * 84, m.count > 0 ? 6 : 2)}px`,
              }}
            />
            <span style={{ fontSize: 12, color: '#5C5850' }}>{m.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Custom date-range filter — the reports page used to always aggregate the
// entire brief history with no way to check "how did last quarter go"
// short of eyeballing the fixed 6-month trend chart. Reads plain
// `?from=&to=` query params (a native GET form below submits them) so the
// page stays a server component with no client-side state to manage; the
// export link is updated to carry the same range through to the CSV.
function inRange(brief, fromISO, toISO) {
  if (!brief.createdAt) return !fromISO && !toISO;
  const created = brief.createdAt.slice(0, 10);
  if (fromISO && created < fromISO) return false;
  if (toISO && created > toISO) return false;
  return true;
}

export default async function ReportsPage({ searchParams }) {
  await requireStaffPage();
  const from = (searchParams && searchParams.from) || '';
  const to = (searchParams && searchParams.to) || '';
  const hasRange = !!(from || to);

  const allBriefs = (await listBriefs()).filter(isRealBrief);
  const briefs = hasRange ? allBriefs.filter((b) => inRange(b, from, to)) : allBriefs;
  const report = buildReportData(briefs);

  const exportHref = hasRange
    ? `/api/dashboard/reports/export?${from ? `from=${from}&` : ''}${to ? `to=${to}` : ''}`
    : '/api/dashboard/reports/export';

  return (
    <div style={{ minHeight: '100vh', background: '#DEDCD7', display: 'flex' }} className="tfa-dash-shell">
      <DashboardSidebar active="reports" />

      <main style={{ flex: 1, padding: '32px 36px', minWidth: 0 }} className="tfa-dash-main">
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 20, marginBottom: 0, flexWrap: 'wrap' }}>
          <PageHeader title="Rapporten">
            Hoeveel briefs er binnenkomen, waar ze in het proces staan en hoe de AI-scripts worden gebruikt. De CSV bevat elke brief als aparte rij.
          </PageHeader>
          <a
            href={exportHref}
            style={{
              ...BTN_PRIMARY, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap',
            }}
          >
            ⬇ Exporteer {hasRange ? 'deze periode' : 'alle briefs'} (CSV)
          </a>
        </div>

        {/* Custom date range — a plain GET form, no client JS needed: the
            browser re-navigates to this same page with ?from=&to= and the
            server component above filters before building the report. */}
        <form
          method="get"
          style={{
            display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', marginBottom: 20,
            background: '#FFFFFF', borderRadius: 12, padding: '14px 16px', border: '1px solid #D2CFC8', boxShadow: '0 1px 8px rgba(29,29,29,.07)',
          }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 500, color: '#1D1D1D', marginBottom: 4 }}>Van</label>
            <input type="date" name="from" aria-label="Van datum" defaultValue={from} style={{ border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 13 }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 500, color: '#1D1D1D', marginBottom: 4 }}>Tot</label>
            <input type="date" name="to" aria-label="Tot datum" defaultValue={to} style={{ border: '1px solid #C9C5B9', borderRadius: 8, padding: '8px 10px', fontSize: 13 }} />
          </div>
          <button type="submit" style={{ border: 'none', borderRadius: 999, background: '#1D1D1D', color: '#FFFFFF', fontSize: 12.5, fontWeight: 600, padding: '9px 18px', cursor: 'pointer' }}>
            Periode toepassen
          </button>
          {hasRange && (
            <a href="/dashboard/reports" style={{ fontSize: 12.5, color: '#6B675D', textDecoration: 'underline' }}>
              Wis filter (toon alles)
            </a>
          )}
          {hasRange && (
            <span style={{ fontSize: 12, color: '#5C5850', marginLeft: 'auto' }}>
              {report.total} brief{report.total === 1 ? '' : 's'} in deze periode
            </span>
          )}
        </form>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginBottom: 14 }} className="tfa-stats-grid">
          <StatTile label="Totaal briefs" value={report.total} />
          <StatTile label="Nieuw deze maand" value={report.newThisMonth} color="#1F6F8C" />
          <StatTile
            label="Scripts goedgekeurd"
            value={report.approvalRate === null ? 'n.v.t.' : `${nl(report.approvalRate)}%`}
            color="#1D7A46"
          />
          <StatTile label="Gem. hergeneraties per brief" value={nl(report.avgRegenerations)} color="#6E5410" />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 14, marginBottom: 20 }} className="tfa-stats-grid-2">
          <StatTile
            label="Gem. doorlooptijd tot klaar"
            value={report.avgTurnaroundDays === null ? 'n.v.t.' : `${nl(report.avgTurnaroundDays)} dagen`}
            color="#1D7A46"
          />
          <StatTile label="Over deadline (nog niet klaar)" value={report.overdueCount} color={report.overdueCount > 0 ? '#C2513F' : '#1D1D1D'} />
        </div>

        <div style={{ marginBottom: 20 }}>
          <TrendCard months={report.monthlyTrend} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }} className="tfa-reports-grid">
          <BreakdownCard title="Status van briefs" rows={report.statusBreakdown} />
          <BreakdownCard title="Doelgroep (B2B / B2C)" rows={report.audienceBreakdown} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }} className="tfa-reports-grid">
          <BreakdownCard title="Scriptgeneratie: bron" rows={report.scriptSourceBreakdown} />
          <BreakdownCard title="Variaties gevraagd" rows={report.variationsBreakdown} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }} className="tfa-reports-grid">
          <BreakdownCard title="Gekozen aantal impressies" rows={report.impressionsBreakdown} />
          <BreakdownCard title="Verdeling per teamlid" rows={report.assignedBreakdown} emptyLabel="Nog geen briefs toegewezen." />
        </div>

        <div style={{ margin: '24px 0 6px' }}>
          <h2 style={{ fontWeight: 500, fontSize: 18, margin: '0 0 4px', color: '#1D1D1D' }}>
            Muziek & stem
          </h2>
          <p style={{ fontSize: 12.5, color: '#5C5850', margin: 0, maxWidth: 720, lineHeight: 1.5 }}>
            Wat klanten daadwerkelijk kiezen, handig voor het bijstellen van de playlists en het ontwerpen van nieuwe stemmen.
          </p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }} className="tfa-reports-grid">
          <BreakdownCard title="Meest gekozen tracks" rows={report.topTracks} emptyLabel="Nog geen muziek gekozen." />
          <BreakdownCard title="Meest gekozen playlists" rows={report.topPlaylists} emptyLabel="Nog geen muziek gekozen." />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }} className="tfa-reports-grid">
          <BreakdownCard title="Meest gebruikte stemmen (hoofdstem en extra stemmen)" rows={report.topVoices} emptyLabel="Nog geen stem gebruikt." />
          <ToneLinksTable rows={report.toneLinks} />
        </div>
      </main>

      <style dangerouslySetInnerHTML={{ __html: DASHBOARD_SHELL_STYLES }} />
      <style dangerouslySetInnerHTML={{ __html: `
        @media (max-width: 1100px) {
          .tfa-stats-grid { grid-template-columns: repeat(2, 1fr) !important; }
        }
        @media (max-width: 560px) {
          .tfa-stats-grid-2 { grid-template-columns: 1fr !important; }
        }
        @media (max-width: 800px) {
          .tfa-reports-grid { grid-template-columns: 1fr !important; }
        }
      ` }} />
    </div>
  );
}
