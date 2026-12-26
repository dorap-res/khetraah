/**
 * Security guardrails for deep links and external PSP / regulated lender links.
 * - Deep links MUST require authentication, have a valid non-expired `exp` timestamp,
 *   and contain ZERO private parameters in the URL.
 * - External PSP and regulated lender URLs MUST match the explicit approved host allowlist.
 */

export const FORBIDDEN_URL_PARAMS = new Set([
  "phone",
  "mobile",
  "token",
  "access_token",
  "auth",
  "otp",
  "aadhaar",
  "pan",
  "account",
  "account_number",
  "email",
  "secret",
  "receipt_ref",
  "kfs_token",
  "password",
  "pin",
]);

export const APPROVED_PSP_HOSTS = new Set([
  "pay.example.invalid",
  "checkout.razorpay.com",
  "payments.npci.org.in",
]);

export const APPROVED_LENDER_HOSTS = new Set([
  "lender.example.invalid",
  "nabard.org",
]);

export interface DeepLinkValidationResult {
  valid: boolean;
  reason?:
    | "UNAUTHENTICATED"
    | "INVALID_URL"
    | "MISSING_EXPIRY"
    | "EXPIRED"
    | "PRIVATE_PARAM_DETECTED";
  offendingParam?: string;
}

export function validateDeepLink(
  urlString: string,
  options: { isAuthenticated: boolean; nowMs?: number }
): DeepLinkValidationResult {
  if (!options.isAuthenticated) {
    return { valid: false, reason: "UNAUTHENTICATED" };
  }
  let url: URL;
  try {
    url = new URL(urlString, "https://khetraah.local");
  } catch {
    return { valid: false, reason: "INVALID_URL" };
  }

  for (const key of url.searchParams.keys()) {
    if (FORBIDDEN_URL_PARAMS.has(key.toLowerCase())) {
      return {
        valid: false,
        reason: "PRIVATE_PARAM_DETECTED",
        offendingParam: key,
      };
    }
  }

  const expRaw = url.searchParams.get("exp");
  if (!expRaw) {
    return { valid: false, reason: "MISSING_EXPIRY" };
  }
  const expSeconds = Number(expRaw);
  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (!Number.isFinite(expSeconds) || expSeconds <= nowSeconds) {
    return { valid: false, reason: "EXPIRED" };
  }

  return { valid: true };
}

export function isApprovedExternalUrl(
  urlString: string,
  kind: "PSP" | "LENDER"
): boolean {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") {
    return false;
  }
  for (const key of url.searchParams.keys()) {
    if (FORBIDDEN_URL_PARAMS.has(key.toLowerCase())) {
      return false;
    }
  }
  const allowlist = kind === "PSP" ? APPROVED_PSP_HOSTS : APPROVED_LENDER_HOSTS;
  return allowlist.has(url.hostname.toLowerCase());
}
