/**
 * KhetRaah Harvest Ledger Service Worker
 * Security rule: Cache ONLY public static assets (/_next/static/, /icons/, /manifest.webmanifest).
 * NEVER cache /api/, signed media URLs, private responses, or authentication tokens.
 */
const STATIC_CACHE = "khetraah-public-static-v1";
const PUBLIC_PREFIXES = ["/_next/static/", "/icons/", "/manifest.webmanifest"];
const SIGNED_QUERY_KEYS = [
  "signature",
  "x-amz-signature",
  "x-amz-credential",
  "x-goog-signature",
  "token",
  "sig",
];

function isPublicStaticCacheable(urlString, method, hasAuthHeader) {
  if (method !== "GET" || hasAuthHeader) return false;
  let url;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/")) {
    return false;
  }
  for (const key of url.searchParams.keys()) {
    if (SIGNED_QUERY_KEYS.includes(key.toLowerCase())) {
      return false;
    }
  }
  return PUBLIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      cache.addAll(["/manifest.webmanifest", "/icons/icon-192.svg", "/icons/icon-512.svg"])
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const hasAuth = req.headers.has("authorization") || req.headers.has("x-csrf-token");
  if (!isPublicStaticCacheable(req.url, req.method, hasAuth)) {
    return;
  }
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        const cc = (res.headers.get("cache-control") || "").toLowerCase();
        if (res.ok && !cc.includes("private") && !cc.includes("no-store")) {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
