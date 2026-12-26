'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient, type ConversationMessageResponse } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import {
  createIdempotencyKey,
  listOutboxDrafts,
  removeOutboxDraft,
  saveOutboxDraft,
  type OutboxDraft,
} from '@/lib/offline/outbox';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';
import { SupportButton, VoiceInput } from '@/components/farmer';

export default function FarmerAssistantPage() {
  const { locale, t } = useI18n();
  const { isOffline } = useNetworkStatus();
  const [transcript, setTranscript] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [proposal, setProposal] = useState<ConversationMessageResponse | null>(null);
  const [drafts, setDrafts] = useState<OutboxDraft[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshDrafts = useCallback(async () => {
    try {
      const items = await listOutboxDrafts();
      setDrafts(items.filter((d) => d.kind === 'voice_transcript'));
    } catch {
      // IndexedDB unavailable
    }
  }, []);

  useEffect(() => {
    refreshDrafts();
  }, [refreshDrafts]);

  const handleSubmit = async () => {
    if (!transcript.trim()) return;
    setStatusMessage(null);

    if (isOffline) {
      await saveOutboxDraft({
        kind: 'voice_transcript',
        payload: { text: transcript.trim(), locale },
      });
      setTranscript('');
      setStatusMessage(t('assistant.draftSavedOffline'));
      await refreshDrafts();
      return;
    }

    setIsSubmitting(true);
    try {
      const key = createIdempotencyKey('voice-msg');
      const res = await apiClient.sendConversationMessage(
        'cv_demo',
        {
          client_event_id: key,
          kind: 'voice_transcript',
          text: transcript.trim(),
          locale,
          plan_id: 'plan_demo_001',
        },
        { idempotencyKey: key },
      );
      setProposal(res);
    } catch {
      // Network failure during submit -> save as honest NOT SENT draft
      await saveOutboxDraft({
        kind: 'voice_transcript',
        payload: { text: transcript.trim(), locale },
      });
      setStatusMessage(t('assistant.draftSavedOffline'));
      await refreshDrafts();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryDraft = async (draft: OutboxDraft) => {
    if (isOffline) return;
    setIsSubmitting(true);
    try {
      const res = await apiClient.sendConversationMessage(
        'cv_demo',
        {
          client_event_id: draft.idempotencyKey,
          kind: 'voice_transcript',
          text: draft.payload.text ?? '',
          locale,
          plan_id: 'plan_demo_001',
        },
        { idempotencyKey: draft.idempotencyKey },
      );
      setProposal(res);
      await removeOutboxDraft(draft.id);
      setStatusMessage(t('offline.retrySuccess'));
      await refreshDrafts();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteDraft = async (id: string) => {
    await removeOutboxDraft(id);
    await refreshDrafts();
  };

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('assistant.title')}</h1>
        <p className="kr-muted">{t('assistant.subtitle')}</p>
      </div>

      <VoiceInput
        transcript={transcript}
        onTranscriptChange={setTranscript}
        onSubmit={handleSubmit}
        isOffline={isOffline}
        isSubmitting={isSubmitting}
      />

      {statusMessage ? (
        <div className="kr-banner kr-banner-warn" role="status" aria-live="polite" data-testid="draft-status">
          {statusMessage}
        </div>
      ) : null}

      {proposal ? (
        <section className="kr-card" aria-label={t('assistant.proposalOnlyTitle')}>
          <span className="kr-tag kr-tag-info">{t('assistant.proposalOnlyTitle')}</span>
          <p className="kr-small">{t('assistant.proposalOnlyBody')}</p>
          {proposal.intents.map((intent) => (
            <div className="kr-quiet" key={`${intent.skill}-${intent.operation}`}>
              <strong>
                {intent.skill} · {intent.operation}
              </strong>
              <p>{intent.summary}</p>
              <p className="kr-small">
                {t('assistant.needsConfirmation', {
                  fields: intent.needs_confirmation.join(', '),
                })}
              </p>
            </div>
          ))}
          <Link href="/plan" className="kr-btn kr-btn-primary kr-btn-full">
            {t('nav.backToPlan')}
          </Link>
        </section>
      ) : null}

      {drafts.length > 0 ? (
        <section className="kr-card" aria-label={t('offline.outboxTitle')} data-testid="offline-outbox">
          <h2 className="kr-h2">{t('offline.outboxTitle')}</h2>
          {drafts.map((draft) => (
            <div className="kr-quiet" key={draft.id}>
              <div className="kr-card-head">
                <span className="kr-tag kr-tag-warn">{t('offline.notSentBadge')}</span>
                <span className="kr-small">
                  {t('offline.idempotencyLabel', { key: draft.idempotencyKey })}
                </span>
              </div>
              <p style={{ margin: '6px 0' }}>{draft.payload.text}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  className="kr-btn kr-btn-primary"
                  disabled={isOffline || isSubmitting}
                  onClick={() => handleRetryDraft(draft)}
                >
                  {t('offline.retryButton')}
                </button>
                <button
                  type="button"
                  className="kr-btn kr-btn-secondary"
                  onClick={() => handleDeleteDraft(draft.id)}
                >
                  {t('offline.deleteDraft')}
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <SupportButton />
    </>
  );
}
