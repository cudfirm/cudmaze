/* CUDMAZE service worker. Rules that matter for correctness:
   1. /api/* is NEVER cached or intercepted — listing expiry and permissions are decided by the server on every request.
   2. HTML is network-first so users always get the latest app; the cached copy is only an offline fallback.
   3. Static assets (css/js/fonts/img) are stale-while-revalidate. Bump VERSION to drop old caches. */
const VERSION = 'cm-v3';
const SHELL = ['/', '/css/app.css', '/css/icons.css', '/js/theme-init.js', '/js/app/main.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request; const u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/legacy/')) return;
  if (r.mode === 'navigate') { e.respondWith(fetch(r).then((res) => { const cp = res.clone(); caches.open(VERSION).then((c) => c.put('/', cp)); return res; }).catch(() => caches.match('/'))); return; }
  e.respondWith(caches.open(VERSION).then(async (c) => { const hit = await c.match(r); const net = fetch(r).then((res) => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => hit); return hit || net; }));
});
