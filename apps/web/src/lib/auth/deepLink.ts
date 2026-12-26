/**
 * Shared deep-link and URL hygiene helpers (reused by Milestone 1 & Milestone 2).
 * Security invariant: Telegram deep links use short-lived opaque tokens only;
 * private user fields MUST NEVER appear in URLs.
 */

export const FORBIDDEN_URL_PARAMS = new Set([
  'phone',
  'mobile',
  'farmer_id',
  'account_id',
  'user_id',
  'name',
  'farmer_name',
  'otp',
  'code',
  'amount',
  'total_paise',
  'aadhaar',
  'pan',
  'email',
  'token',
  'secret',
  'session',
  'signed_url',
]);

export function findForbiddenUrlParams(searchParams: URLSearchParams): string[] {
  const found: string[] = [];
  for (const key of searchParams.keys()) {
    if (FORBIDDEN_URL_PARAMS.has(key.toLowerCase())) {
      found.push(key);
    }
  }
  return found;
}

export function stripForbiddenUrlParams(url: URL): { cleanedUrl: URL; removed: string[] } {
  const cleanedUrl = new URL(url.toString());
  const removed = findForbiddenUrlParams(cleanedUrl.searchParams);
  for (const key of removed) {
    cleanedUrl.searchParams.delete(key);
  }
  return { cleanedUrl, removed };
}

export function isValidOpaqueToken(token: string): boolean {
  return /^[a-zA-Z0-9_-]{8,128}$/.test(token);
}

export const PENDING_DEEP_LINK_STORAGE_KEY = 'khetraah_pending_dl_token';
