'use client';

import { useEffect, useState } from 'react';
import { SupportButton } from './SupportButton';

export interface ImpactedTaskChoice {
  id: string;
  label: string;
  options: readonly { value: string; label: string }[];
}

export interface ConsentPanelProps {
  title: string;
  actorRole: 'Farmer' | 'Delegated FPO Assistant';
  quoteRevision: number | null;
  expiresAtLabel: string | null;
  isExpired?: boolean;
  impactedTasks: readonly ImpactedTaskChoice[];
  financialRecipient: string | null;
  recipientApproved?: boolean;
  sharedFields: readonly string[];
  purpose: string | null;
  submitLabel: string;
  isOffline?: boolean;
  backLabel?: string;
  onBack: () => void;
  onWithdraw?: () => void;
  onSubmit: (submission: {
    actorRole: string;
    quoteRevision: number;
    taskChoices: Record<string, string>;
  }) => void;
  onSupportClick?: () => void;
  testId?: string;
}

/**
 * Enforces PRD Section 14.3, FIN-01, and KR-02 / KR-13:
 * Requires actor role, explicit unchecked opt-in, quote revision, expiry,
 * impacted task choices, named financial recipient (when applicable), shared fields,
 * purpose, withdrawal controls, back navigation, and SupportButton.
 */
export function ConsentPanel({
  title,
  actorRole,
  quoteRevision,
  expiresAtLabel,
  isExpired = false,
  impactedTasks,
  financialRecipient,
  recipientApproved = true,
  sharedFields,
  purpose,
  submitLabel,
  isOffline = false,
  backLabel = 'Back',
  onBack,
  onWithdraw,
  onSubmit,
  onSupportClick,
  testId = 'consent-panel',
}: ConsentPanelProps) {
  const [explicitOptIn, setExplicitOptIn] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  const [taskChoices, setTaskChoices] = useState<Record<string, string>>({});

  // Reset explicit opt-in whenever the quote revision changes so stale consent is never reused.
  useEffect(() => {
    setExplicitOptIn(false);
  }, [quoteRevision]);

  const missingDisclosures: string[] = [];
  if (!actorRole) missingDisclosures.push('Actor role');
  if (quoteRevision === null) missingDisclosures.push('Quote revision');
  if (!expiresAtLabel) missingDisclosures.push('Offer / consent expiry');
  if (!financialRecipient || financialRecipient.trim().length === 0) {
    missingDisclosures.push('Named recipient');
  }
  if (!recipientApproved) {
    missingDisclosures.push('Regulated partner approval');
  }
  if (sharedFields.length === 0) missingDisclosures.push('Shared fields list');
  if (!purpose || purpose.trim().length === 0) missingDisclosures.push('Purpose disclosure');
  if (isExpired) missingDisclosures.push('Unexpired quote / offer');

  const allImpactedTasksChosen = impactedTasks.every(
    (task) => Boolean(taskChoices[task.id])
  );
  if (!allImpactedTasksChosen) {
    missingDisclosures.push('Impacted task choice');
  }

  const canSubmit =
    !isOffline &&
    !withdrawn &&
    explicitOptIn &&
    missingDisclosures.length === 0 &&
    quoteRevision !== null;

  const handleWithdraw = () => {
    setWithdrawn(true);
    setExplicitOptIn(false);
    onWithdraw?.();
  };

  return (
    <section className="card" aria-label={title} data-testid={testId}>
      <div className="card-header">
        <div>
          <h3>{title}</h3>
          <p className="muted small">
            Acting role: <strong data-testid="consent-actor-role">{actorRole}</strong>
          </p>
        </div>
        <span className={`badge ${withdrawn ? 'badge-error' : 'badge-warning'}`}>
          {withdrawn ? '✕ Consent withdrawn' : '! Explicit consent required'}
        </span>
      </div>

      <dl className="kv-list">
        <div className="kv-row">
          <dt className="muted">Quote / terms revision</dt>
          <dd data-testid="consent-revision">
            <strong>{quoteRevision !== null ? `Revision ${quoteRevision}` : 'Missing'}</strong>
          </dd>
        </div>
        <div className="kv-row">
          <dt className="muted">Expires at</dt>
          <dd data-testid="consent-expiry">
            <strong>{expiresAtLabel ?? 'Missing'}</strong>
          </dd>
        </div>
        <div className="kv-row">
          <dt className="muted">Named recipient</dt>
          <dd data-testid="consent-recipient">
            <strong>{financialRecipient ?? 'None / unapproved'}</strong>
          </dd>
        </div>
        <div className="kv-row">
          <dt className="muted">Shared fields</dt>
          <dd data-testid="consent-shared-fields">
            {sharedFields.length > 0 ? sharedFields.join(', ') : 'None declared'}
          </dd>
        </div>
        <div className="kv-row">
          <dt className="muted">Purpose</dt>
          <dd data-testid="consent-purpose">{purpose ?? 'Missing'}</dd>
        </div>
      </dl>

      {impactedTasks.length > 0 ? (
        <div className="stage-list" data-testid="consent-impacted-tasks">
          {impactedTasks.map((task) => (
            <div className="field" key={task.id}>
              <label htmlFor={`impact-${task.id}`}>{task.label}</label>
              <select
                id={`impact-${task.id}`}
                value={taskChoices[task.id] ?? ''}
                onChange={(e) =>
                  setTaskChoices((prev) => ({ ...prev, [task.id]: e.target.value }))
                }
                disabled={withdrawn}
                data-testid={`impact-choice-${task.id}`}
              >
                <option value="">Select how to handle this impacted task…</option>
                {task.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      ) : null}

      {missingDisclosures.length > 0 ? (
        <div className="banner banner-warning" role="note" data-testid="consent-missing-list">
          <strong>Submission blocked until complete</strong>
          <p className="small">Required: {missingDisclosures.join(', ')}.</p>
        </div>
      ) : null}

      {withdrawn ? (
        <div className="banner banner-error" role="alert" data-testid="consent-withdrawn-alert">
          <strong>Consent withdrawn</strong>
          <p className="small">
            New sharing and submission are blocked. Contact Saathi support if you need to restart with a fresh disclosure.
          </p>
        </div>
      ) : null}

      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={explicitOptIn}
          disabled={withdrawn}
          onChange={(e) => setExplicitOptIn(e.target.checked)}
          data-testid="consent-checkbox"
        />
        <span className="small">
          As <strong>{actorRole}</strong>, I have reviewed the quote revision, expiry, impacted tasks,
          named recipient, shared fields, and purpose, and I explicitly opt in.
        </span>
      </label>

      <div className="actions-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canSubmit}
          onClick={() => {
            if (!canSubmit || quoteRevision === null) return;
            onSubmit({ actorRole, quoteRevision, taskChoices });
          }}
          data-testid="consent-submit-btn"
        >
          {isOffline ? 'Offline · Save draft instead' : submitLabel}
        </button>

        <button
          type="button"
          className="btn btn-danger"
          disabled={withdrawn}
          onClick={handleWithdraw}
          data-testid="consent-withdraw-btn"
        >
          Withdraw consent
        </button>
      </div>

      <div className="actions-row">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onBack}
          data-testid="consent-back-btn"
        >
          {backLabel}
        </button>
        <SupportButton onClick={onSupportClick} testId="consent-support-btn" />
      </div>
    </section>
  );
}
