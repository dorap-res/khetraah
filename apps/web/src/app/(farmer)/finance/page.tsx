"use client";

import { usePilotMutation } from "@/hooks/usePilotMutation";

import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";
import { useCallback, useEffect, useState } from "react";
import {
  FinanceEstimateCard,
  ManualHandoffCard,
  LoanAvailabilityCard,
  type FinanceOutcome,
} from "@/components/FarmerResponseCards";
import { formatInr } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import { apiFetch, type ChecklistResponse } from "@/lib/api";

export default function FarmerFinancePage() {
  const { requestJson, busy } = usePilotMutation();
  const { locale, t, ui } = useLocale();
  const [checklist, setChecklist] = useState<ChecklistResponse | null>(null);
  const [commodity, setCommodity] = useState("");
  const [declaredValueInr, setDeclaredValueInr] = useState("");
  const [ltvPercent, setLtvPercent] = useState("");
  const [receiptRef, setReceiptRef] = useState("");
  const [rate, setRate] = useState("");
  const [days, setDays] = useState("");
  const [financeOutcome, setFinanceOutcome] = useState<FinanceOutcome | null>(
    null,
  );

  const { status, error, announceStatus, announceError } =
    useFeedbackAnnouncer();
  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  const [loading, setLoading] = useState(true);
  const loadChecklist = useCallback(async () => {
    setLoading(true);
    try {
      const checkRes = await apiFetch("/api/v1/finance/checklist");
      if (!checkRes.ok) throw new Error();
      if (checkRes.ok) {
        setChecklist((await checkRes.json()) as ChecklistResponse);
      }
      reportApiSuccess();
    } catch {
      reportApiFailure();
    } finally {
      setLoading(false);
    }
  }, [reportApiSuccess, reportApiFailure]);

  useEffect(() => {
    void loadChecklist();
    const retry = () => void loadChecklist();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [loadChecklist]);

  async function handleHypotheticalCalc() {
    setFinanceOutcome(null);
    const declaredPaise = Math.round(Number(declaredValueInr) * 100);
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        commodity?: string;
        declared_value_paise?: number;
        indicative_principal_paise?: number;
        indicative_interest_paise?: number;
        indicative_total_repayable_paise?: number;
        tenure_days?: number;
        is_live_offer?: boolean;
      }>("/api/v1/finance/hypothetical-estimate", {
        commodity,
        declared_value_paise: declaredPaise,
        indicative_ltv_percent: Number(ltvPercent),
        indicative_annual_rate_bps: Math.round(Number(rate) * 100),
        tenure_days: Number(days),
      });
      if (
        !ok ||
        !data?.commodity ||
        data.indicative_principal_paise == null ||
        data.declared_value_paise == null ||
        data.tenure_days == null ||
        data.is_live_offer !== false
      ) {
        announceError(t.finance.estimateFailed);
        return;
      }
      setFinanceOutcome({
        kind: "estimate",
        commodity: data.commodity ?? commodity,
        declaredValuePaise: data.declared_value_paise,
        indicativePrincipalPaise: data.indicative_principal_paise,
        indicativeInterestPaise: data.indicative_interest_paise,
        indicativeTotalRepayablePaise: data.indicative_total_repayable_paise,
        tenureDays: data.tenure_days,
        isLiveOffer: Boolean(data.is_live_offer),
      });
      announceStatus(
        t.finance.estimateSuccessBanner(data.commodity ?? commodity),
      );
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  async function handleManualHandoff() {
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        submission_status?: string;
        status?: string;
        handoff_id?: string;
        receipt_id?: string;
        commodity?: string;
        warehouse_receipt_ref?: string;
        outbound_referral_sent?: boolean;
      }>("/api/v1/finance/manual-handoff", {
        warehouse_receipt_ref: receiptRef.trim() || null,
        commodity,
      });
      if (
        !ok ||
        !data?.submission_status ||
        data.outbound_referral_sent == null
      ) {
        announceError(t.finance.handoffFailed);
        return;
      }
      setFinanceOutcome({
        kind: "handoff",
        status: data.submission_status,
        handoffId: data.handoff_id ?? data.receipt_id,
        commodity: data.commodity ?? commodity,
        warehouseReceiptRef: data.warehouse_receipt_ref ?? receiptRef,
        outboundReferralSent: Boolean(data.outbound_referral_sent),
      });
      announceStatus(t.finance.handoffSuccessBanner);
      await loadChecklist();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  return (
    <>
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div
          className="offline-alert-banner"
          role="alert"
          data-testid="offline-alert-banner"
        >
          <p className="offline-alert-text">{t.offline.banner}</p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadChecklist()}
          >
            {t.offline.retryButton}
          </button>
        </div>
      )}
      <div className="grid">
        <div className="card">
          <h2>{t.finance.fallbackTitle}</h2>
          <div className="banner banner-danger">
            <strong>{t.finance.fallbackNoticeTitle}</strong>{" "}
            {t.finance.fallbackNoticeBody}
          </div>
          <h3>{t.finance.checklistHeading}</h3>
          {loading ? (
            <ListSkeleton label={t.finance.checklistHeading} compact />
          ) : (
            !checklist?.educational_checklist?.length && (
              <EmptyListState
                message={ui.empty}
                retryLabel={t.offline.retryButton}
                onRetry={() => void loadChecklist()}
              />
            )
          )}
          <ul>
            {(checklist?.educational_checklist ?? []).map((item, idx) => (
              <li key={idx} className="muted">
                {item}
              </li>
            ))}
          </ul>
          <h3>{t.finance.rightsHeading}</h3>
          {loading ? (
            <ListSkeleton label={t.finance.rightsHeading} compact />
          ) : (
            !checklist?.borrower_rights_notices?.length && (
              <EmptyListState
                message={ui.empty}
                retryLabel={t.offline.retryButton}
                onRetry={() => void loadChecklist()}
              />
            )
          )}
          <ul>
            {(checklist?.borrower_rights_notices ?? []).map((item, idx) => (
              <li key={idx} className="muted">
                {item}
              </li>
            ))}
          </ul>
          <button
            className="btn btn-secondary"
            disabled={!checklist || isOffline}
            onClick={() => {
              const blocked = !checklist?.outbound_referral_enabled;
              setFinanceOutcome({ kind: "loan_status", blocked });
              if (blocked) announceError(t.finance.loanBlockedBanner);
              else announceStatus(t.finance.loanCheckedBanner);
            }}
          >
            {t.finance.checkLoanStatusButton}
          </button>
        </div>

        <div className="card">
          <h2>{t.finance.estimateCardTitle}</h2>
          <div className="banner banner-warning">
            <strong>{t.finance.estimateNoticeTitle}</strong>{" "}
            {t.finance.estimateNoticeBody}
          </div>
          <div className="field">
            <label htmlFor="commodity">{t.finance.commodityLabel}</label>
            <input
              id="commodity"
              value={commodity}
              onChange={(e) => setCommodity(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="declaredVal">
              {t.finance.declaredValueLabel} —{" "}
              <span className="num-tabular">
                {declaredValueInr &&
                  formatInr(Number(declaredValueInr), locale)}
              </span>
            </label>
            <input
              id="declaredVal"
              className="num-tabular"
              type="number"
              value={declaredValueInr}
              onChange={(e) => setDeclaredValueInr(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="ltv">{t.finance.ltvLabel}</label>
            <input
              id="ltv"
              className="num-tabular"
              type="number"
              min={1}
              max={80}
              value={ltvPercent}
              onChange={(e) => setLtvPercent(e.target.value)}
            />
          </div>
          <label className="field">
            {ui.rate}
            <input
              type="number"
              min={0}
              step="0.01"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>
          <label className="field">
            {ui.days}
            <input
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </label>
          <div className="field">
            <label htmlFor="receiptRef">{t.finance.receiptRefLabel}</label>
            <input
              id="receiptRef"
              value={receiptRef}
              onChange={(e) => setReceiptRef(e.target.value)}
            />
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={
                isOffline ||
                busy ||
                !commodity.trim() ||
                !(Number(declaredValueInr) > 0) ||
                !ltvPercent ||
                !rate ||
                !days
              }
              onClick={handleHypotheticalCalc}
            >
              {t.finance.calculateButton}
            </button>
            <button
              type="button"
              className="btn"
              disabled={isOffline || busy || !commodity.trim()}
              onClick={handleManualHandoff}
            >
              {t.finance.handoffButton}
            </button>
          </div>
          {financeOutcome && (
            <div role="region" aria-labelledby="finance-output-heading">
              <h3 id="finance-output-heading">{t.finance.outputHeading}</h3>
              {financeOutcome.kind === "estimate" && (
                <FinanceEstimateCard data={financeOutcome} locale={locale} />
              )}
              {financeOutcome.kind === "handoff" && (
                <ManualHandoffCard data={financeOutcome} locale={locale} />
              )}
              {financeOutcome.kind === "loan_status" && (
                <LoanAvailabilityCard data={financeOutcome} locale={locale} />
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
