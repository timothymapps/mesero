// MeseroPR service worker (T701): shows Web Push messages and opens the linked page on click.
// Payload: { title, body, url }. The url is only ever a same-origin relative path; anything else opens '/'.

const BACKSLASH = String.fromCharCode(92);

function hasControlOrBackslash(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 32 || c === 127 || s.charAt(i) === BACKSLASH) return true;
  }
  return false;
}

function safePath(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return '/';
  // Relative paths only: no protocol-relative "//host", no backslashes, no control characters.
  if (!raw.startsWith('/') || raw.startsWith('//') || hasControlOrBackslash(raw)) return '/';
  try {
    const url = new URL(raw, self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search + url.hash : '/';
  } catch (e) {
    return '/';
  }
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'MeseroPR';
  const body = typeof data.body === 'string' ? data.body : '';
  event.waitUntil(self.registration.showNotification(title, { body, data: { url: safePath(data.url) } }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        const clientUrl = new URL(client.url);
        if (clientUrl.origin !== self.location.origin) continue;
        await client.focus();
        if (clientUrl.href !== target.href && 'navigate' in client) {
          try {
            await client.navigate(target.href);
          } catch (e) {
            // Some clients refuse programmatic navigation; the focused tab stays where it is.
          }
        }
        return;
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
