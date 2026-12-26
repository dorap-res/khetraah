'use client';

import type { WarehouseStatus } from '@/domain/statuses';
import { StatusBadge } from './StatusBadge';

export interface AuthorizedRepositoryReceipt {
  sourceAuthority: string;
  receiptReference: string;
  verifiedAt: string;
}

export interface ReceiptCardProps {
  commodity: string;
  declaredQuantity: string;
  normalizedKg: string;
  status: WarehouseStatus;
  /**
   * Role boundary (WH-04 / KR-12):
   * - 'provider' (warehouse partner) can ONLY accept/reject intake windows and NEVER verify official receipts.
   * - 'farmer' views status and can request intake inquiry.
   * - 'ops' / authorized repository callback displays official repository verification status.
   */
  actorRole: 'farmer' | 'provider' | 'ops';
  authorizedReceipt?: AuthorizedRepositoryReceipt | null;
  isOffline?: boolean;
  onRequestIntake?: () => void;
  onAcceptIntake?: () => void;
  onRejectIntake?: () => void;
  onRecordAuthorizedRepositoryVerification?: () => void;
}

/**
 * Enforces WH-04 and KR-12:
 * Partner intake acceptance stays strictly separate from official repository receipt verification.
 * Warehouse provider routes expose NO official receipt verification action.
 */
export function ReceiptCard({
  commodity,
  declaredQuantity,
  normalizedKg,
  status,
  actorRole,
  authorizedReceipt = null,
  isOffline = false,
  onRequestIntake,
  onAcceptIntake,
  onRejectIntake,
  onRecordAuthorizedRepositoryVerification,
}: ReceiptCardProps) {
  // Guardrail: Verified status can ONLY display when backed by an authorized repository response.
  const effectiveStatus: WarehouseStatus =
    status === 'RECEIPT_VERIFIED' && !authorizedReceipt ? 'INTAKE_ACCEPTED' : status;

  return (
    <article className="card" data-testid="receipt-card" data-actor-role={actorRole}>
      <div className="card-header">
        <div>
          <h3>Storage & Official Receipt · {commodity}</h3>
          <p className="muted small">
            Declared: {declaredQuantity} ({normalizedKg}) · Grade unmeasured until assay
          </p>
        </div>
        <StatusBadge status={effectiveStatus} testId="receipt-status-badge" />
      </div>

      <ol className="stage-list">
        <li className="stage-item" data-testid="receipt-stage-intake">
          <strong>1. Warehouse partner intake acceptance</strong>
          <p className="muted small">
            {effectiveStatus === 'INQUIRY'
              ? 'Capacity freshness stale — inquiry only.'
              : effectiveStatus === 'INTAKE_REQUESTED'
                ? 'Awaiting warehouse partner appointment confirmation.'
                : effectiveStatus === 'INTAKE_REJECTED'
                  ? 'Intake rejected by warehouse partner. No receipt issued.'
                  : 'Intake window accepted by warehouse partner. This is NOT an official warehouse receipt.'}
          </p>
        </li>

        <li className="stage-item" data-testid="receipt-stage-official">
          <strong>2. Official repository e-NWR verification</strong>
          {authorizedReceipt && effectiveStatus === 'RECEIPT_VERIFIED' ? (
            <dl className="kv-list">
              <div className="kv-row">
                <dt className="muted">Authorized repository</dt>
                <dd data-testid="receipt-authority"><strong>{authorizedReceipt.sourceAuthority}</strong></dd>
              </div>
              <div className="kv-row">
                <dt className="muted">Unique receipt reference</dt>
                <dd data-testid="receipt-reference"><strong>{authorizedReceipt.receiptReference}</strong></dd>
              </div>
              <div className="kv-row">
                <dt className="muted">Verified at</dt>
                <dd>{authorizedReceipt.verifiedAt}</dd>
              </div>
            </dl>
          ) : (
            <p className="muted small" data-testid="receipt-unverified-note">
              Not issued or verified. Uploaded photos and partner intake acceptance never confer
              official e-NWR status; only an authorized repository response can verify a receipt.
            </p>
          )}
        </li>
      </ol>

      {actorRole === 'farmer' && effectiveStatus === 'INQUIRY' && onRequestIntake ? (
        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={isOffline}
          onClick={onRequestIntake}
          data-testid="btn-request-intake"
        >
          {isOffline ? 'Offline · Save intake inquiry draft' : 'Request warehouse intake review'}
        </button>
      ) : null}

      {actorRole === 'provider' ? (
        <div className="actions-row" data-testid="provider-intake-controls">
          {effectiveStatus === 'INTAKE_REQUESTED' && onAcceptIntake ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isOffline}
              onClick={onAcceptIntake}
              data-testid="btn-provider-accept-intake"
            >
              Accept intake window (no receipt issued)
            </button>
          ) : null}
          {effectiveStatus === 'INTAKE_REQUESTED' && onRejectIntake ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={isOffline}
              onClick={onRejectIntake}
              data-testid="btn-provider-reject-intake"
            >
              Reject intake
            </button>
          ) : null}
          <p className="quiet-box small">
            Warehouse partners confirm intake appointments only. Official receipt verification is
            restricted to authorized repository responses and is not available on provider routes.
          </p>
        </div>
      ) : null}

      {actorRole === 'ops' &&
      effectiveStatus === 'INTAKE_ACCEPTED' &&
      onRecordAuthorizedRepositoryVerification ? (
        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={isOffline}
          onClick={onRecordAuthorizedRepositoryVerification}
          data-testid="btn-ops-verify-repository-receipt"
        >
          Record authorized repository verification response
        </button>
      ) : null}
    </article>
  );
}
