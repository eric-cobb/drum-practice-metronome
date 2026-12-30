// InThePocket service worker — makes the app work offline after one online
// visit (practice rooms often have no Wi-Fi). Hand-rolled, no build plugin:
//   • install: the page, its bundles and its fonts are saved up front, because
//     the first visit loads them before this worker can see the requests;
//   • navigations: network-first, falling back to the cached app shell;
//   • /assets/* (Vite's content-hashed bundles): cache-first — immutable;
//   • other same-origin GETs (icons, images): stale-while-revalidate.
// Analytics (/_vercel/*), Firebase sign-in pages (/__/*, proxied to Firebase
// by vercel.json) and cross-origin requests are never cached.
// Bump CACHE when this file's strategy changes; activation clears old caches.

const CACHE = 'itp-v3';
const SHELL = ['/manifest.webmanifest', '/favicon.png', '/icon-192.png'];

/** The hashed /assets/ files a page or stylesheet refers to. Read from the
 *  files themselves, since their names change with every build. */
function assetUrls(text) {
  return [...new Set(text.match(/\/assets\/[\w.-]+\.(?:js|css|woff2)/g) ?? [])];
}

/** Save everything the app needs to open offline. Any failure rejects, so the
 *  install fails and the browser tries again on the next visit, rather than
 *  leaving a half-saved app. */
async function precache() {
  const cache = await caches.open(CACHE);
  const page = await fetch('/', { cache: 'no-cache' });
  if (!cacheable(page)) throw new Error(`App page: ${page.status}`);
  const assets = assetUrls(await page.clone().text());
  await cache.addAll([...SHELL, ...assets]);
  for (const url of assets.filter((u) => u.endsWith('.css'))) {
    const css = await cache.match(url);
    await cache.addAll(assetUrls(await css.text()));
  }
  await cache.put('/', page);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache());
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
    // ignoreVary: a host may send `Vary: Origin`, and the page's script tag
    // sends an Origin that the copy saved at install doesn't have. The names
    // are content hashes, so any copy is the right one.
    event.respondWith(
      caches.match(request, { ignoreVary: true }).then(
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
