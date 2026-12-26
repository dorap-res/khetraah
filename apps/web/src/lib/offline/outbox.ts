/**
 * IndexedDB Non-Sensitive Draft & Outbox Store (CH-04).
 *
 * Guardrails:
 * 1. Stores ONLY non-sensitive local draft fields (rejects auth tokens, signed URLs, PII secrets).
 * 2. Every draft has an explicit TTL and is purged once expired.
 * 3. `clearAllDraftsOnLogout()` wipes the entire IndexedDB store on logout.
 * 4. Preserves the exact `idempotencyKey` across manual retries for the same action.
 * 5. Blocks execution of cached offline quotes/revisions if expired or revision changed (`CH-04`),
 *    forcing the user to review the refreshed quote instead of executing stale terms.
 * 6. Never fabricates "sent" or "confirmed" state — drafts remain `NOT_SENT_LOCAL_DRAFT`.
 */

const DB_NAME = "khetraah-offline-outbox-v1";
const STORE_NAME = "drafts";
const DB_VERSION = 1;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const FORBIDDEN_DRAFT_KEYS = new Set([
  "authorization",
  "token",
  "accessToken",
  "refreshToken",
  "cookie",
  "sessionId",
  "otp",
  "password",
  "pin",
  "signedUrl",
  "signed_url",
  "presignedUrl",
  "aadhaar",
  "pan",
  "phone",
]);

export type DraftKind =
  | "QUOTE_CONFIRM_DRAFT"
  | "VOICE_TEXT_DRAFT"
  | "SOIL_CORRECTION_DRAFT"
  | "SUPPORT_TICKET_DRAFT";

export type DraftStatus =
  | "NOT_SENT_LOCAL_DRAFT"
  | "STALE_REQUIRES_REVIEW"
  | "RETRY_FAILED";

export interface OutboxDraft {
  id: string;
  kind: DraftKind;
  targetPath: string;
  idempotencyKey: string;
  status: DraftStatus;
  createdAtMs: number;
  expiresAtMs: number;
  quoteRevision?: number;
  quoteExpiresAtIso?: string;
  termsHash?: string;
  payload: Record<string, string | number | boolean>;
  retryCount: number;
  lastError?: string;
}

export function sanitizeDraftPayload(
  raw: Record<string, unknown>
): Record<string, string | number | boolean> {
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (FORBIDDEN_DRAFT_KEYS.has(key) || FORBIDDEN_DRAFT_KEYS.has(key.toLowerCase())) {
      continue;
    }
    if (typeof value === "string") {
      if (
        value.includes("X-Amz-Signature") ||
        value.includes("X-Goog-Signature") ||
        value.toLowerCase().startsWith("bearer ")
      ) {
        continue;
      }
      clean[key] = value;
    } else if (typeof value === "number" || typeof value === "boolean") {
      clean[key] = value;
    }
  }
  return clean;
}

export interface StaleCheckResult {
  canExecute: boolean;
  reason?: "QUOTE_REVISION_CHANGED" | "QUOTE_EXPIRED" | "TERMS_HASH_MISMATCH";
}

/**
 * CH-04 guard: blocks execution of cached offline quote confirmations when the
 * quote revision, expiry, or terms hash no longer matches the current server state.
 */
export function evaluateQuoteDraftFreshness(
  draft: OutboxDraft,
  currentQuote: {
    revision: number;
    terms_hash: string;
    expires_at: string;
  },
  nowMs: number = Date.now()
): StaleCheckResult {
  if (draft.quoteRevision !== undefined && draft.quoteRevision !== currentQuote.revision) {
    return { canExecute: false, reason: "QUOTE_REVISION_CHANGED" };
  }
  if (draft.termsHash !== undefined && draft.termsHash !== currentQuote.terms_hash) {
    return { canExecute: false, reason: "TERMS_HASH_MISMATCH" };
  }
  const expMs = Date.parse(currentQuote.expires_at);
  if (!Number.isNaN(expMs) && expMs <= nowMs) {
    return { canExecute: false, reason: "QUOTE_EXPIRED" };
  }
  return { canExecute: true };
}

function openOutboxDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this environment"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open outbox DB"));
  });
}

export async function saveOfflineDraft(input: {
  id: string;
  kind: DraftKind;
  targetPath: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  quoteRevision?: number;
  quoteExpiresAtIso?: string;
  termsHash?: string;
  ttlMs?: number;
  nowMs?: number;
}): Promise<OutboxDraft> {
  const now = input.nowMs ?? Date.now();
  const draft: OutboxDraft = {
    id: input.id,
    kind: input.kind,
    targetPath: input.targetPath,
    idempotencyKey: input.idempotencyKey,
    status: "NOT_SENT_LOCAL_DRAFT",
    createdAtMs: now,
    expiresAtMs: now + (input.ttlMs ?? DEFAULT_TTL_MS),
    quoteRevision: input.quoteRevision,
    quoteExpiresAtIso: input.quoteExpiresAtIso,
    termsHash: input.termsHash,
    payload: sanitizeDraftPayload(input.payload),
    retryCount: 0,
  };

  const db = await openOutboxDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(draft);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return draft;
  } finally {
    db.close();
  }
}

export async function listActiveDrafts(nowMs: number = Date.now()): Promise<OutboxDraft[]> {
  const db = await openOutboxDb();
  try {
    const all = await new Promise<OutboxDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OutboxDraft[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    const expiredIds = all.filter((d) => d.expiresAtMs <= nowMs).map((d) => d.id);
    if (expiredIds.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        for (const id of expiredIds) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    return all.filter((d) => d.expiresAtMs > nowMs);
  } finally {
    db.close();
  }
}

export async function markDraftStatus(
  id: string,
  status: DraftStatus,
  lastError?: string
): Promise<OutboxDraft | null> {
  const db = await openOutboxDb();
  try {
    const existing = await new Promise<OutboxDraft | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as OutboxDraft | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!existing) return null;

    const updated: OutboxDraft = {
      ...existing,
      status,
      retryCount: status === "RETRY_FAILED" ? existing.retryCount + 1 : existing.retryCount,
      lastError,
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return updated;
  } finally {
    db.close();
  }
}

export async function removeDraft(id: string): Promise<void> {
  const db = await openOutboxDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function clearAllDraftsOnLogout(): Promise<void> {
  const db = await openOutboxDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
