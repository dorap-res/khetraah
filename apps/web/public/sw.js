// KhetRaah PWA Service Worker — Public Static Assets ONLY
// Security invariant: NEVER cache /api/, signed media URLs, auth/deep-link routes, or private responses.

const CACHE_NAME = 'khetraah-public-static-v1';

const PUBLIC_STATIC_PREFIXES = [
  '/_next/static/',
  '/icons/',
  '/fonts/',
];

const PUBLIC_STATIC_EXACT = new Set([
  '/manifest.webmanifest',
]);

const FORBIDDEN_PATTERNS = [
  '/api/',
  '/dl/',
  '/auth/',
  '/media/',
  'X-Amz-Signature',
  'X-Goog-Signature',
  'signature=',
  'token=',
];

function isPublicStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  const full = url.pathname + url.search;
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (full.includes(pattern)) return false;
  }
  if (PUBLIC_STATIC_EXACT.has(url.pathname)) return true;
  return PUBLIC_STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['/manifest.webmanifest', '/icons/icon-192.svg']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'LOGOUT_WIPE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))),
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!isPublicStaticAsset(url)) {
    // Strictly network-only for all API, HTML, auth, and media requests.
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      });
    }),
  );
});
