"use client";

import {
  formatInrFromPaise,
  formatStatusLabel,
  getMessages,
  type SupportedLocale,
} from "@/lib/i18n";
import type { StatusTone } from "@/lib/statusTone";
import { StatusBadge } from "./StatusBadge";

export interface BookingReceiptData {
  kind: "booking";
  status: string;
  crewName: string;
  workersAllocated: number;
  wagePaisePerWorker: number;
  totalWagePaise: number;
  offlineDraft?: boolean;
}

export interface GrievanceConfirmationData {
  kind: "grievance";
  status: string;
  grievanceId?: string;
  summary: string;
  antiRetaliationProtected: boolean;
  offlineDraft?: boolean;
}

export type FarmWorkOutcome = BookingReceiptData | GrievanceConfirmationData;

export interface FinanceEstimateData {
  kind: "estimate";
  commodity: string;
  declaredValuePaise: number;
  indicativePrincipalPaise: number;
  indicativeInterestPaise?: number;
  indicativeTotalRepayablePaise?: number;
  tenureDays: number;
  isLiveOffer: boolean;
}

export interface ManualHandoffData {
  kind: "handoff";
  status: string;
  handoffId?: string;
  commodity: string;
  warehouseReceiptRef?: string;
  outboundReferralSent: boolean;
}

export interface LoanAvailabilityData {
  kind: "loan_status";
  blocked: boolean;
}

export type FinanceOutcome =
  | FinanceEstimateData
  | ManualHandoffData
  | LoanAvailabilityData;

export interface PrivacyExportData {
  kind: "export";
  exportId?: string;
  consentsCount: number;
  artifactsCount: number;
  legalHoldsCount: number;
}

export interface PrivacyWithdrawalData {
  kind: "withdrawal";
  consentId: string;
  recipient: string;
  futureSharingBlocked: boolean;
  legalHoldsCount: number;
}

export interface PrivacyDeletionData {
  kind: "deletion";
  rightsCaseId?: string;
  purgedCount: number;
  preservedUnderLegalHoldCount: number;
}

export type PrivacyOutcome =
  | PrivacyExportData
  | PrivacyWithdrawalData
  | PrivacyDeletionData;

function resolveBookingTone(status: string, offlineDraft?: boolean): StatusTone {
  if (offlineDraft) return "warn";
  const normalized = status.trim().toUpperCase();
  if (normalized === "CONFIRMED") return "ok";
  if (
    normalized === "AWAITING_PROVIDER_ACCEPTANCE" ||
    normalized === "AWAITING_PROVIDER" ||
    normalized === "DISPATCHED"
  ) {
    return "warn";
  }
  return "warn";
}

export function BookingReceiptCard({
  data,
  locale,
}: {
  data: BookingReceiptData;
  locale: SupportedLocale;
}) {
  const t = getMessages(locale);
  const labels = t.labour.receiptLabels;
  const statusText = formatStatusLabel(
    data.offlineDraft ? "DRAFT_NOT_SENT" : data.status,
    locale
  );
  const perWorker = formatInrFromPaise(data.wagePaisePerWorker, locale);
  const total = formatInrFromPaise(data.totalWagePaise, locale);

  return (
    <div className="receipt-card" data-testid="booking-receipt-card">
      <div className="receipt-row receipt-row-status">
        <span className="receipt-status-label">{labels.status}</span>
        <StatusBadge
          status={data.offlineDraft ? "DRAFT_NOT_SENT" : data.status}
          label={statusText}
          tone={resolveBookingTone(data.status, data.offlineDraft)}
        />
      </div>
      {data.offlineDraft && <p className="summary-subtitle">{labels.offlineNote}</p>}
      <dl className="summary-dl">
        <div className="summary-row">
          <dt>{labels.crew}</dt>
          <dd>{data.crewName}</dd>
        </div>
        <div className="summary-row">
          <dt>{labels.workersAndWage}</dt>
          <dd className="num-tabular">
            {labels.workersAndWageValue(data.workersAllocated, perWorker)}
          </dd>
        </div>
        <div className="summary-row">
          <dt>{labels.estimatedTotal}</dt>
          <dd className="num-tabular receipt-total">{total}</dd>
        </div>
        <div className="summary-row">
          <dt>{labels.privacy}</dt>
          <dd>{labels.privacyValue}</dd>
        </div>
      </dl>
    </div>
  );
}

