export type StatusTone = "ok" | "warn" | "closed";

const OK_STATUSES = new Set([
  "ALLOWED",
  "APPROVED",
  "ACTIVE",
  "ENABLED",
  "CONFIRMED",
  "VERIFIED",
  "DISPATCHED",
  "COMPLETED",
  "PROCESSED",
  "UPDATED",
  "RELEASED",
  "SUCCESS",
  "SUCCEEDED",
  "OK",
  "PASS",
  "PASSED",
  "REVIEWED_BY_ADVISER",
]);

const CLOSED_STATUSES = new Set([
  "DENIED",
  "BLOCKED",
  "REVOKED",
  "WITHDRAWN",
  "FAILED",
  "FAIL",
  "ERROR",
  "REJECTED",
  "CANCELLED",
  "CANCELED",
  "EXPIRED",
  "DISABLED",
  "CLOSED",
  "HARD_CLOSED",
  "UNAVAILABLE",
  "SOURCE_UNAVAILABLE",
  "MISMATCH",
  "NO_OUTBOUND_REFERRAL",
  "BLOCKED_NO_OUTBOUND_REFERRAL",
  "SHARING_BLOCKED",
  "NOT_CONNECTED",
]);

const CLOSED_KEYWORDS = [
  "BLOCKED",
  "DENIED",
  "REVOKED",
  "FAILED",
  "UNAVAILABLE",
  "HARD_CLOSED",
  "NO_OUTBOUND_REFERRAL",
  "REJECTED",
  "EXPIRED",
  "WITHDRAWN",
  "CANCELLED",
  "CANCELED",
  "MISMATCH",
];

const WARN_STATUSES = new Set([
  "PENDING",
  "OPEN",
  "OPEN_ANTI_RETALIATION",
  "DRAFT",
  "DRAFT_NOT_SENT",
  "ESTIMATE",
  "HYPOTHETICAL",
  "NOT_SUBMITTED",
  "AWAITING",
  "AWAITING_PROVIDER",
  "REVIEW_PENDING",
  "MANUAL_PENDING",
  "NEEDS_CORRECTION",
  "INQUIRY",
  "RISK",
  "WARNING",
]);

function normalizeStatus(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s\-/]+/g, "_")
    .replace(/_+/g, "_");
}

/**
 * Explicit allowlist-based semantic status tone mapper.
 * Fail-closed precedence: denied/blocked/revoked/failed/unavailable -> "closed",
 * explicit allowlist of verified/approved outcomes -> "ok",
 * pending/open/estimate/draft and any unknown status -> "warn" (never green).
 */
export function statusTone(rawStatus: string): StatusTone {
  const normalized = normalizeStatus(rawStatus);
  if (!normalized) {
    return "warn";
  }

  if (
    CLOSED_STATUSES.has(normalized) ||
    CLOSED_KEYWORDS.some((kw) => normalized.includes(kw))
  ) {
    return "closed";
  }

  if (OK_STATUSES.has(normalized)) {
    return "ok";
  }

  if (WARN_STATUSES.has(normalized)) {
    return "warn";
  }

  return "warn";
}

export function statusPillClass(tone: StatusTone): string {
  switch (tone) {
    case "ok":
      return "pill-ok";
    case "closed":
      return "pill-closed";
    case "warn":
    default:
      return "pill-warn";
  }
}

export function statusSymbol(tone: StatusTone): string {
  switch (tone) {
    case "ok":
      return "✓";
    case "closed":
      return "✕";
    case "warn":
    default:
      return "!";
  }
}
