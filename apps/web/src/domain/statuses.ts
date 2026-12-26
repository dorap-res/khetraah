export const WORK_ORDER_STATUSES = [
  'DRAFT',
  'AWAITING_PROVIDER',
  'CONFIRMED',
  'CANCELLED',
  'PARTIAL_COMPLETION',
  'DISPUTED',
  'COMPLETED',
] as const;

export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const SOIL_EVIDENCE_STATUSES = [
  'UPLOADED',
  'NEEDS_CORRECTION',
  'REVIEW_PENDING',
  'APPROVED',
  'REJECTED',
  'STALE_SOURCE',
] as const;

export type SoilEvidenceStatus = (typeof SOIL_EVIDENCE_STATUSES)[number];

export const SEED_EVIDENCE_STATUSES = [
  'MATCH_FOUND',
  'MISMATCH',
  'NO_RECORD_IN_SOURCE',
  'SOURCE_UNAVAILABLE',
  'UNREADABLE',
  'REVIEW_PENDING',
] as const;

export type SeedEvidenceStatus = (typeof SEED_EVIDENCE_STATUSES)[number];

export const WAREHOUSE_STATUSES = [
  'INQUIRY',
  'INTAKE_REQUESTED',
  'INTAKE_ACCEPTED',
  'INTAKE_REJECTED',
  'RECEIPT_VERIFIED',
] as const;

export type WarehouseStatus = (typeof WAREHOUSE_STATUSES)[number];

export const FINANCE_REFERRAL_STATUSES = [
  'NOT_SUBMITTED',
  'REFERRAL_DRAFT',
  'CONSENT_REQUIRED',
  'WITHDRAWN',
  'SUBMITTED_TO_PARTNER',
] as const;

export type FinanceReferralStatus = (typeof FINANCE_REFERRAL_STATUSES)[number];

export const PROVIDER_VERIFICATION_STATUSES = [
  'APPLIED',
  'EVIDENCE_PENDING',
  'VERIFIED',
  'SUSPENDED',
  'EXPIRED',
  'REJECTED',
] as const;

export type ProviderVerificationStatus = (typeof PROVIDER_VERIFICATION_STATUSES)[number];

export type DomainStatus =
  | WorkOrderStatus
  | SoilEvidenceStatus
  | SeedEvidenceStatus
  | WarehouseStatus
  | FinanceReferralStatus
  | ProviderVerificationStatus;

export type BadgeSeverity = 'verified' | 'info' | 'warning' | 'error';

export interface StatusBadgeSpec {
  readonly label: string;
  readonly severity: BadgeSeverity;
  readonly prefix: string;
  readonly countsAsOpenEvidence: boolean;
}

/**
 * Exhaustive compile-time status-to-severity map.
 * Adding any new status enum value without mapping it here fails TypeScript compilation.
 * Unverified states (NEEDS_CORRECTION, SOURCE_UNAVAILABLE, INTAKE_ACCEPTED, etc.)
 * must NEVER use `verified` severity.
 */
