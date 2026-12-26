'use client';

import type { WorkOrderStatus } from '@/domain/statuses';
import { formatPaiseToInr } from '@/domain/fixture';
import { StatusBadge } from './StatusBadge';

export interface MeterAttendanceReviewProps {
  jobTitle: string;
  bookingAccepted: boolean;
  agreedBasisLabel: string;
  actualEvidenceLabel: string;
  providerAcknowledged: boolean;
  farmerAcknowledged: boolean;
  paymentConfirmed: boolean;
  settlementAmountPaise: number;
  paymentMethodLabel?: string;
  isOffline?: boolean;
  onAcceptBooking?: () => void;
  onProviderAcknowledge?: () => void;
  onFarmerAcknowledge?: () => void;
  onConfirmPayment?: () => void;
}

/**
 * Enforces PRD Section 14.3 and LAB-07 / MAC-06:
 * Strictly separates:
 *   1. Booking acceptance (slot commitment)
 *   2. Dual-party work acknowledgement (provider + farmer must BOTH acknowledge actual meter/attendance)
 *   3. Payment confirmation (only enabled after dual-party acknowledgement; updates PlanSummary actual paid)
 */
export function MeterAttendanceReview({
  jobTitle,
  bookingAccepted,
  agreedBasisLabel,
  actualEvidenceLabel,
  providerAcknowledged,
  farmerAcknowledged,
  paymentConfirmed,
  settlementAmountPaise,
  paymentMethodLabel = 'Cash / PSP verified acknowledgement',
  isOffline = false,
  onAcceptBooking,
  onProviderAcknowledge,
  onFarmerAcknowledge,
  onConfirmPayment,
}: MeterAttendanceReviewProps) {
  const dualPartyComplete = providerAcknowledged && farmerAcknowledged;

  const derivedStatus: WorkOrderStatus = !bookingAccepted
    ? 'AWAITING_PROVIDER'
    : dualPartyComplete
      ? 'COMPLETED'
      : providerAcknowledged || farmerAcknowledged
        ? 'PARTIAL_COMPLETION'
        : 'CONFIRMED';

  return (
    <section className="card" aria-label="Meter and attendance completion review" data-testid="meter-attendance-review">
      <div className="card-header">
        <div>
          <h3>{jobTitle} · Meter / Attendance Review</h3>
          <p className="muted small">Agreed basis: {agreedBasisLabel}</p>
        </div>
        <StatusBadge status={derivedStatus} testId="completion-status-badge" />
      </div>

      <p className="small">
        Recorded evidence: <strong>{actualEvidenceLabel}</strong>
      </p>

      <ol className="stage-list">
        <li className="stage-item" data-testid="stage-booking">
          <div className="card-header">
            <strong>1. Booking acceptance</strong>
            <span className={`badge ${bookingAccepted ? 'badge-verified' : 'badge-warning'}`}>
              {bookingAccepted ? '✓ Slot accepted' : '! Awaiting acceptance'}
            </span>
          </div>
          {!bookingAccepted && onAcceptBooking ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isOffline}
              onClick={onAcceptBooking}
              data-testid="btn-accept-booking"
            >
              Accept booking slot
            </button>
          ) : null}
        </li>

        <li className="stage-item" data-testid="stage-dual-ack">
          <div className="card-header">
            <strong>2. Dual-party work acknowledgement</strong>
            <span className={`badge ${dualPartyComplete ? 'badge-verified' : 'badge-warning'}`}>
              {dualPartyComplete
                ? '✓ Both parties acknowledged'
                : providerAcknowledged || farmerAcknowledged
                  ? '! Waiting for second party'
                  : '! Not yet acknowledged'}
            </span>
          </div>
          <p className="muted small">
            Provider: {providerAcknowledged ? 'Acknowledged' : 'Pending'} · Farmer:{' '}
            {farmerAcknowledged ? 'Acknowledged' : 'Pending'}
          </p>
          <div className="actions-row">
            {onProviderAcknowledge ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!bookingAccepted || providerAcknowledged || isOffline}
                onClick={onProviderAcknowledge}
                data-testid="btn-provider-ack"
              >
                {providerAcknowledged ? 'Provider acknowledged' : 'Provider acknowledge work'}
              </button>
            ) : null}
            {onFarmerAcknowledge ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!bookingAccepted || farmerAcknowledged || isOffline}
                onClick={onFarmerAcknowledge}
                data-testid="btn-farmer-ack"
              >
                {farmerAcknowledged ? 'Farmer acknowledged' : 'Farmer acknowledge work'}
              </button>
            ) : null}
          </div>
        </li>

        <li className="stage-item" data-testid="stage-payment">
          <div className="card-header">
            <strong>3. Separate payment confirmation</strong>
            <span className={`badge ${paymentConfirmed ? 'badge-verified' : 'badge-info'}`}>
              {paymentConfirmed
                ? `✓ Settled ${formatPaiseToInr(settlementAmountPaise)}`
                : 'i Not yet paid'}
            </span>
          </div>
          <p className="muted small">
            Settlement ({formatPaiseToInr(settlementAmountPaise)} · {paymentMethodLabel}) cannot be
            recorded until both provider and farmer acknowledge actual work.
          </p>
          {onConfirmPayment ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!dualPartyComplete || paymentConfirmed || isOffline}
              onClick={onConfirmPayment}
              data-testid="btn-confirm-payment"
            >
              {paymentConfirmed
                ? 'Payment confirmed'
                : `Confirm actual payment (${formatPaiseToInr(settlementAmountPaise)})`}
            </button>
          ) : null}
        </li>
      </ol>
    </section>
  );
}
