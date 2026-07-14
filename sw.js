/* BIK PWA service worker — canonical auto-updating template (bik/pwa-standard/sw-template.js).
   BUMP the -vN on every shell change → triggers the auto-reload in the inline bootstrap. */
const CACHE = 'mentra-v3';
const SHELL = [
  '/mentra/',
  '/mentra/index.html',
  '/mentra/manifest.json',
  '/mentra/style.css',
  '/mentra/app.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => {
  if (e.data === 'RESET') {
    caches.keys()
      .then(keys => Promise.all(keys.map(k => caches.delete(k))))
      .then(() => self.registration.unregister());
  }
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.pathname.includes('/api/') || url.pathname.endsWith('/health')) return;  // never cache backend
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })            // network-first
      .then(r => {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        return r;
      })
      .catch(() => caches.match(e.request))            // offline fallback
  );
});
