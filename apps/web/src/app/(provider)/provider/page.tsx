'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { MeterAttendanceReview } from '@/components/MeterAttendanceReview';
import { OfflineNotice } from '@/components/OfflineNotice';
import { ProviderResponseLabel } from '@/components/ProviderResponseLabel';
import { ReceiptCard } from '@/components/ReceiptCard';
import { KR001_FIXTURE } from '@/domain/fixture';
import type { WarehouseStatus, WorkOrderStatus } from '@/domain/statuses';
import {
  clearOutboxOnLogout,
  listDrafts,
  retryDraft,
  saveDraft,
  type OutboxDraft,
} from '@/lib/outbox';
import { useConnectivity } from '@/lib/useConnectivity';

export default function ProviderPage() {
  const { isOffline, isOnline, setSimulatedOffline } = useConnectivity();
  const [slotStatus, setSlotStatus] = useState<WorkOrderStatus>('AWAITING_PROVIDER');
  const [providerAck, setProviderAck] = useState(false);
  const [warehouseStatus, setWarehouseStatus] = useState<WarehouseStatus>('INTAKE_REQUESTED');
  const [drafts, setDrafts] = useState<OutboxDraft[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshDrafts = useCallback(async () => {
    const items = await listDrafts({ surface: 'provider' });
    setDrafts(items);
  }, []);

  useEffect(() => {
    void refreshDrafts();
  }, [refreshDrafts]);

  const handleSaveOfflineProviderDraft = async () => {
    const draft = await saveDraft({
      surface: 'provider',
      actionType: 'PROVIDER_ACCEPT_SLOT',
      label: 'Provider B slot acceptance (Fri 1–3 pm IST)',
      payload: { quoteId: KR001_FIXTURE.quotes.providerB.id },
    });
    setStatusMessage(
      `Offline: provider acceptance blocked and saved as local draft (${draft.idempotencyKey}).`
    );
    await refreshDrafts();
  };

  const handleRetryDraft = async (draftId: string) => {
    const result = await retryDraft({
      draftId,
      isOnline,
      send: async () => {
        setSlotStatus('CONFIRMED');
      },
    });
    if (result.ok) {
      setStatusMessage(`Retried provider action with key ${result.idempotencyKey}.`);
    }
    await refreshDrafts();
  };

  return (
    <AppShell
      activeSurface="provider"
      isOffline={isOffline}
      onToggleOffline={() => setSimulatedOffline((prev) => !prev)}
    >
      <h1>Provider &amp; Warehouse Partner Workspace</h1>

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

      <ProviderResponseLabel
        providerName={KR001_FIXTURE.quotes.providerB.providerName}
        verificationStatus={KR001_FIXTURE.quotes.providerB.providerStatus}
        slotStatus={slotStatus}
        scopeNote="Verified equipment partner. Slot acceptance is separate from work completion and payment."
      />

      {isOffline ? (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void handleSaveOfflineProviderDraft()}
          data-testid="provider-offline-draft-btn"
        >
          Save slot acceptance as offline draft
        </button>
      ) : null}

      <MeterAttendanceReview
        jobTitle="Provider B · Rotavator Assignment"
        bookingAccepted={slotStatus === 'CONFIRMED'}
        agreedBasisLabel="2 hours × ₹1,175 + ₹300 transport + ₹50 fee"
        actualEvidenceLabel="2.0 metered hours submitted by operator"
        providerAcknowledged={providerAck}
        farmerAcknowledged={false}
        paymentConfirmed={false}
        settlementAmountPaise={KR001_FIXTURE.replacementMachinePaise}
        isOffline={isOffline}
        onAcceptBooking={() => setSlotStatus('CONFIRMED')}
        onProviderAcknowledge={() => setProviderAck(true)}
      />

      {/* Warehouse partner role: strictly intake acceptance/rejection ONLY. No official receipt verification action! */}
      <ReceiptCard
        commodity={KR001_FIXTURE.storage.commodity}
        declaredQuantity={KR001_FIXTURE.storage.declaredQuantity}
        normalizedKg={KR001_FIXTURE.storage.normalizedKg}
        status={warehouseStatus}
        actorRole="provider"
        isOffline={isOffline}
        onAcceptIntake={() => setWarehouseStatus('INTAKE_ACCEPTED')}
        onRejectIntake={() => setWarehouseStatus('INTAKE_REJECTED')}
      />
    </AppShell>
  );
}
