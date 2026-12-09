// Service worker: shows push notifications and brings the app to the right
// brief when one is clicked. It does not cache anything.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'TFA SpotFlow', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'TFA SpotFlow';
  // Keep the app icon's badge right even while the app is closed.
  const setBadge = (async () => {
    try {
      if (typeof data.badge !== 'number' || !self.navigator) return;
      if (data.badge > 0 && self.navigator.setAppBadge) await self.navigator.setAppBadge(data.badge);
      else if (self.navigator.clearAppBadge) await self.navigator.clearAppBadge();
    } catch (e) { /* not supported */ }
  })();
  event.waitUntil(Promise.all([setBadge, self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || undefined, // same tag = replaces the older one instead of stacking
    data: { url: data.url || '/dashboard' },
  })]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/dashboard';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url && new URL(c.url).origin === self.location.origin && 'focus' in c) {
        await c.focus();
        if ('navigate' in c) { try { await c.navigate(url); } catch (e) { /* ignore */ } }
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
