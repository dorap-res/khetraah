/**
 * KhetRaah IndexedDB Non-Sensitive Draft Outbox (CH-04)
 *
 * Security & correctness invariants:
 * 1. Stores ONLY non-sensitive farmer drafts (task_draft, voice_transcript, support_ticket, soil_note).
 * 2. Explicitly rejects any payload containing auth material, OTPs, signed URLs, bank/KYC credentials, or PII fields.
 * 3. Enforces TTL (default 24 hours) and purges expired entries automatically.
 * 4. Generates and preserves a stable idempotencyKey per draft for manual retry on reconnect.
 * 5. Never auto-executes quotes or bookings offline; user must explicitly tap Retry when online.
 * 6. Wipes all local drafts immediately on logout (shared-phone safety).
 */

export type DraftKind = 'voice_transcript' | 'support_ticket' | 'soil_note';

export interface OutboxDraft {
  id: string;
  kind: DraftKind;
  idempotencyKey: string;
  payload: Record<string, string>;
  createdAt: number;
  expiresAt: number;
  status: 'NOT_SENT';
}

const DB_NAME = 'khetraah_draft_outbox_v1';
const STORE_NAME = 'drafts';
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

const FORBIDDEN_SENSITIVE_KEYS = new Set([
  'auth',
  'authorization',
  'token',
  'access_token',
  'refresh_token',
  'cookie',
  'otp',
  'pin',
  'password',
  'signed_url',
  'signedurl',
  'aadhaar',
  'pan',
  'bank_account',
  'ifsc',
  'kyc',
  'phone',
  'mobile',
]);

const FORBIDDEN_VALUE_PATTERNS = [
  /X-Amz-Signature=/i,
  /X-Goog-Signature=/i,
  /Bearer\s+[A-Za-z0-9._-]+/i,
];

export class SensitiveDataRejectedError extends Error {
  constructor(reason: string) {
    super(`Refused to store sensitive data in local IndexedDB outbox: ${reason}`);
    this.name = 'SensitiveDataRejectedError';
  }
}

export function assertNonSensitivePayload(payload: Record<string, string>): void {
  for (const [key, value] of Object.entries(payload)) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (FORBIDDEN_SENSITIVE_KEYS.has(normalized)) {
      throw new SensitiveDataRejectedError(`forbidden key "${key}"`);
    }
    if (typeof value === 'string') {
      for (const pattern of FORBIDDEN_VALUE_PATTERNS) {
        if (pattern.test(value)) {
          throw new SensitiveDataRejectedError(`forbidden value pattern in "${key}"`);
        }
      }
    }
  }
}

export function createIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function openOutboxDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveOutboxDraft(input: {
  kind: DraftKind;
  payload: Record<string, string>;
  idempotencyKey?: string;
  ttlMs?: number;
  nowMs?: number;
}): Promise<OutboxDraft> {
  assertNonSensitivePayload(input.payload);

  const now = input.nowMs ?? Date.now();
  const ttl = input.ttlMs ?? DEFAULT_TTL_MS;
  const idempotencyKey = input.idempotencyKey ?? createIdempotencyKey(input.kind);
  const draft: OutboxDraft = {
    id: createIdempotencyKey('draft'),
    kind: input.kind,
    idempotencyKey,
    payload: { ...input.payload },
    createdAt: now,
    expiresAt: now + ttl,
    status: 'NOT_SENT',
  };

  const db = await openOutboxDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(draft);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write draft'));
    });
  } finally {
    db.close();
  }

  return draft;
}

export async function listOutboxDrafts(nowMs = Date.now()): Promise<OutboxDraft[]> {
  const db = await openOutboxDb();
  try {
    const all = await new Promise<OutboxDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OutboxDraft[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to read drafts'));
    });

    const expiredIds: string[] = [];
    const valid: OutboxDraft[] = [];
    for (const draft of all) {
      if (draft.expiresAt <= nowMs) {
        expiredIds.push(draft.id);
      } else {
        valid.push(draft);
      }
    }

    if (expiredIds.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const id of expiredIds) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to purge expired drafts'));
      });
    }

    return valid.sort((a, b) => b.createdAt - a.createdAt);
  } finally {
    db.close();
  }
}

export async function removeOutboxDraft(id: string): Promise<void> {
  const db = await openOutboxDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete draft'));
    });
  } finally {
    db.close();
  }
}

export async function wipeOutboxOnLogout(): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    const db = await openOutboxDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to clear outbox'));
      });
    } finally {
      db.close();
    }
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      reg?.active?.postMessage({ type: 'LOGOUT_WIPE' });
    } catch {
      // Ignore if SW is not active
    }
  }
}
