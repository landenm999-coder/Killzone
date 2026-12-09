/* Killzone service worker: Web Push + a light offline shell. No build step; keep it plain ES2020. */
const VERSION = 'kz-v1';
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const PRECACHE = ['/icons/icon-192.png', '/icons/badge-96.png', '/icons/icon.svg'];
// Never cache on a dev server (chunks change on every edit).
const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0B0D10"><title>Killzone · offline</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0D10;color:#E6E8EB;
font:13px/1.4 "IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(360px,100% - 32px);border:1px solid #222831;border-radius:6px;background:#111419}
header{padding:12px;border-bottom:1px solid #222831;font-weight:600}
p{margin:0;padding:12px;color:#8B93A1}
button{margin:0 12px 12px;height:28px;padding:0 10px;border-radius:4px;border:1px solid #222831;background:#171B21;color:#E6E8EB;font:inherit;cursor:pointer}
button:focus-visible{outline:2px solid #5B8CFF;outline-offset:2px}
</style></head><body><main><header>Offline</header>
<p>No connection. Prices, setups and alerts need the network. Pages you opened recently still load from cache.</p>
<button onclick="location.reload()">Retry</button></main></body></html>`;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || DEV) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // data is never cached

  // Hashed build assets and icons: cache first.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/fonts/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(STATIC_CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  // Pages: network first, fall back to the last copy, then the offline shell.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(PAGE_CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(async () => (await caches.match(req)) || new Response(OFFLINE_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } })),
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'Killzone', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Killzone';
  const tag = data.tag || undefined;
  const url = data.url || (tag && tag !== 'kz-test' ? `/setups/${encodeURIComponent(tag)}` : '/desk');
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    tag,
    renotify: !!tag,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    timestamp: data.t || Date.now(),
    data: { url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/desk', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        await client.focus();
        if ('navigate' in client) return client.navigate(target);
        return undefined;
      }
    }
    return self.clients.openWindow(target);
  })());
});