export const STATUS_BADGE_MAP = {
  // WorkOrderStatus
  DRAFT: {
    label: 'Draft · not ordered',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: false,
  },
  AWAITING_PROVIDER: {
    label: 'Awaiting provider acceptance',
    severity: 'warning',
    prefix: '…',
    countsAsOpenEvidence: false,
  },
  CONFIRMED: {
    label: 'Confirmed by provider',
    severity: 'verified',
    prefix: '✓',
    countsAsOpenEvidence: false,
  },
  CANCELLED: {
    label: 'Cancelled · breakdown',
    severity: 'error',
    prefix: '✕',
    countsAsOpenEvidence: false,
  },
  PARTIAL_COMPLETION: {
    label: 'Partial completion · review required',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: false,
  },
  DISPUTED: {
    label: 'Disputed · settlement paused',
    severity: 'error',
    prefix: '✕',
    countsAsOpenEvidence: false,
  },
  COMPLETED: {
    label: 'Completed · dual-party acknowledged',
    severity: 'verified',
    prefix: '✓',
    countsAsOpenEvidence: false,
  },

  // SoilEvidenceStatus
  UPLOADED: {
    label: 'Uploaded · unverified OCR',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: true,
  },
  NEEDS_CORRECTION: {
    label: 'Needs correction · unverified',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: true,
  },
  REVIEW_PENDING: {
    label: 'Qualified review pending',
    severity: 'warning',
    prefix: '…',
    countsAsOpenEvidence: true,
  },
  APPROVED: {
    label: 'Reviewed by qualified adviser',
    severity: 'verified',
    prefix: '✓',
    countsAsOpenEvidence: false,
  },
  REJECTED: {
    label: 'Rejected · cannot use',
    severity: 'error',
    prefix: '✕',
    countsAsOpenEvidence: false,
  },
  STALE_SOURCE: {
    label: 'Stale source · recheck required',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: true,
  },

  // SeedEvidenceStatus
  MATCH_FOUND: {
    label: 'Registry record matched (not physical certification)',
    severity: 'info',
    prefix: 'i',
    countsAsOpenEvidence: false,
  },
  MISMATCH: {
    label: 'Variety / lot mismatch (SEED-04)',
    severity: 'error',
    prefix: '✕',
    countsAsOpenEvidence: true,
  },
  NO_RECORD_IN_SOURCE: {
    label: 'No record in queried source',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: true,
  },
  SOURCE_UNAVAILABLE: {
    label: 'Official source unavailable',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: true,
  },
  UNREADABLE: {
    label: 'Label unreadable · rescan needed',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: true,
  },

  // WarehouseStatus
  INQUIRY: {
    label: 'Inquiry only · capacity not confirmed',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: false,
  },
  INTAKE_REQUESTED: {
    label: 'Awaiting warehouse intake decision',
    severity: 'warning',
    prefix: '…',
    countsAsOpenEvidence: false,
  },
  INTAKE_ACCEPTED: {
    label: 'Intake accepted · receipt not issued',
    severity: 'info',
    prefix: 'i',
    countsAsOpenEvidence: false,
  },
  INTAKE_REJECTED: {
    label: 'Intake rejected · no receipt',
    severity: 'error',
    prefix: '✕',
    countsAsOpenEvidence: false,
  },
  RECEIPT_VERIFIED: {
    label: 'Official repository receipt verified',
    severity: 'verified',
    prefix: '✓',
    countsAsOpenEvidence: false,
  },

  // FinanceReferralStatus
  NOT_SUBMITTED: {
    label: 'Not submitted · no lender referral',
    severity: 'info',
    prefix: 'i',
    countsAsOpenEvidence: false,
  },
  REFERRAL_DRAFT: {
    label: 'Referral draft · not sent',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: false,
  },
  CONSENT_REQUIRED: {
    label: 'Explicit consent required',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: false,
  },
  WITHDRAWN: {
    label: 'Consent withdrawn · sharing blocked',
    severity: 'error',
    prefix: '✕',
    countsAsOpenEvidence: false,
  },
  SUBMITTED_TO_PARTNER: {
    label: 'Submitted to named regulated partner',
    severity: 'info',
    prefix: 'i',
    countsAsOpenEvidence: false,
  },

  // ProviderVerificationStatus
  APPLIED: {
    label: 'Applied · not eligible',
    severity: 'warning',
    prefix: '!',
    countsAsOpenEvidence: false,
  },
  EVIDENCE_PENDING: {
    label: 'Provider evidence pending',
    severity: 'warning',
    prefix: '…',
    countsAsOpenEvidence: false,
  },
  VERIFIED: {
    label: 'Contract verified (scope-limited)',
    severity: 'verified',
    prefix: '✓',
    countsAsOpenEvidence: false,
  },
  SUSPENDED: {
    label: 'Suspended · blocked',
    severity: 'error',
    prefix: '✕',
    countsAsOpenEvidence: false,
  },
  EXPIRED: {
    label: 'Verification expired · blocked',
    severity: 'error',
    prefix: '✕',
    countsAsOpenEvidence: false,
  },
} as const satisfies Record<DomainStatus, StatusBadgeSpec>;

export function assertNever(value: never): never {
  throw new Error(`Unhandled domain status: ${String(value)}`);
}

export function getStatusBadge(status: DomainStatus): StatusBadgeSpec {
  const spec = STATUS_BADGE_MAP[status];
  if (!spec) {
    return assertNever(status as never);
  }
  return spec;
}

export function isOpenEvidenceStatus(status: DomainStatus): boolean {
  return getStatusBadge(status).countsAsOpenEvidence;
}

export function countOpenEvidenceCases(statuses: readonly DomainStatus[]): number {
  return statuses.filter((s) => isOpenEvidenceStatus(s)).length;
}
