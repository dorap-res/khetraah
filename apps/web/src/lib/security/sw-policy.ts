/**
 * Mirrors public/sw.js caching policy for unit testing and static verification.
 * Only public static assets are cacheable; API responses, signed media URLs,
 * and authenticated requests are strictly excluded.
 */

const PUBLIC_PREFIXES = ["/_next/static/", "/icons/", "/manifest.webmanifest"];
const SIGNED_QUERY_KEYS = new Set([
  "signature",
  "x-amz-signature",
  "x-amz-credential",
  "x-goog-signature",
  "token",
  "sig",
]);

export function isPublicStaticCacheable(
  urlString: string,
  method: string,
  headers: Record<string, string> = {}
): boolean {
  if (method.toUpperCase() !== "GET") return false;
  const headerKeys = Object.keys(headers).map((k) => k.toLowerCase());
  if (
    headerKeys.includes("authorization") ||
    headerKeys.includes("x-csrf-token") ||
    headerKeys.includes("cookie")
  ) {
    return false;
  }

  let url: URL;
  try {
    url = new URL(urlString, "https://khetraah.local");
  } catch {
    return false;
  }

  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/")) {
    return false;
  }

  for (const key of url.searchParams.keys()) {
    if (SIGNED_QUERY_KEYS.has(key.toLowerCase())) {
      return false;
    }
  }

  return PUBLIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

export function isResponseCacheable(cacheControlHeader: string | null): boolean {
  const cc = (cacheControlHeader ?? "").toLowerCase();
  if (cc.includes("private") || cc.includes("no-store")) {
    return false;
  }
  return true;
}
