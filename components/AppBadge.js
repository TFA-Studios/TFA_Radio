'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

// Keeps the installed app's icon badge right on every dashboard page except
// the main dashboard (which updates it live from its own data). Asks the
// server for this person's number now, every minute, and when the window
// comes back into focus.
export default function AppBadge() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === '/dashboard' || typeof navigator === 'undefined' || !navigator.setAppBadge) return undefined;
    let alive = true;
    const update = async () => {
      try {
        const res = await fetch('/api/dashboard/attention', { cache: 'no-store' });
        if (!res.ok || !alive) return;
        const { count } = await res.json();
        if (count > 0) await navigator.setAppBadge(count); else await navigator.clearAppBadge();
      } catch (e) { /* not supported or offline */ }
    };
    update();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') update(); }, 60000);
    const onVis = () => { if (document.visibilityState === 'visible') update(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => { alive = false; clearInterval(iv); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); };
  }, [pathname]);
  return null;
}
