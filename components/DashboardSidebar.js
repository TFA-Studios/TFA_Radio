import Link from 'next/link';
import SpotFlowLogo from './SpotFlowLogo';
import PartnerLogoSync from './PartnerLogoSync';
import AppBadge from './AppBadge';
import { isOwner } from '../lib/access';

// Shared producer-dashboard sidebar — single source of truth for the nav
// links + logout footer, used by every /dashboard/* page instead of each
// page carrying its own copy (which is how this drifted before: only
// app/dashboard/page.js had the "Uitloggen"/UserButton footer, the other
// three pages silently didn't). Adding a new dashboard tab (like "Help"
// below) now means touching one file instead of four.
const NAV_ITEMS = [
  { key: 'dashboard', href: '/dashboard', label: 'Dashboard' },
  { key: 'library', href: '/dashboard/library', label: 'Bibliotheek' },
  { key: 'agencies', href: '/dashboard/agencies', label: 'Agentschappen' },
  { key: 'prompt', href: '/dashboard/prompt', label: 'AI-prompt' },
  { key: 'reports', href: '/dashboard/reports', label: 'Rapporten' },
  // Owner only (see lib/owner.js); nobody else gets this item.
  { key: 'newsletters', href: '/dashboard/newsletters', label: 'Nieuwsbrieven', ownerOnly: true },
  { key: 'help', href: '/dashboard/help', label: 'Help & uitleg' },
];

// Outline icons (same 24px, 1.75 stroke style as the rest of the app).
const ICONS = {
  dashboard: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  library: <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>,
  agencies: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01M10 21v-3h4v3" /></>,
  prompt: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  reports: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  newsletters: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01" /></>,
};

function NavIcon({ name }) {
  return (
    <svg className="tfa-nav-ic" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name]}
    </svg>
  );
}

const clerkConfigured = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY;

async function HeaderUser() {
  if (!clerkConfigured) {
    return <span style={{ fontSize: 12, color: '#B9B6AC' }}>Login niet geconfigureerd</span>;
  }
  const { UserButton } = await import('@clerk/nextjs');
  return <UserButton afterSignOutUrl="/" />;
}