export function GrievanceConfirmationCard({
  data,
  locale,
}: {
  data: GrievanceConfirmationData;
  locale: SupportedLocale;
}) {
  const t = getMessages(locale);
  const labels = t.labour.receiptLabels;
  const statusCode = data.offlineDraft ? "DRAFT_NOT_SENT" : data.status;

  return (
    <div className="receipt-card" data-testid="grievance-confirmation-card">
      <div className="receipt-row receipt-row-status">
        <span className="receipt-status-label">{labels.status}</span>
        <StatusBadge
          status={statusCode}
          label={formatStatusLabel(statusCode, locale)}
          tone={data.offlineDraft ? "warn" : "ok"}
        />
      </div>
      {data.offlineDraft && <p className="summary-subtitle">{labels.offlineNote}</p>}
      <dl className="summary-dl">
        {data.grievanceId && (
          <div className="summary-row">
            <dt>{labels.grievanceRef}</dt>
            <dd className="num-tabular">{data.grievanceId}</dd>
          </div>
        )}
        <div className="summary-row">
          <dt>{labels.protection}</dt>
          <dd>{labels.protectionValue}</dd>
        </div>
        <div className="summary-row">
          <dt>{labels.summary}</dt>
          <dd>{data.summary}</dd>
        </div>
      </dl>
    </div>
  );
}

export function FinanceEstimateCard({
  data,
  locale,
}: {
  data: FinanceEstimateData;
  locale: SupportedLocale;
}) {
  const t = getMessages(locale);
  const c = t.finance.cards;

  return (
    <div className="receipt-card" data-testid="finance-estimate-card">
      <div className="summary-header">
        <h4 className="summary-title">{c.estimateTitle}</h4>
        <StatusBadge
          status="ESTIMATE"
          label={formatStatusLabel("ESTIMATE", locale)}
          tone="warn"
        />
      </div>
      <p className="summary-subtitle">{c.estimateSubtitle}</p>
      <dl className="summary-dl">
        <div className="summary-row">
          <dt>{c.commodity}</dt>
          <dd>{data.commodity}</dd>
        </div>
        <div className="summary-row">
          <dt>{c.declaredValue}</dt>
          <dd className="num-tabular">
            {formatInrFromPaise(data.declaredValuePaise, locale)}
          </dd>
        </div>
        <div className="summary-row">
          <dt>{c.indicativePrincipal}</dt>
          <dd className="num-tabular receipt-total">
            {formatInrFromPaise(data.indicativePrincipalPaise, locale)}
          </dd>
        </div>
        {typeof data.indicativeInterestPaise === "number" && (
          <div className="summary-row">
            <dt>{c.indicativeInterest}</dt>
            <dd className="num-tabular">
              {formatInrFromPaise(data.indicativeInterestPaise, locale)}
            </dd>
          </div>
        )}
        {typeof data.indicativeTotalRepayablePaise === "number" && (
          <div className="summary-row">
            <dt>{c.indicativeTotal}</dt>
            <dd className="num-tabular">
              {formatInrFromPaise(data.indicativeTotalRepayablePaise, locale)}
            </dd>
          </div>
        )}
        <div className="summary-row">
          <dt>{c.tenure}</dt>
          <dd className="num-tabular">{c.tenureDays(data.tenureDays)}</dd>
        </div>
        <div className="summary-row">
          <dt>{c.offerType}</dt>
          <dd>{data.isLiveOffer ? c.offerTypeLive : c.offerTypeEstimate}</dd>
        </div>
      </dl>
    </div>
  );
}

export function ManualHandoffCard({
  data,
  locale,
}: {
  data: ManualHandoffData;
  locale: SupportedLocale;
}) {
  const t = getMessages(locale);
  const c = t.finance.cards;

  return (
    <div className="receipt-card" data-testid="manual-handoff-card">
      <div className="summary-header">
        <h4 className="summary-title">{c.handoffTitle}</h4>
        <StatusBadge
          status={data.status}
          label={formatStatusLabel(data.status, locale)}
          tone="warn"
        />
      </div>
      <p className="summary-subtitle">{c.handoffSubtitle}</p>
      <dl className="summary-dl">
        {data.handoffId && (
          <div className="summary-row">
            <dt>{c.handoffRef}</dt>
            <dd className="num-tabular">{data.handoffId}</dd>
          </div>
        )}
        <div className="summary-row">
          <dt>{c.commodity}</dt>
          <dd>{data.commodity}</dd>
        </div>
        <div className="summary-row">
          <dt>{c.warehouseReceipt}</dt>
          <dd>{data.warehouseReceiptRef || c.notProvided}</dd>
        </div>
        <div className="summary-row">
          <dt>{c.loanSubmitted}</dt>
          <dd>{data.outboundReferralSent ? c.yes : c.no}</dd>
        </div>
      </dl>
    </div>
  );
}

