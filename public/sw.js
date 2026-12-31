// OpenBattalion service worker.
// scripts/stamp-sw.mjs replaces the version placeholder in out/sw.js after `next build`.
// Saved armies live in localStorage and are never read or modified by this worker.
const CACHE_PREFIX = 'openbattalion-cache-';
const CACHE_NAME = `${CACHE_PREFIX}__OPENBATTALION_SW_VERSION__`;
const CORE_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
];

self.addEventListener('install', (event) => {
  // Do not call self.skipWaiting() unconditionally: wait for explicit SKIP_WAITING from the app
  // so open tabs never mix old HTML with a new release's content-hashed chunks.
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isCacheableResponse(response) {
  return response && response.status === 200 && response.type === 'basic';
}

function storeInCache(request, response) {
  const copy = response.clone();
  return caches
    .open(CACHE_NAME)
    .then((cache) => cache.put(request, copy))
    .catch(() => undefined);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;

  // Navigation: network-first, updating cached '/' on 200 OK, falling back offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheableResponse(response)) {
            event.waitUntil(storeInCache('/', response));
          }
          return response;
        })
        .catch(() =>
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.match('/'))
            .then((cached) => cached || Response.error())
        )
    );
    return;
  }

  // Content-hashed Next.js assets (JS, CSS, fonts, faction data chunks): cache-first.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((response) => {
            if (isCacheableResponse(response)) {
              event.waitUntil(storeInCache(request, response));
            }
            return response;
          });
        })
      )
    );
    return;
  }

  // Other same-origin static assets (icons, manifest): stale-while-revalidate.
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cached) => {
        const networkFetch = fetch(request).then((response) => {
          if (isCacheableResponse(response)) {
            event.waitUntil(storeInCache(request, response));
          }
          return response;
        });
        if (cached) {
          event.waitUntil(networkFetch.catch(() => undefined));
          return cached;
        }
        return networkFetch;
      })
    )
  );
});
