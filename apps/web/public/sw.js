// KhetRaah Service Worker — Public static asset cache ONLY.
// Guardrail (Buildbook Section 7): NEVER cache signed media URLs, private API
// responses, or authentication tokens/headers.

const STATIC_CACHE = 'khetraah-public-static-v1';
const ALLOWED_PUBLIC_PREFIXES = ['/_next/static/', '/manifest.webmanifest'];
const FORBIDDEN_PATTERNS = [
  /\/api\//i,
  /X-Amz-Signature/i,
  /Signature=/i,
  /signed/i,
  /token=/i,
  /auth/i,
  /\/media\/private/i,
];

function isPublicStaticRequest(urlString, request) {
  if (request.method !== 'GET') return false;
  if (request.headers.get('authorization') || request.headers.get('cookie')) return false;
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(urlString)) return false;
  }
  const url = new URL(urlString);
  return ALLOWED_PUBLIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (!isPublicStaticRequest(event.request.url, event.request)) {
    return;
  }
  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ||
        fetch(event.request).then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
    )
  );
});
