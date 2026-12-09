// InThePocket service worker — makes the app work offline after one online
// visit (practice rooms often have no Wi-Fi). Hand-rolled, no build plugin:
//   • navigations: network-first, falling back to the cached app shell;
//   • /assets/* (Vite's content-hashed bundles): cache-first — immutable;
//   • other same-origin GETs (icons, images): stale-while-revalidate.
// Analytics (/_vercel/*), Firebase sign-in pages (/__/*, proxied to Firebase
// by vercel.json) and cross-origin requests are never cached.
// Bump CACHE when this file's strategy changes; activation clears old caches.

const CACHE = 'itp-v2';
const SHELL = ['/', '/manifest.webmanifest', '/favicon.png', '/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function cacheable(response) {
  return response && response.ok && response.type === 'basic';
}

async function putInCache(request, response) {
  const cache = await caches.open(CACHE);
  await cache.put(request, response);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/_vercel/') ||
    url.pathname.startsWith('/__/')
  )
    return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (cacheable(res)) event.waitUntil(putInCache('/', res.clone()));
          return res;
        })
        .catch(async () => (await caches.match('/')) ?? Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((res) => {
            if (cacheable(res)) event.waitUntil(putInCache(request, res.clone()));
            return res;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((res) => {
          if (cacheable(res)) event.waitUntil(putInCache(request, res.clone()));
          return res;
        })
        .catch(() => hit ?? Response.error());
      return hit ?? network;
    }),
  );
});
