/**
 * KhetRaah Harvest Ledger Service Worker
 * Security & privacy boundary (Buildbook Section 7):
 * - Caches ONLY explicit public static assets.
 * - NEVER caches signed media URLs, private API responses, or auth tokens.
 */
const STATIC_CACHE = 'khetraah-static-v1';
const PUBLIC_STATIC_ASSETS = ['/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PUBLIC_STATIC_ASSETS)),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== STATIC_CACHE).map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

function isPublicStaticRequest(request) {
  if (request.method !== 'GET') return false;
  if (request.headers.has('authorization')) return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/api/')) return false;
  const qs = url.search.toLowerCase();
  if (
    qs.includes('signature=') ||
    qs.includes('token=') ||
    qs.includes('x-amz-') ||
    qs.includes('signed')
  ) {
    return false;
  }
  return PUBLIC_STATIC_ASSETS.includes(url.pathname);
}

self.addEventListener('fetch', (event) => {
  if (!isPublicStaticRequest(event.request)) {
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request)),
  );
});
