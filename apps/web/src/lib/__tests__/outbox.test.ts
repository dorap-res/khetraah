import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  listOutboxDrafts,
  saveOutboxDraft,
  SensitiveDataRejectedError,
  wipeOutboxOnLogout,
} from '@/lib/offline/outbox';

describe('IndexedDB non-sensitive draft outbox (CH-04)', () => {
  beforeEach(async () => {
    await wipeOutboxOnLogout();
  });

  it('stores non-sensitive drafts with NOT_SENT status and stable idempotencyKey', async () => {
    const saved = await saveOutboxDraft({
      kind: 'voice_transcript',
      payload: { text: 'Need rotavator Friday', locale: 'mr-IN' },
      idempotencyKey: 'voice-idem-123',
    });

    expect(saved.status).toBe('NOT_SENT');
    expect(saved.idempotencyKey).toBe('voice-idem-123');

    const drafts = await listOutboxDrafts();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].idempotencyKey).toBe('voice-idem-123');
    expect(drafts[0].payload.text).toBe('Need rotavator Friday');
  });

  it('rejects sensitive keys and signed URLs from being stored locally', async () => {
    await expect(
      saveOutboxDraft({
        kind: 'support_ticket',
        payload: { summary: 'Help', otp: '123456' },
      }),
    ).rejects.toThrow(SensitiveDataRejectedError);

    await expect(
      saveOutboxDraft({
        kind: 'soil_note',
        payload: { note: 'https://storage.example/file?X-Amz-Signature=secret' },
      }),
    ).rejects.toThrow(SensitiveDataRejectedError);

    const drafts = await listOutboxDrafts();
    expect(drafts).toHaveLength(0);
  });

  it('purges expired drafts according to TTL', async () => {
    const t0 = 1_700_000_000_000;
    await saveOutboxDraft({
      kind: 'voice_transcript',
      payload: { text: 'Expiring draft' },
      ttlMs: 1_000,
      nowMs: t0,
    });

    expect(await listOutboxDrafts(t0 + 500)).toHaveLength(1);
    expect(await listOutboxDrafts(t0 + 1_500)).toHaveLength(0);
  });

  it('wipes all local drafts on logout', async () => {
    await saveOutboxDraft({
      kind: 'support_ticket',
      payload: { category: 'BOOKING', summary: 'Need callback' },
    });
    expect(await listOutboxDrafts()).toHaveLength(1);

    await wipeOutboxOnLogout();
    expect(await listOutboxDrafts()).toHaveLength(0);
  });
});
