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

/**
 * Pure mirror of public/sw.js allowlist so unit tests verify that service worker
 * caching never retains signed media URLs, private API responses, or auth headers.
 */
export function isCacheablePublicAsset(input: {
  url: string;
  method?: string;
  hasAuthHeader?: boolean;
  hasCookieHeader?: boolean;
}): boolean {
  if ((input.method ?? 'GET').toUpperCase() !== 'GET') return false;
  if (input.hasAuthHeader || input.hasCookieHeader) return false;
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(input.url)) return false;
  }
  const parsed = new URL(input.url, 'https://khetraah.local');
  return ALLOWED_PUBLIC_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix));
}
