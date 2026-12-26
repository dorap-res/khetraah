'use client';

import type { OutboxDraft } from '@/lib/outbox';

export interface OfflineNoticeProps {
  isOffline: boolean;
  drafts: readonly OutboxDraft[];
  onRetryDraft?: (draftId: string) => void;
  onReviewStaleDraft?: (draft: OutboxDraft) => void;
  onLogoutClear?: () => void;
  statusMessage?: string | null;
}

/**
 * Displays prominent "Draft not sent" status near primary actions whenever offline
 * or unsent local IndexedDB drafts exist. Never fakes a successful submission.
 */
export function OfflineNotice({
  isOffline,
  drafts,
  onRetryDraft,
  onReviewStaleDraft,
  onLogoutClear,
  statusMessage,
}: OfflineNoticeProps) {
  if (!isOffline && drafts.length === 0 && !statusMessage) {
    return null;
  }

  return (
    <section
      className={`banner ${isOffline ? 'banner-warning' : 'banner-info'}`}
      role="status"
      aria-live="polite"
      data-testid="offline-notice"
    >
      <div className="card-header">
        <strong>
          {isOffline
            ? 'Offline · Draft not sent (mutations blocked until reconnect)'
            : `Online · ${drafts.length} pending local draft(s)`}
        </strong>
        {drafts.length > 0 && onLogoutClear ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onLogoutClear}
            data-testid="outbox-logout-clear"
          >
            Log out & clear local drafts
          </button>
        ) : null}
      </div>

      <p className="small">
        {isOffline
          ? 'Non-sensitive drafts are saved locally in IndexedDB with TTL expiry. Signed media URLs, private API responses, and auth tokens are never cached.'
          : 'Retry pending drafts using their original idempotency key. Expired or changed quote revisions require fresh review.'}
      </p>

      {statusMessage ? (
        <p className="small" data-testid="offline-status-message">
          <strong>{statusMessage}</strong>
        </p>
      ) : null}

      {drafts.length > 0 ? (
        <ul className="stage-list" data-testid="outbox-draft-list">
          {drafts.map((draft) => (
            <li className="stage-item" key={draft.id} data-testid={`outbox-draft-${draft.actionType}`}>
              <div className="card-header">
                <div>
                  <strong>{draft.label}</strong>
                  <p className="muted small">
                    Idempotency key: <code data-testid="draft-idempotency-key">{draft.idempotencyKey}</code>
                  </p>
                </div>
                <span
                  className={`badge ${
                    draft.status === 'RETRY_NEEDED_STALE' ? 'badge-error' : 'badge-warning'
                  }`}
                  data-testid="draft-status-label"
                >
                  {draft.status === 'RETRY_NEEDED_STALE'
                    ? '✕ Quote revision expired · review required'
                    : '! Draft not sent'}
                </span>
              </div>
              <div className="actions-row">
                {draft.status === 'RETRY_NEEDED_STALE' && onReviewStaleDraft ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onReviewStaleDraft(draft)}
                    data-testid="review-stale-draft-btn"
                  >
                    Review updated quote
                  </button>
                ) : onRetryDraft ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isOffline}
                    onClick={() => onRetryDraft(draft.id)}
                    data-testid="retry-draft-btn"
                  >
                    {isOffline ? 'Reconnect to retry' : 'Retry with same idempotency key'}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
