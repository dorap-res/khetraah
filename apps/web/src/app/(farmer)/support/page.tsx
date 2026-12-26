'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiClient, type SupportCase } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import {
  createIdempotencyKey,
  listOutboxDrafts,
  removeOutboxDraft,
  saveOutboxDraft,
  type OutboxDraft,
} from '@/lib/offline/outbox';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';

export default function FarmerSupportPage() {
  const { t } = useI18n();
  const { isOffline } = useNetworkStatus();
  const [category, setCategory] = useState('BOOKING');
  const [summary, setSummary] = useState('');
  const [cases, setCases] = useState<SupportCase[]>([]);
  const [drafts, setDrafts] = useState<OutboxDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [caseRes, outbox] = await Promise.all([
        apiClient.listSupportCases().catch(() => ({ cases: [] })),
        listOutboxDrafts().catch(() => []),
      ]);
      setCases(caseRes.cases);
      setDrafts(outbox.filter((d) => d.kind === 'support_ticket'));
    } catch {
      // Ignore offline read errors
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;
    setNotice(null);

    if (isOffline) {
      await saveOutboxDraft({
        kind: 'support_ticket',
        payload: { category, summary: summary.trim() },
      });
      setSummary('');
      setNotice(t('assistant.draftSavedOffline'));
      await loadData();
      return;
    }

    setBusy(true);
    try {
      const key = createIdempotencyKey('support');
      await apiClient.createSupportCase({ category, summary: summary.trim() }, { idempotencyKey: key });
      setSummary('');
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleRetryDraft = async (draft: OutboxDraft) => {
    if (isOffline) return;
    setBusy(true);
    try {
      await apiClient.createSupportCase(
        {
          category: draft.payload.category ?? 'GENERAL',
          summary: draft.payload.summary ?? '',
        },
        { idempotencyKey: draft.idempotencyKey },
      );
      await removeOutboxDraft(draft.id);
      setNotice(t('offline.retrySuccess'));
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('support.title')}</h1>
        <p className="kr-muted">{t('support.subtitle')}</p>
      </div>

      <section className="kr-card" aria-label={t('support.title')}>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div className="kr-field">
            <label htmlFor="support-category">{t('support.categoryLabel')}</label>
            <select
              id="support-category"
              className="kr-select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="BOOKING">{t('support.categoryBooking')}</option>
              <option value="DISPUTE">{t('support.categoryDispute')}</option>
              <option value="VOICE">{t('support.categoryVoice')}</option>
              <option value="PARTNER_INTERIM">{t('support.categoryPartner')}</option>
            </select>
          </div>
          <div className="kr-field">
            <label htmlFor="support-summary">{t('support.summaryLabel')}</label>
            <textarea
              id="support-summary"
              className="kr-textarea"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t('support.summaryPlaceholder')}
            />
          </div>
          <button
            type="submit"
            className="kr-btn kr-btn-primary kr-btn-full"
            disabled={busy || !summary.trim()}
          >
            {isOffline ? t('support.saveOffline') : t('support.submitCase')}
          </button>
        </form>
      </section>

      {notice ? (
        <div className="kr-banner kr-banner-warn" role="status" aria-live="polite">
          {notice}
        </div>
      ) : null}

      {drafts.length > 0 ? (
        <section className="kr-card" aria-label={t('offline.outboxTitle')}>
          <h2 className="kr-h2">{t('offline.outboxTitle')}</h2>
          {drafts.map((draft) => (
            <div className="kr-quiet" key={draft.id}>
              <div className="kr-card-head">
                <span className="kr-tag kr-tag-warn">{t('offline.notSentBadge')}</span>
                <span className="kr-small">{draft.payload.category}</span>
              </div>
              <p>{draft.payload.summary}</p>
              <button
                type="button"
                className="kr-btn kr-btn-primary"
                disabled={isOffline || busy}
                onClick={() => handleRetryDraft(draft)}
              >
                {t('offline.retryButton')}
              </button>
            </div>
          ))}
        </section>
      ) : null}

      <section className="kr-card" aria-label={t('support.casesTitle')}>
        <h2 className="kr-h2">{t('support.casesTitle')}</h2>
        {cases.length === 0 ? (
          <p className="kr-muted">{t('support.noCases')}</p>
        ) : (
          cases.map((item) => (
            <div className="kr-quiet" key={item.case_id}>
              <div className="kr-card-head">
                <strong>{item.case_id}</strong>
                <span className="kr-tag">{item.status}</span>
              </div>
              <p>{item.summary}</p>
            </div>
          ))
        )}
      </section>
    </>
  );
}