export function LoanAvailabilityCard({
  data,
  locale,
}: {
  data: LoanAvailabilityData;
  locale: SupportedLocale;
}) {
  const t = getMessages(locale);
  const c = t.finance.cards;
  const statusCode = data.blocked ? "BLOCKED_NO_OUTBOUND_REFERRAL" : "CONFIRMED";

  return (
    <div className="receipt-card" data-testid="loan-availability-card">
      <div className="summary-header">
        <h4 className="summary-title">{c.loanStatusTitle}</h4>
        <StatusBadge
          status={statusCode}
          label={formatStatusLabel(statusCode, locale)}
          tone={data.blocked ? "closed" : "ok"}
        />
      </div>
      <p className="summary-subtitle">{c.loanStatusBlockedSubtitle}</p>
      <dl className="summary-dl">
        <div className="summary-row">
          <dt>{c.loanStatusOutcomeLabel}</dt>
          <dd>{c.loanStatusBlockedValue}</dd>
        </div>
        <div className="summary-row">
          <dt>{c.loanStatusNextStepLabel}</dt>
          <dd>{c.loanStatusNextStepValue}</dd>
        </div>
      </dl>
    </div>
  );
}

export function PrivacyOutcomeCard({
  data,
  locale,
}: {
  data: PrivacyOutcome;
  locale: SupportedLocale;
}) {
  const t = getMessages(locale);
  const c = t.privacy.cards;

  if (data.kind === "export") {
    return (
      <div className="receipt-card" data-testid="privacy-outcome-card">
        <div className="summary-header">
          <h4 className="summary-title">{c.exportTitle}</h4>
          <StatusBadge
            status="PROCESSED"
            label={formatStatusLabel("PROCESSED", locale)}
            tone="ok"
          />
        </div>
        <p className="summary-subtitle">{c.exportSubtitle}</p>
        <dl className="summary-dl">
          {data.exportId && (
            <div className="summary-row">
              <dt>{c.referenceId}</dt>
              <dd className="num-tabular">{data.exportId}</dd>
            </div>
          )}
          <div className="summary-row">
            <dt>{c.recordedPermissions}</dt>
            <dd className="num-tabular">{data.consentsCount}</dd>
          </div>
          <div className="summary-row">
            <dt>{c.savedItems}</dt>
            <dd className="num-tabular">{data.artifactsCount}</dd>
          </div>
          <div className="summary-row">
            <dt>{c.legalHoldsPreserved}</dt>
            <dd className="num-tabular">{data.legalHoldsCount}</dd>
          </div>
        </dl>
      </div>
    );
  }

  if (data.kind === "withdrawal") {
    return (
      <div className="receipt-card" data-testid="privacy-outcome-card">
        <div className="summary-header">
          <h4 className="summary-title">{c.withdrawalTitle}</h4>
          <StatusBadge
            status="WITHDRAWN"
            label={formatStatusLabel("WITHDRAWN", locale)}
            tone="closed"
          />
        </div>
        <p className="summary-subtitle">{c.withdrawalSubtitle}</p>
        <dl className="summary-dl">
          <div className="summary-row">
            <dt>{c.sharedWith}</dt>
            <dd>{data.recipient}</dd>
          </div>
          <div className="summary-row">
            <dt>{c.futureSharing}</dt>
            <dd>
              {data.futureSharingBlocked
                ? c.futureSharingStopped
                : c.futureSharingActive}
            </dd>
          </div>
          <div className="summary-row">
            <dt>{c.legalHoldsPreserved}</dt>
            <dd className="num-tabular">{data.legalHoldsCount}</dd>
          </div>
        </dl>
      </div>
    );
  }

  return (
    <div className="receipt-card" data-testid="privacy-outcome-card">
      <div className="summary-header">
        <h4 className="summary-title">{c.deletionTitle}</h4>
        <StatusBadge
          status="PROCESSED"
          label={formatStatusLabel("PROCESSED", locale)}
          tone="ok"
        />
      </div>
      <p className="summary-subtitle">{c.deletionSubtitle}</p>
      <dl className="summary-dl">
        {data.rightsCaseId && (
          <div className="summary-row">
            <dt>{c.referenceId}</dt>
            <dd className="num-tabular">{data.rightsCaseId}</dd>
          </div>
        )}
        <div className="summary-row">
          <dt>{c.itemsRemoved}</dt>
          <dd className="num-tabular">{data.purgedCount}</dd>
        </div>
        <div className="summary-row">
          <dt>{c.legalHoldsPreserved}</dt>
          <dd className="num-tabular">{data.preservedUnderLegalHoldCount}</dd>
        </div>
      </dl>
      {data.preservedUnderLegalHoldCount > 0 && (
        <p className="consent-helper">{c.legalHoldNote}</p>
      )}
    </div>
  );
}