export default async function DashboardSidebar({ active, unseenCount = 0, role = 'staff', partnerLogo = '' }) {
  // Agency logins only get the dashboard (their own briefs) — see lib/access.js.
  const owner = role !== 'agency' && (await isOwner());
  const navItems = role === 'agency' ? NAV_ITEMS.filter((i) => i.key === 'dashboard') : NAV_ITEMS.filter((i) => !i.ownerOnly || owner);
  return (
    <aside
      style={{
        flex: '0 0 240px', background: '#1D1D1D', color: '#FFFFFF', padding: '32px 22px',
        display: 'flex', flexDirection: 'column',
      }}
      className="tfa-dash-sidebar"
    >
      <PartnerLogoSync logo={partnerLogo} />
      {role !== 'agency' && <AppBadge />}
      <Link href="/" style={{ textDecoration: 'none' }}>
        <SpotFlowLogo size={24} variant="dark" className="tfa-dash-sidebar-brand" textClassName="tfa-dash-brand-text" />
      </Link>
      <nav aria-label="Dashboard" className="tfa-dash-nav" style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {navItems.map((item) => {
          const isActive = item.key === active;
          const showBadge = item.key === 'dashboard' && unseenCount > 0;
          return (
            <Link
              key={item.key}
              href={item.href}
              className={isActive ? 'tfa-dash-navlink tfa-dash-navlink--active' : 'tfa-dash-navlink'}
              title={item.label}
              aria-label={showBadge ? `${item.label}, ${unseenCount} nieuw` : item.label}
              style={{
                padding: '9px 12px', borderRadius: 8,
                background: isActive ? 'rgba(230,200,88,.16)' : 'transparent',
                boxShadow: isActive ? 'inset 3px 0 0 #E6C858, 0 0 12px rgba(230,200,88,.18)' : 'none',
                color: isActive ? '#FFFFFF' : '#C9C6BC',
                fontWeight: isActive ? 600 : 400, fontSize: 14, textDecoration: 'none',
                display: 'flex', alignItems: 'center', gap: 11, position: 'relative',
              }}
            >
              <NavIcon name={item.key} />
              <span className="tfa-nav-label">{item.label}</span>
              {showBadge && (
                <span className="tfa-nav-badge" aria-hidden="true" style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, color: '#1D1D1D', background: '#E6C858', borderRadius: 999, padding: '1px 7px', lineHeight: 1.5 }}>
                  {unseenCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="tfa-dash-footer" style={{ marginTop: 'auto', paddingTop: 20, borderTop: '1px solid #33301F', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px 12px' }}>
        <HeaderUser />
        <span style={{ fontSize: 12.5, color: '#C9C6BC', whiteSpace: 'nowrap' }}>Account &amp; uitloggen</span>
      </div>
    </aside>
  );
}

// Shared <style> block every /dashboard/* page injects verbatim (identical
// across all of them before this refactor) — kept as a plain string export
// rather than a styled-jsx-only component so each page can still drop it
// straight into its own <style dangerouslySetInnerHTML={{ __html: DASHBOARD_SHELL_STYLES }} />.
export const DASHBOARD_SHELL_STYLES = `
  /* Base min-height lives here (not inline) specifically so the mobile
     override below can actually win — an inline min-height on the <aside>
     used to silently defeat this same media query, which left the mobile
     nav bar forced to a full 100vh tall, pushing every page's real content
     below the fold. */
  /* Desktop: the sidebar stays put while the page scrolls, so the account /
     logout footer is always at the bottom left of the window. */
  .tfa-dash-sidebar { min-height: 100vh; position: sticky; top: 0; height: 100vh; align-self: flex-start; overflow-y: auto; box-sizing: border-box; }
  .tfa-nav-ic { flex: none; }
  /* Tablet (901-1100px): a narrow icon-only rail instead of the full 240px
     column. Labels stay in the DOM for screen readers (visually hidden) and
     show as a tooltip via the link's title. */
  @media (min-width: 901px) and (max-width: 1100px) {
    .tfa-dash-sidebar { flex: 0 0 72px !important; padding: 26px 10px !important; align-items: center; }
    .tfa-dash-brand-text { display: none; }
    .tfa-dash-nav { align-items: stretch; }
    .tfa-dash-navlink { justify-content: center; padding: 11px 0 !important; }
    .tfa-dash-footer span { display: none; }
    .tfa-dash-footer { justify-content: center; }
  }
  @media (max-width: 1100px) {
    .tfa-nav-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .tfa-nav-badge { position: absolute; top: 2px; right: 2px; margin-left: 0 !important; padding: 0 5px !important; font-size: 10px !important; }
  }
  /* Icon rail: a square, centred tile per item. The gold edge bar of the wide
     sidebar is dropped here (it ran into the icon), and the count badge sits
     on the tile's corner instead of on top of the icon. */
  @media (min-width: 901px) and (max-width: 1100px) {
    .tfa-dash-navlink { width: 44px; height: 44px; padding: 0 !important; margin: 0 auto; align-items: center; }
    .tfa-dash-navlink--active { box-shadow: inset 0 0 0 1px rgba(230,200,88,.45) !important; background: rgba(230,200,88,.18) !important; }
    .tfa-dash-navlink--active:hover { box-shadow: inset 0 0 0 1px rgba(230,200,88,.7) !important; }
    .tfa-nav-badge { top: -4px; right: -4px; }
  }
  @media (max-width: 900px) {
    .tfa-dash-shell { flex-direction: column; }
    /* !important on both flex and min-height here, not just padding: the
       <aside> sets flex: '0 0 240px' inline (for the desktop full-height
       column layout), and an inline style silently beats a plain
       stylesheet rule for the same property no matter what a media query
       says — that's what left the mobile nav bar stuck at a fixed 240px
       tall box with a big dead gap above the "Uitloggen" footer (the
       footer's marginTop:'auto' was consuming the leftover space in that
       stuck-tall box). !important is the one thing that beats an inline
       style, so it's required here, not optional cleanup. */
    .tfa-dash-sidebar {
      flex: none !important; width: 100%; min-height: auto !important; height: auto !important; position: static !important; align-self: auto !important; overflow: visible !important; padding: 14px 16px !important;
    }
    .tfa-dash-sidebar-brand { display: none; }
    /* One scrollable row instead of a three-line wrapped block. */
    .tfa-dash-nav { flex-direction: row !important; flex-wrap: nowrap; overflow-x: auto; margin-top: 0 !important; gap: 6px !important; scrollbar-width: none; }
    .tfa-dash-nav::-webkit-scrollbar { display: none; }
    .tfa-dash-navlink { padding: 10px 14px !important; white-space: nowrap; flex: 1 0 auto; justify-content: center; }
    .tfa-dash-nav { justify-content: space-between; }
    /* Same inline-vs-stylesheet issue as above: the footer div sets
       display:'flex' inline, which silently beat this rule without
       !important — the "Uitloggen / Login niet geconfigureerd" row was
       never actually hidden on mobile, it just sat there looking stray. */
    .tfa-dash-footer { display: none !important; }
    /* The 32px/36px desktop gutter around each page's main content reads
       as wasted margin on a 390px phone (roughly a fifth of the screen
       width gone on each side) — this is what's behind cards/tables
       visually "not filling the screen". Shared here so every /dashboard/*
       page's <main className="tfa-dash-main"> gets it in one place. */
    .tfa-dash-main { padding: 18px 16px !important; }
  }
  .tfa-dash-navlink { transition: background .15s ease, color .15s ease, box-shadow .15s ease; }
  /* Soft gold glow on hover — per Karim's note that it wasn't obvious the
     sidebar links (and anything else clickable) actually are clickable.
     Brighter/wider than the plain background tint alone so it reads as an
     actual glow against the dark #1D1D1D sidebar, not just a shade change. */
  .tfa-dash-navlink:hover { background: rgba(255,255,255,.08); color: #FFFFFF; box-shadow: inset 0 0 0 1px rgba(230,200,88,.4), 0 0 14px rgba(230,200,88,.35); }
  .tfa-dash-navlink--active:hover { background: rgba(230,200,88,.24); color: #FFFFFF; }
  .tfa-dash-navlink:focus-visible { outline: 2px solid #E6C858; outline-offset: 2px; }
  .tfa-dash-main button:focus-visible, .tfa-dash-main a:focus-visible, .tfa-dash-main select:focus-visible { outline: 2px solid #1D1D1D; outline-offset: 2px; }
  .tfa-dash-main { font-feature-settings: 'ss01', 'ss03'; }
`;
