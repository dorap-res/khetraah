import { describe, it, expect, beforeEach } from 'vitest';
import {
  STATUS_BADGE_MAP,
  WORK_ORDER_STATUSES,
  SOIL_EVIDENCE_STATUSES,
  SEED_EVIDENCE_STATUSES,
  WAREHOUSE_STATUSES,
  FINANCE_REFERRAL_STATUSES,
  PROVIDER_VERIFICATION_STATUSES,
  countOpenEvidenceCases,
  getStatusBadge,
  type DomainStatus,
  type StatusBadgeSpec,
} from '@/domain/statuses';
import {
  clearOutboxOnLogout,
  listDrafts,
  retryDraft,
  sanitizeDraftPayload,
  saveDraft,
} from '@/lib/outbox';
import { isCacheablePublicAsset } from '@/lib/swGuard';

describe('Exhaustive status-to-severity map (KR-10, KR-11, PRD 14.3)', () => {
  it('maps every domain status enum explicitly', () => {
    const allStatuses: DomainStatus[] = [
      ...WORK_ORDER_STATUSES,
      ...SOIL_EVIDENCE_STATUSES,
      ...SEED_EVIDENCE_STATUSES,
      ...WAREHOUSE_STATUSES,
      ...FINANCE_REFERRAL_STATUSES,
      ...PROVIDER_VERIFICATION_STATUSES,
    ];

    for (const status of allStatuses) {
      const spec = getStatusBadge(status);
      expect(spec.label.length).toBeGreaterThan(0);
      expect(['verified', 'info', 'warning', 'error']).toContain(spec.severity);
    }

    // Compile-time check: an unmapped status fails TypeScript compilation.
    type ExtendedStatus = DomainStatus | 'UNMAPPED_FUTURE_STATUS';
    // @ts-expect-error Missing UNMAPPED_FUTURE_STATUS must fail compile-time Record check
    const incompleteMap: Record<ExtendedStatus, StatusBadgeSpec> = STATUS_BADGE_MAP;
    expect(incompleteMap).toBeDefined();
  });

  it('never renders unverified evidence or intake states with verified severity', () => {
    const unverifiedStates: DomainStatus[] = [
      'DRAFT',
      'AWAITING_PROVIDER',
      'PARTIAL_COMPLETION',
      'UPLOADED',
      'NEEDS_CORRECTION',
      'REVIEW_PENDING',
      'STALE_SOURCE',
      'NO_RECORD_IN_SOURCE',
      'SOURCE_UNAVAILABLE',
      'UNREADABLE',
      'INQUIRY',
      'INTAKE_REQUESTED',
      'INTAKE_ACCEPTED',
      'REFERRAL_DRAFT',
      'CONSENT_REQUIRED',
    ];

    for (const status of unverifiedStates) {
      expect(getStatusBadge(status).severity).not.toBe('verified');
    }
  });

  it('counts NEEDS_CORRECTION and SOURCE_UNAVAILABLE in open evidence metrics', () => {
    expect(countOpenEvidenceCases(['NEEDS_CORRECTION', 'SOURCE_UNAVAILABLE'])).toBe(2);
    expect(countOpenEvidenceCases(['APPROVED', 'SOURCE_UNAVAILABLE'])).toBe(1);
    expect(countOpenEvidenceCases(['APPROVED', 'MATCH_FOUND'])).toBe(0);
  });
});

