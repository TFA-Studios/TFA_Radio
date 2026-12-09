// Push notifications for staff, sent through the browser's own push service
// (works for the installed app and for a browser tab, even when the app is
// closed). Same philosophy as lib/slack.js: it never throws, and it is a
// silent no-op until the VAPID keys are set.
//
// Setup (once): run `npx web-push generate-vapid-keys`, then in Vercel add
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (e.g. mailto:you@tfa.studio)
// and redeploy. Everybody then switches notifications on once per device from
// the bell on the dashboard.
import { wantsCategory } from './pushTargets.js';

const PUBLIC = process.env.VAPID_PUBLIC_KEY || '';
const PRIVATE = process.env.VAPID_PRIVATE_KEY || '';
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:karim@tfa.studio';

export const PUSH_CATEGORIES = ['check', 'other'];
export function pushEnabled() { return !!(PUBLIC && PRIVATE); }
export function pushPublicKey() { return PUBLIC; }

let configured = false;
let webpush = null;
async function configure() {
  if (configured) return true;
  if (!pushEnabled()) return false;
  try {
    const mod = await import('web-push'); webpush = mod.default || mod; webpush.setVapidDetails(SUBJECT, PUBLIC, PRIVATE); configured = true; } catch (e) { console.error('[push] bad VAPID config:', e && e.message); }
  return configured;
}

export { wantsCategory };

// payload: { title, body, url, tag }. category: 'check' (scripts to look at)
// or 'other' (feedback, confirmations).
export async function pushToStaff(category, payload) {
  if (!(await configure())) return;
  const { listPushSubs, deletePushSub } = await import('./db.js');
  try {
    const subs = (await listPushSubs()).filter((s) => wantsCategory(s, category));
    if (!subs.length) return;
    // Each device also gets its own person's number for the app icon badge, so it
    // is right even while the app is closed.
    const { listBriefs, listSeenBy } = await import('./db.js');
    const { withPersonalSeen } = await import('./seenState.js');
    const { attentionCount } = await import('./attention.js');
    const briefs = await listBriefs();
    const counts = new Map();
    for (const key of new Set(subs.map((s) => s.userKey || 'local'))) {
      try { counts.set(key, attentionCount(withPersonalSeen(briefs, await listSeenBy(key)))); } catch (e) { /* no badge for this one */ }
    }
    const bodyFor = (s) => JSON.stringify({ title: payload.title || 'TFA SpotFlow', body: payload.body || '', url: payload.url || '/dashboard', tag: payload.tag || '', badge: counts.has(s.userKey || 'local') ? counts.get(s.userKey || 'local') : undefined });
    await Promise.race([
      Promise.all(subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, bodyFor(s), { TTL: 60 * 60 * 24, timeout: 5000 });
        } catch (err) {
          // 404/410: the device unsubscribed or the browser dropped it.
          if (err && (err.statusCode === 404 || err.statusCode === 410)) await deletePushSub(s.endpoint).catch(() => {});
          else console.error('[push] send failed:', err && (err.statusCode || err.message));
        }
      })),
      new Promise((resolve) => setTimeout(resolve, 6000)),
    ]);
  } catch (err) {
    console.error('[push] pushToStaff failed:', err && err.message);
  }
}

// A deep link that opens one brief on the dashboard.
export function briefUrl(dashboardUrl, briefId) {
  try {
    const u = new URL(dashboardUrl || 'http://x/dashboard');
    return (dashboardUrl ? u.origin : '') + '/dashboard?brief=' + encodeURIComponent(briefId);
  } catch (e) { return '/dashboard?brief=' + encodeURIComponent(briefId); }
}
