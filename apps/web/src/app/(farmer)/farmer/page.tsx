'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { ConsentPanel } from '@/components/ConsentPanel';
import { EvidenceCard } from '@/components/EvidenceCard';
import { MeterAttendanceReview } from '@/components/MeterAttendanceReview';
import { OfflineNotice } from '@/components/OfflineNotice';
import { PlanSummary } from '@/components/PlanSummary';
import { ProviderResponseLabel } from '@/components/ProviderResponseLabel';
import { ReceiptCard } from '@/components/ReceiptCard';
import { StatusBadge } from '@/components/StatusBadge';
import { KR001_FIXTURE, formatPaiseToInr } from '@/domain/fixture';
import type {
  SoilEvidenceStatus,
  WarehouseStatus,
  WorkOrderStatus,
} from '@/domain/statuses';
import {
  clearOutboxOnLogout,
  listDrafts,
  retryDraft,
  saveDraft,
  type OutboxDraft,
} from '@/lib/outbox';
import { useConnectivity } from '@/lib/useConnectivity';

export default function FarmerPage() {
  const { isOffline, isOnline, setSimulatedOffline } = useConnectivity();

  // KR-02 work plan & breakdown recovery state
  const [machineStatus, setMachineStatus] = useState<WorkOrderStatus>('CANCELLED');
  const [quoteRevision, setQuoteRevision] = useState<number>(KR001_FIXTURE.quotes.providerB.revision);
  const [providerAccepted, setProviderAccepted] = useState<boolean>(false);
  const [providerAck, setProviderAck] = useState<boolean>(false);
  const [farmerAck, setFarmerAck] = useState<boolean>(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState<boolean>(false);
  const [lastIdempotencyKey, setLastIdempotencyKey] = useState<string | null>(null);

  // KR-10 / KR-11 evidence state
  const [soilStatus, setSoilStatus] = useState<SoilEvidenceStatus>(
    KR001_FIXTURE.soilEvidence.status
  );

  // KR-12 / KR-13 storage & finance state
  const [warehouseStatus, setWarehouseStatus] = useState<WarehouseStatus>(
    KR001_FIXTURE.storage.initialStatus
  );
  const [financeConsentSubmitted, setFinanceConsentSubmitted] = useState<boolean>(false);

  // Offline IndexedDB outbox state
  const [drafts, setDrafts] = useState<OutboxDraft[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshDrafts = useCallback(async () => {
    const items = await listDrafts({ surface: 'farmer' });
    setDrafts(items);
  }, []);

  useEffect(() => {
    void refreshDrafts();
  }, [refreshDrafts]);

  const forecastPaise = KR001_FIXTURE.revisedForecastPaise;
  const committedPaise =
    KR001_FIXTURE.labourPaise +
    (providerAccepted ? KR001_FIXTURE.replacementMachinePaise : 0);
  const actualPaidPaise = paymentConfirmed ? KR001_FIXTURE.replacementMachinePaise : 0;

  const handleSaveOfflineQuoteDraft = async () => {
    const draft = await saveDraft({
      surface: 'farmer',
      actionType: 'CONFIRM_REPLACEMENT_QUOTE',
      label: `Provider B quote confirmation (Revision ${quoteRevision}, +₹300)`,
      payload: {
        quoteId: KR001_FIXTURE.quotes.providerB.id,
        amountPaise: KR001_FIXTURE.replacementMachinePaise,
      },
      quoteRevision,
      quoteExpiresAt: KR001_FIXTURE.quotes.providerB.expiresAtIso,
    });
    setStatusMessage(
      `Offline: saved non-sensitive draft (${draft.idempotencyKey}). Not sent until reconnect.`
    );
    await refreshDrafts();
  };

  const handleSaveOfflineSoilDraft = async () => {
    const draft = await saveDraft({
      surface: 'farmer',
      actionType: 'REQUEST_SOIL_REVIEW',
      label: 'Soil card qualified adviser review (East field)',
      payload: {
        evidenceId: KR001_FIXTURE.soilEvidence.id,
        plot: 'East field',
      },
    });
    setStatusMessage(
      `Offline: saved soil review draft (${draft.idempotencyKey}). Not sent until reconnect.`
    );
    await refreshDrafts();
  };

  const handleRetryDraft = async (draftId: string) => {
    const result = await retryDraft({
      draftId,
      isOnline,
      currentQuoteRevision: quoteRevision,
      send: async (draft, idempotencyKey) => {
        setLastIdempotencyKey(idempotencyKey);
        if (draft.actionType === 'CONFIRM_REPLACEMENT_QUOTE') {
          setMachineStatus('AWAITING_PROVIDER');
        } else if (draft.actionType === 'REQUEST_SOIL_REVIEW') {
          setSoilStatus('REVIEW_PENDING');
        }
      },
    });

    if (result.ok) {
      setStatusMessage(
        `Retried and sent with idempotency key ${result.idempotencyKey}.`
      );
    } else if (result.reason === 'STALE_REVISION_REQUIRES_REVIEW') {
      setStatusMessage(
        'Quote revision changed or expired while offline. Review updated quote terms before resubmitting.'
      );
    } else {
      setStatusMessage(`Retry blocked: ${result.reason}.`);
    }
    await refreshDrafts();
  };

  const handleLogoutClear = async () => {
    await clearOutboxOnLogout();
    setStatusMessage('Logged out: cleared all local IndexedDB drafts.');
    await refreshDrafts();
  };

  return (
    <AppShell
      activeSurface="farmer"
      isOffline={isOffline}
      onToggleOffline={() => setSimulatedOffline((prev) => !prev)}
    >
      <h1>Farmer Work Plan · East Field</h1>

      <OfflineNotice
        isOffline={isOffline}
        drafts={drafts}
        statusMessage={statusMessage}
        onRetryDraft={(id) => void handleRetryDraft(id)}
        onReviewStaleDraft={() =>
          setStatusMessage(
            `Please review Revision ${quoteRevision} in the Consent Panel below before submitting.`
          )
        }
        onLogoutClear={() => void handleLogoutClear()}
      />

      <PlanSummary
        plotLabel={KR001_FIXTURE.plotLabel}
        seasonLabel={KR001_FIXTURE.seasonLabel}
        forecastPaise={forecastPaise}
        committedPaise={committedPaise}
        actualPaidPaise={actualPaidPaise}
        budgetPaise={KR001_FIXTURE.budgetPaise}
      />

      <section className="card" aria-label="Breakdown recovery options" data-testid="kr02-recovery-section">
        <div className="card-header">
          <div>
            <h2>Breakdown Recovery (KR-02)</h2>
            <p className="muted small">
              Provider A cancelled. Sat, 2 Jan 2027 Manual Cleanup stays confirmed (not auto-cancelled)
              and is flagged as predecessor-at-risk.
            </p>
          </div>
          <StatusBadge status={machineStatus} testId="farmer-machine-status" />
        </div>

        <div className="stage-list">
          <div className="stage-item" data-testid="option-provider-b">
            <div className="card-header">
              <strong>{KR001_FIXTURE.quotes.providerB.providerName}</strong>
              <span className="badge badge-info">
                i Fits Fri window · +{formatPaiseToInr(KR001_FIXTURE.quotes.providerB.deltaPaise)}
              </span>
            </div>
            <p className="small">
              {KR001_FIXTURE.quotes.providerB.windowLabel} · Estimate{' '}
              {formatPaiseToInr(KR001_FIXTURE.quotes.providerB.totalPaise)} · Revision{' '}
              {quoteRevision}
            </p>
          </div>

          <div className="stage-item" data-testid="option-provider-c">
            <div className="card-header">
              <strong>{KR001_FIXTURE.quotes.providerC.providerName}</strong>
              <span className="badge badge-error">✕ Not feasible (REJECT_LATEST_FINISH)</span>
            </div>
            <p className="muted small">{KR001_FIXTURE.quotes.providerC.infeasibleReason}</p>
          </div>
        </div>

        <ProviderResponseLabel
          providerName={KR001_FIXTURE.quotes.providerB.providerName}
          verificationStatus={KR001_FIXTURE.quotes.providerB.providerStatus}
          slotStatus={machineStatus}
          scopeNote="Verified CHC contract for Rotavator in Khed zone (contract verified ≠ slot accepted)."
          respondedAt={lastIdempotencyKey ? `Request key: ${lastIdempotencyKey}` : undefined}
        />

        <div className="actions-row">
          {isOffline ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleSaveOfflineQuoteDraft()}
              data-testid="save-offline-quote-draft-btn"
            >
              Save quote confirmation as offline draft
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setQuoteRevision((r) => r + 1);
              setStatusMessage(
                `Simulated server quote revision bump to Revision ${quoteRevision + 1}.`
              );
            }}
            data-testid="bump-quote-revision-btn"
          >
            Simulate quote revision update (Rev {quoteRevision + 1})
          </button>
        </div>
      </section>

      <ConsentPanel
        title="Confirm Revised Machine Quote (Provider B)"
        actorRole="Farmer"
        quoteRevision={quoteRevision}
        expiresAtLabel={KR001_FIXTURE.quotes.providerB.expiresAtLabel}
        impactedTasks={[
          {
            id: 'task_labour',
            label: 'Impacted task: Manual cleanup (Sat, 2 Jan 2027, 4 workers)',
            options: [
              { value: 'KEEP_CONFIRMED', label: 'Keep Saturday cleanup confirmed after Friday prep' },
              { value: 'REQUEST_RESCHEDULE', label: 'Request coordinator to reschedule cleanup' },
            ],
          },
        ]}
        financialRecipient="Provider B · Sample CHC (service quote recipient)"
        recipientApproved={true}
        sharedFields={['Plot coarse village zone', 'Work window (Fri 1–3 pm IST)', 'Implement type']}
        purpose="Request replacement rotavator slot and record revised estimate (₹2,700; +₹300 delta)"
        submitLabel="Request Provider B (Awaiting provider acceptance)"
        isOffline={isOffline}
        backLabel="Back to alternatives"
        onBack={() => setStatusMessage('Returned to breakdown alternatives view.')}
        onWithdraw={() => setStatusMessage('Quote consent withdrawn; no order sent.')}
        onSubmit={() => {
          setMachineStatus('AWAITING_PROVIDER');
          setStatusMessage(
            `Replacement request sent for Revision ${quoteRevision}. Provider B acceptance still required.`
          );
        }}
        testId="quote-consent-panel"
      />

      <MeterAttendanceReview
        jobTitle="Prepare field · Rotavator"
        bookingAccepted={providerAccepted}
        agreedBasisLabel="2 hours × ₹1,175 + ₹300 transport + ₹50 fee = ₹2,700 estimate"
        actualEvidenceLabel="Metered 2.0 hours on East field (pre/post checklist attached)"
        providerAcknowledged={providerAck}
        farmerAcknowledged={farmerAck}
        paymentConfirmed={paymentConfirmed}
        settlementAmountPaise={KR001_FIXTURE.replacementMachinePaise}
        isOffline={isOffline}
        onAcceptBooking={() => {
          setProviderAccepted(true);
          setMachineStatus('CONFIRMED');
        }}
        onProviderAcknowledge={() => setProviderAck(true)}
        onFarmerAcknowledge={() => setFarmerAck(true)}
        onConfirmPayment={() => {
          setPaymentConfirmed(true);
          setMachineStatus('COMPLETED');
        }}
      />

      <EvidenceCard
        id={KR001_FIXTURE.soilEvidence.id}
        title={KR001_FIXTURE.soilEvidence.title}
        status={soilStatus}
        scope={KR001_FIXTURE.soilEvidence.scope}
        source={KR001_FIXTURE.soilEvidence.source}
        observedAt={KR001_FIXTURE.soilEvidence.observedAt}
        trustAxis={KR001_FIXTURE.soilEvidence.trustAxis}
        fields={KR001_FIXTURE.soilEvidence.fields}
        warning={KR001_FIXTURE.soilEvidence.warning}
        actionLabel={
          isOffline
            ? 'Save soil review request as offline draft'
            : soilStatus === 'REVIEW_PENDING'
              ? 'Qualified review queued'
              : 'Request qualified adviser review'
        }
        actionDisabled={!isOffline && soilStatus === 'REVIEW_PENDING'}
        onAction={() => {
          if (isOffline) {
            void handleSaveOfflineSoilDraft();
            return;
          }
          setSoilStatus('REVIEW_PENDING');
        }}
      />

      <EvidenceCard
        id={KR001_FIXTURE.seedEvidence.id}
        title={KR001_FIXTURE.seedEvidence.title}
        status={KR001_FIXTURE.seedEvidence.status}
        scope={KR001_FIXTURE.seedEvidence.scope}
        source={KR001_FIXTURE.seedEvidence.source}
        observedAt={KR001_FIXTURE.seedEvidence.observedAt}
        trustAxis={KR001_FIXTURE.seedEvidence.trustAxis}
        fields={KR001_FIXTURE.seedEvidence.fields}
        warning={KR001_FIXTURE.seedEvidence.warning}
      />

      <ReceiptCard
        commodity={KR001_FIXTURE.storage.commodity}
        declaredQuantity={KR001_FIXTURE.storage.declaredQuantity}
        normalizedKg={KR001_FIXTURE.storage.normalizedKg}
        status={warehouseStatus}
        actorRole="farmer"
        isOffline={isOffline}
        onRequestIntake={() => setWarehouseStatus('INTAKE_REQUESTED')}
      />

      <ConsentPanel
        title="Regulated Finance Referral Consent (KR-13)"
        actorRole="Farmer"
        quoteRevision={1}
        expiresAtLabel="Thu, 31 Dec 2026, 6:30 pm IST (Asia/Kolkata)"
        impactedTasks={[]}
        financialRecipient="No approved regulated lender connected"
        recipientApproved={false}
        sharedFields={['Verified e-NWR reference', 'Commodity & measured weight']}
        purpose="Evaluate regulated warehouse receipt financing offers"
        submitLabel="Submit finance referral"
        isOffline={isOffline}
        backLabel="Back to storage"
        onBack={() => setStatusMessage('Returned to storage view.')}
        onSubmit={() => setFinanceConsentSubmitted(true)}
        testId="finance-consent-panel"
      />
      {financeConsentSubmitted ? (
        <p className="small" data-testid="finance-submitted-flag">Submitted</p>
      ) : null}
    </AppShell>
  );
}
