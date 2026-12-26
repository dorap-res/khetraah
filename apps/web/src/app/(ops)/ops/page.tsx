'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { CaseQueue } from '@/components/CaseQueue';
import { EvidenceCard } from '@/components/EvidenceCard';
import { OfflineNotice } from '@/components/OfflineNotice';
import { ReceiptCard, type AuthorizedRepositoryReceipt } from '@/components/ReceiptCard';
import { KR001_FIXTURE } from '@/domain/fixture';
import type { SoilEvidenceStatus, WarehouseStatus } from '@/domain/statuses';
import {
  clearOutboxOnLogout,
  listDrafts,
  retryDraft,
  saveDraft,
  type OutboxDraft,
} from '@/lib/outbox';
import { useConnectivity } from '@/lib/useConnectivity';

export default function OpsPage() {
  const { isOffline, isOnline, setSimulatedOffline } = useConnectivity();
  const [soilStatus, setSoilStatus] = useState<SoilEvidenceStatus>(
    KR001_FIXTURE.soilEvidence.status
  );
  const [warehouseStatus, setWarehouseStatus] = useState<WarehouseStatus>('INTAKE_ACCEPTED');
  const [authorizedReceipt, setAuthorizedReceipt] = useState<AuthorizedRepositoryReceipt | null>(
    null
  );
  const [drafts, setDrafts] = useState<OutboxDraft[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshDrafts = useCallback(async () => {
    const items = await listDrafts({ surface: 'ops' });
    setDrafts(items);
  }, []);

  useEffect(() => {
    void refreshDrafts();
  }, [refreshDrafts]);

  const handleSaveOfflineOpsDraft = async () => {
    const draft = await saveDraft({
      surface: 'ops',
      actionType: 'RECORD_QUALIFIED_SOIL_REVIEW',
      label: 'Qualified adviser review note for KR-1043 (no dose)',
      payload: { caseId: 'KR-1043', decision: 'APPROVED_NO_DOSE' },
    });
    setStatusMessage(
      `Offline: ops review mutation blocked and saved as local draft (${draft.idempotencyKey}).`
    );
    await refreshDrafts();
  };

  const handleRetryDraft = async (draftId: string) => {
    const result = await retryDraft({
      draftId,
      isOnline,
      send: async () => {
        setSoilStatus('APPROVED');
      },
    });
    if (result.ok) {
      setStatusMessage(`Retried ops decision with key ${result.idempotencyKey}.`);
    }
    await refreshDrafts();
  };

  return (
    <AppShell
      activeSurface="ops"
      isOffline={isOffline}
      onToggleOffline={() => setSimulatedOffline((prev) => !prev)}
    >
      <h1>FPO / Operations Exception Desk</h1>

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

      <CaseQueue
        openHelpTickets={1}
        items={[
          {
            id: 'KR-1041',
            title: 'East field · Provider A breakdown',
            category: 'DEPENDENCY_RISK',
            status: 'CANCELLED',
            deadlineLabel: 'Fri, 1 Jan 2027, 4:00 pm IST',
            summary:
              'Machine cancelled; Saturday manual cleanup remains confirmed and at predecessor risk until Provider B is confirmed.',
          },
          {
            id: KR001_FIXTURE.soilEvidence.id,
            title: 'Soil evidence · ambiguous P unit',
            category: 'EVIDENCE',
            status: soilStatus,
            deadlineLabel: 'Before input purchase decision',
            summary: 'Phosphorus = 18 with unclear unit. Qualified adviser review required; no dose supplied.',
            actionLabel: isOffline
              ? 'Save qualified review as offline draft'
              : 'Record qualified adviser review (no dose)',
            actionDisabled: !isOffline && soilStatus === 'APPROVED',
            onAction: () => {
              if (isOffline) {
                void handleSaveOfflineOpsDraft();
                return;
              }
              setSoilStatus('APPROVED');
            },
          },
          {
            id: KR001_FIXTURE.seedEvidence.id,
            title: 'Seed lot SB-4421 · registry unavailable',
            category: 'EVIDENCE',
            status: KR001_FIXTURE.seedEvidence.status,
            deadlineLabel: 'Before sowing purchase',
            summary:
              'Authorized seed registry unreachable. Must remain warning state and counted in open evidence cases.',
          },
        ]}
      />

      <EvidenceCard
        id={KR001_FIXTURE.soilEvidence.id}
        title={KR001_FIXTURE.soilEvidence.title}
        status={soilStatus}
        scope={KR001_FIXTURE.soilEvidence.scope}
        source={KR001_FIXTURE.soilEvidence.source}
        observedAt={KR001_FIXTURE.soilEvidence.observedAt}
        trustAxis={soilStatus === 'APPROVED' ? 'QUALIFIED_REVIEWER' : 'TENTATIVE_OCR'}
        fields={KR001_FIXTURE.soilEvidence.fields}
        warning={KR001_FIXTURE.soilEvidence.warning}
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
        actorRole="ops"
        authorizedReceipt={authorizedReceipt}
        isOffline={isOffline}
        onRecordAuthorizedRepositoryVerification={() => {
          setAuthorizedReceipt({
            sourceAuthority: 'WDRA Authorized Repository (Synthetic Sandbox Callback)',
            receiptReference: 'ENWR-KR-2027-000142',
            verifiedAt: '2 Jan 2027, 11:20 am IST',
          });
          setWarehouseStatus('RECEIPT_VERIFIED');
        }}
      />
    </AppShell>
  );
}
