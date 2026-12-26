export type OutboxSurface = 'farmer' | 'provider' | 'ops' | 'help';

export type OutboxDraftStatus = 'DRAFT_NOT_SENT' | 'RETRY_NEEDED_STALE' | 'SENT';

export interface OutboxDraft {
  id: string;
  idempotencyKey: string;
  surface: OutboxSurface;
  actionType: string;
  label: string;
  payload: Record<string, string | number | boolean | null>;
  quoteRevision?: number;
  quoteExpiresAt?: string;
  createdAt: number;
  expiresAt: number;
  status: OutboxDraftStatus;
  attempts: number;
}

export interface SaveDraftInput {
  surface: OutboxSurface;
  actionType: string;
  label: string;
  payload: Record<string, unknown>;
  quoteRevision?: number;
  quoteExpiresAt?: string;
  ttlMs?: number;
  idempotencyKey?: string;
  now?: number;
}

export type RetryDraftResult =
  | { ok: true; draft: OutboxDraft; idempotencyKey: string }
  | {
      ok: false;
      reason: 'OFFLINE' | 'NOT_FOUND' | 'TTL_EXPIRED' | 'STALE_REVISION_REQUIRES_REVIEW';
      draft?: OutboxDraft;
    };

const DB_NAME = 'khetraah-draft-outbox';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
export const DEFAULT_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

const FORBIDDEN_KEY_PATTERN =
  /(auth|token|cookie|password|secret|signed[_-]?url|signed[_-]?media|private[_-]?api|otp|aadhaar|pin|bearer|session)/i;

const FORBIDDEN_VALUE_PATTERN =
  /(X-Amz-Signature=|Signature=|Bearer\s+[A-Za-z0-9._-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/i;

/**
 * Guardrail (Buildbook Section 7):
 * IndexedDB drafts must NEVER cache signed media URLs, private API responses,
 * or authentication tokens/credentials.
 */
export function sanitizeDraftPayload(
  raw: Record<string, unknown>
): Record<string, string | number | boolean | null> {
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (FORBIDDEN_KEY_PATTERN.test(key)) {
      throw new Error(
        `Refused to cache sensitive field "${key}" in local IndexedDB draft outbox.`
      );
    }
    if (typeof value === 'string' && FORBIDDEN_VALUE_PATTERN.test(value)) {
      throw new Error(
        `Refused to cache sensitive token or signed URL in field "${key}" of local draft outbox.`
      );
    }
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      clean[key] = value;
    } else {
      throw new Error(
        `Draft payload field "${key}" must be a non-sensitive primitive value.`
      );
    }
  }
  return clean;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// In-memory fallback for non-browser unit tests (Vitest node environment)
const memoryStore = new Map<string, OutboxDraft>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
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

async function putRecord(draft: OutboxDraft): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.set(draft.id, draft);
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to persist draft'));
  });
  db.close();
}

async function deleteRecord(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.delete(id);
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete draft'));
  });
  db.close();
}

async function getAllRecords(): Promise<OutboxDraft[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryStore.values());
  }
  const db = await openDb();
  const records = await new Promise<OutboxDraft[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as OutboxDraft[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to read drafts'));
  });
  db.close();
  return records;
}

export async function saveDraft(input: SaveDraftInput): Promise<OutboxDraft> {
  const cleanPayload = sanitizeDraftPayload(input.payload);
  const now = input.now ?? Date.now();
  const ttlMs = input.ttlMs ?? DEFAULT_DRAFT_TTL_MS;
  const idempotencyKey = input.idempotencyKey ?? generateIdempotencyKey();
  const draft: OutboxDraft = {
    id: `draft-${idempotencyKey}`,
    idempotencyKey,
    surface: input.surface,
    actionType: input.actionType,
    label: input.label,
    payload: cleanPayload,
    quoteRevision: input.quoteRevision,
    quoteExpiresAt: input.quoteExpiresAt,
    createdAt: now,
    expiresAt: now + ttlMs,
    status: 'DRAFT_NOT_SENT',
    attempts: 0,
  };
  await putRecord(draft);
  return draft;
}

export async function listDrafts(options?: {
  surface?: OutboxSurface;
  now?: number;
}): Promise<OutboxDraft[]> {
  const now = options?.now ?? Date.now();
  const all = await getAllRecords();
  const active: OutboxDraft[] = [];
  for (const draft of all) {
    if (draft.expiresAt <= now) {
      await deleteRecord(draft.id);
      continue;
    }
    if (!options?.surface || draft.surface === options.surface) {
      active.push(draft);
    }
  }
  return active.sort((a, b) => b.createdAt - a.createdAt);
}

export async function retryDraft(params: {
  draftId: string;
  isOnline: boolean;
  currentQuoteRevision?: number;
  now?: number;
  send: (draft: OutboxDraft, idempotencyKey: string) => Promise<void> | void;
}): Promise<RetryDraftResult> {
  if (!params.isOnline) {
    return { ok: false, reason: 'OFFLINE' };
  }
  const now = params.now ?? Date.now();
  const all = await getAllRecords();
  const draft = all.find((d) => d.id === params.draftId);
  if (!draft) {
    return { ok: false, reason: 'NOT_FOUND' };
  }
  if (draft.expiresAt <= now) {
    await deleteRecord(draft.id);
    return { ok: false, reason: 'TTL_EXPIRED' };
  }

  const isRevisionStale =
    draft.quoteRevision !== undefined &&
    params.currentQuoteRevision !== undefined &&
    draft.quoteRevision !== params.currentQuoteRevision;

  const isQuoteExpired =
    draft.quoteExpiresAt !== undefined && Date.parse(draft.quoteExpiresAt) <= now;

  if (isRevisionStale || isQuoteExpired) {
    const staleDraft: OutboxDraft = {
      ...draft,
      status: 'RETRY_NEEDED_STALE',
      attempts: draft.attempts + 1,
    };
    await putRecord(staleDraft);
    return {
      ok: false,
      reason: 'STALE_REVISION_REQUIRES_REVIEW',
      draft: staleDraft,
    };
  }

  // Send with the EXACT SAME idempotency key to prevent duplicate orders.
  await params.send(draft, draft.idempotencyKey);
  const sentDraft: OutboxDraft = {
    ...draft,
    status: 'SENT',
    attempts: draft.attempts + 1,
  };
  await deleteRecord(draft.id);
  return {
    ok: true,
    draft: sentDraft,
    idempotencyKey: draft.idempotencyKey,
  };
}

export async function clearOutboxOnLogout(): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.clear();
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to clear outbox on logout'));
  });
  db.close();
}