describe('IndexedDB draft outbox guardrails (KR-04, Buildbook Section 7)', () => {
  beforeEach(async () => {
    await clearOutboxOnLogout();
  });

  it('rejects sensitive keys, auth tokens, and signed media URLs', () => {
    expect(() => sanitizeDraftPayload({ authToken: 'abc' })).toThrow(/sensitive field/i);
    expect(() => sanitizeDraftPayload({ signedMediaUrl: 'https://example.com/x' })).toThrow(
      /sensitive field/i
    );
    expect(() => sanitizeDraftPayload({ privateApiResponse: '{}' })).toThrow(/sensitive field/i);
    expect(() =>
      sanitizeDraftPayload({
        note: 'https://bucket.example.com/card.jpg?X-Amz-Signature=deadbeef',
      })
    ).toThrow(/sensitive token or signed URL/i);
  });

  it('enforces TTL expiration and clears all drafts on logout', async () => {
    const t0 = 1_700_000_000_000;
    await saveDraft({
      surface: 'farmer',
      actionType: 'CONFIRM_QUOTE',
      label: 'Short TTL draft',
      payload: { quoteId: 'q1' },
      ttlMs: 1000,
      now: t0,
    });

    expect((await listDrafts({ surface: 'farmer', now: t0 + 500 })).length).toBe(1);
    expect((await listDrafts({ surface: 'farmer', now: t0 + 1500 })).length).toBe(0);

    await saveDraft({
      surface: 'farmer',
      actionType: 'CONFIRM_QUOTE',
      label: 'Logout cleanup draft',
      payload: { quoteId: 'q2' },
      now: t0,
    });
    expect((await listDrafts({ surface: 'farmer', now: t0 + 10 })).length).toBe(1);
    await clearOutboxOnLogout();
    expect((await listDrafts({ surface: 'farmer', now: t0 + 10 })).length).toBe(0);
  });

  it('reuses the exact same idempotency key on retry and forces review when quote revision is stale', async () => {
    const t0 = Date.parse('2026-12-31T10:00:00Z');
    const draft = await saveDraft({
      surface: 'farmer',
      actionType: 'CONFIRM_REPLACEMENT_QUOTE',
      label: 'Provider B confirmation',
      payload: { quoteId: 'quote_machine_b' },
      quoteRevision: 2,
      quoteExpiresAt: '2026-12-31T13:00:00Z',
      now: t0,
    });

    // Offline retry must be blocked
    const offlineAttempt = await retryDraft({
      draftId: draft.id,
      isOnline: false,
      currentQuoteRevision: 2,
      now: t0 + 1000,
      send: () => {
        throw new Error('Should not send while offline');
      },
    });
    expect(offlineAttempt.ok).toBe(false);
    if (!offlineAttempt.ok) expect(offlineAttempt.reason).toBe('OFFLINE');

    // Stale quote revision must force review
    const staleAttempt = await retryDraft({
      draftId: draft.id,
      isOnline: true,
      currentQuoteRevision: 3,
      now: t0 + 1000,
      send: () => {
        throw new Error('Should not send stale revision');
      },
    });
    expect(staleAttempt.ok).toBe(false);
    if (!staleAttempt.ok) {
      expect(staleAttempt.reason).toBe('STALE_REVISION_REQUIRES_REVIEW');
      expect(staleAttempt.draft?.status).toBe('RETRY_NEEDED_STALE');
    }

    // Valid revision sends with exact same idempotency key
    let sentKey = '';
    const okAttempt = await retryDraft({
      draftId: draft.id,
      isOnline: true,
      currentQuoteRevision: 2,
      now: t0 + 2000,
      send: (_d, key) => {
        sentKey = key;
      },
    });
    expect(okAttempt.ok).toBe(true);
    expect(sentKey).toBe(draft.idempotencyKey);
  });
});

describe('Service worker public-static-only cache guard', () => {
  it('allows public static assets and blocks private APIs, signed media URLs, and auth headers', () => {
    expect(isCacheablePublicAsset({ url: 'https://khetraah.local/_next/static/chunks/main.js' })).toBe(true);
    expect(isCacheablePublicAsset({ url: 'https://khetraah.local/manifest.webmanifest' })).toBe(true);
    expect(isCacheablePublicAsset({ url: 'https://khetraah.local/api/orders' })).toBe(false);
    expect(
      isCacheablePublicAsset({
        url: 'https://khetraah.local/_next/static/img.png?X-Amz-Signature=123',
      })
    ).toBe(false);
    expect(
      isCacheablePublicAsset({
        url: 'https://khetraah.local/_next/static/chunks/main.js',
        hasAuthHeader: true,
      })
    ).toBe(false);
  });
});
