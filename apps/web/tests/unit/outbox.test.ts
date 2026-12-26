import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllDraftsOnLogout,
  evaluateQuoteDraftFreshness,
  listActiveDrafts,
  markDraftStatus,
  sanitizeDraftPayload,
  saveOfflineDraft,
} from "@/lib/offline/outbox";

describe("Offline IndexedDB outbox (CH-04)", () => {
  beforeEach(async () => {
    await clearAllDraftsOnLogout();
  });

  it("strips sensitive fields (auth tokens, signed URLs, PII) before storing drafts", () => {
    const clean = sanitizeDraftPayload({
      quote_id: "quote_machine_b",
      expected_revision: 2,
      token: "secret-jwt",
      authorization: "Bearer abc",
      signedUrl: "https://bucket.invalid/file?X-Amz-Signature=123",
      phone: "+919999999999",
      note: "Bearer leaked-token",
    });

    expect(clean).toEqual({
      quote_id: "quote_machine_b",
      expected_revision: 2,
    });
  });

  it("saves non-sensitive drafts in NOT_SENT_LOCAL_DRAFT state and preserves idempotency key", async () => {
    const now = 1_700_000_000_000;
    const saved = await saveOfflineDraft({
      id: "draft-1",
      kind: "QUOTE_CONFIRM_DRAFT",
      targetPath: "/quotes/quote_machine_b",
      idempotencyKey: "farmer-confirm-quote_machine_b-rev2",
      quoteRevision: 2,
      termsHash: "demo_hash_rev2",
      quoteExpiresAtIso: "2027-01-01T07:00:00Z",
      payload: { quote_id: "quote_machine_b", token: "should-be-stripped" },
      nowMs: now,
    });

    expect(saved.status).toBe("NOT_SENT_LOCAL_DRAFT");
    expect(saved.idempotencyKey).toBe("farmer-confirm-quote_machine_b-rev2");
    expect(saved.payload).not.toHaveProperty("token");

    const updated = await markDraftStatus("draft-1", "RETRY_FAILED", "Temporary timeout");
    expect(updated?.idempotencyKey).toBe("farmer-confirm-quote_machine_b-rev2");
    expect(updated?.retryCount).toBe(1);
  });

  it("purges expired drafts based on TTL and clears all drafts on logout", async () => {
    const now = 1_700_000_000_000;
    await saveOfflineDraft({
      id: "short-ttl",
      kind: "VOICE_TEXT_DRAFT",
      targetPath: "/assistant",
      idempotencyKey: "idem-short",
      payload: { text: "Need rotavator" },
      ttlMs: 1_000,
      nowMs: now,
    });
    await saveOfflineDraft({
      id: "long-ttl",
      kind: "VOICE_TEXT_DRAFT",
      targetPath: "/assistant",
      idempotencyKey: "idem-long",
      payload: { text: "Need 4 workers" },
      ttlMs: 60_000,
      nowMs: now,
    });

    const afterExpiry = await listActiveDrafts(now + 2_000);
    expect(afterExpiry.map((d) => d.id)).toEqual(["long-ttl"]);

    await clearAllDraftsOnLogout();
    const afterLogout = await listActiveDrafts(now + 2_000);
    expect(afterLogout).toHaveLength(0);
  });

  it("blocks execution of stale or expired offline quote confirmations into review", async () => {
    const draft = await saveOfflineDraft({
      id: "stale-quote",
      kind: "QUOTE_CONFIRM_DRAFT",
      targetPath: "/quotes/quote_machine_b",
      idempotencyKey: "farmer-confirm-rev2",
      quoteRevision: 2,
      termsHash: "demo_hash_rev2",
      payload: { quote_id: "quote_machine_b" },
    });

    const revChanged = evaluateQuoteDraftFreshness(draft, {
      revision: 3,
      terms_hash: "demo_hash_rev2",
      expires_at: "2027-01-01T07:00:00Z",
    });
    expect(revChanged).toEqual({ canExecute: false, reason: "QUOTE_REVISION_CHANGED" });

    const expired = evaluateQuoteDraftFreshness(
      draft,
      {
        revision: 2,
        terms_hash: "demo_hash_rev2",
        expires_at: "2020-01-01T00:00:00Z",
      },
      Date.parse("2026-12-31T12:00:00Z")
    );
    expect(expired).toEqual({ canExecute: false, reason: "QUOTE_EXPIRED" });

    const fresh = evaluateQuoteDraftFreshness(
      draft,
      {
        revision: 2,
        terms_hash: "demo_hash_rev2",
        expires_at: "2027-01-01T07:00:00Z",
      },
      Date.parse("2026-12-31T12:00:00Z")
    );
    expect(fresh).toEqual({ canExecute: true });
  });
});
