'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { OfflineNotice } from '@/components/OfflineNotice';
import {
  clearOutboxOnLogout,
  listDrafts,
  retryDraft,
  saveDraft,
  type OutboxDraft,
} from '@/lib/outbox';
import { useConnectivity } from '@/lib/useConnectivity';

export default function FarmerHelpPage() {
  const { isOffline, isOnline, setSimulatedOffline } = useConnectivity();
  const [issueText, setIssueText] = useState('');
  const [submittedTickets, setSubmittedTickets] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<OutboxDraft[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshDrafts = useCallback(async () => {
    const items = await listDrafts({ surface: 'help' });
    setDrafts(items);
  }, []);

  useEffect(() => {
    void refreshDrafts();
  }, [refreshDrafts]);

  const handleSubmitTicket = async () => {
    const trimmed = issueText.trim();
    if (!trimmed) return;

    if (isOffline) {
      const draft = await saveDraft({
        surface: 'help',
        actionType: 'CREATE_HELP_TICKET',
        label: `Saathi support request: ${trimmed.slice(0, 48)}`,
        payload: { message: trimmed },
      });
      setIssueText('');
      setStatusMessage(
        `Offline: help ticket saved as local draft (${draft.idempotencyKey}). Not sent.`
      );
      await refreshDrafts();
      return;
    }

    setSubmittedTickets((prev) => [...prev, trimmed]);
    setIssueText('');
    setStatusMessage('Help ticket sent to Saathi Desk.');
  };

  const handleRetryDraft = async (draftId: string) => {
    const result = await retryDraft({
      draftId,
      isOnline,
      send: async (draft) => {
        const message = String(draft.payload.message ?? '');
        if (message) {
          setSubmittedTickets((prev) => [...prev, message]);
        }
      },
    });
    if (result.ok) {
      setStatusMessage(`Retried help ticket with idempotency key ${result.idempotencyKey}.`);
    }
    await refreshDrafts();
  };

  return (
    <AppShell
      activeSurface="help"
      isOffline={isOffline}
      onToggleOffline={() => setSimulatedOffline((prev) => !prev)}
    >
      <h1>Saathi Desk · Help &amp; Support</h1>

      <OfflineNotice
        isOffline={isOffline}
        drafts={drafts}
        statusMessage={statusMessage}
        onRetryDraft={(id) => void handleRetryDraft(id)}
        onLogoutClear={async () => {
          await clearOutboxOnLogout();
          await refreshDrafts();
        }}
      />

      <section className="card">
        <h2>Report an issue or ask a coordinator</h2>
        <div className="field">
          <label htmlFor="help-issue-input">What happened?</label>
          <textarea
            id="help-issue-input"
            rows={3}
            value={issueText}
            onChange={(e) => setIssueText(e.target.value)}
            placeholder="Describe a breakdown, dispute, or verification question"
            data-testid="help-issue-input"
          />
        </div>

        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={!issueText.trim()}
          onClick={() => void handleSubmitTicket()}
          data-testid="help-submit-btn"
        >
          {isOffline ? 'Save help ticket as offline draft' : 'Submit help ticket'}
        </button>

        {submittedTickets.length > 0 ? (
          <div className="quiet-box" data-testid="help-submitted-count">
            {submittedTickets.length} help ticket(s) sent to Saathi Desk.
          </div>
        ) : null}
      </section>
    </AppShell>
  );
}
