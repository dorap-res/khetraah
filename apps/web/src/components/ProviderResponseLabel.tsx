'use client';

import type { ProviderVerificationStatus, WorkOrderStatus } from '@/domain/statuses';
import { StatusBadge } from './StatusBadge';

export interface ProviderResponseLabelProps {
  providerName: string;
  verificationStatus: ProviderVerificationStatus;
  slotStatus: WorkOrderStatus;
  scopeNote: string;
  respondedAt?: string;
}

/**
 * Separates provider contract verification scope from slot acceptance state
 * per PRD Section 14.3: "provider contract verified vs slot accepted".
 */
export function ProviderResponseLabel({
  providerName,
  verificationStatus,
  slotStatus,
  scopeNote,
  respondedAt,
}: ProviderResponseLabelProps) {
  return (
    <div className="card" data-testid="provider-response-label">
      <div className="card-header">
        <div>
          <h3>{providerName}</h3>
          <p className="muted small">{scopeNote}</p>
        </div>
        <StatusBadge status={verificationStatus} testId="provider-verification-badge" />
      </div>
      <div className="kv-row">
        <span className="muted">Slot response</span>
        <StatusBadge status={slotStatus} testId="provider-slot-badge" />
      </div>
      {respondedAt ? (
        <p className="muted small">Last updated: {respondedAt}</p>
      ) : null}
    </div>
  );
}
