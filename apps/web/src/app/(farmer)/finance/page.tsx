"use client";

import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";
import { useCallback, useEffect, useState } from "react";
import {
  RecordSummaryCard,
  type RecordSummaryCardProps,
} from "@/components/RecordSummaryCard";
import { TrustBanner } from "@/components/TrustBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import {
  apiFetch,
  formatInr,
  formatInrFromPaise,
  getErrorDetail,
  requestJson,
  type ChecklistResponse,
} from "@/lib/api";

export default function FarmerFinancePage() {
  const [checklist, setChecklist] = useState<ChecklistResponse | null>(null);
  const [commodity, setCommodity] = useState("WHEAT");
  const [declaredValueInr, setDeclaredValueInr] = useState(50000);
  const [ltvPercent, setLtvPercent] = useState(65);
  const [receiptRef, setReceiptRef] = useState("WDRA-MH-2026-001");
  const [financeRecord, setFinanceRecord] =
    useState<RecordSummaryCardProps | null>(null);

  const { status, error, announceStatus, announceError } =
    useFeedbackAnnouncer();
  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  const [loading, setLoading] = useState(true);
  const loadChecklist = useCallback(async () => {
    setLoading(true);
    try {
      const checkRes = await apiFetch("/api/v1/finance/checklist");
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
    setFinanceRecord(null);
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        disclaimer?: string;
        commodity?: string;
        declared_value_paise?: number;
        indicative_principal_paise?: number;
        indicative_interest_paise?: number;
        indicative_total_repayable_paise?: number;
        tenure_days?: number;
        is_live_offer?: boolean;
      }>("/api/v1/finance/hypothetical-estimate", {
        commodity,
        declared_value_paise: declaredValueInr * 100,
        indicative_ltv_percent: ltvPercent,
        indicative_annual_rate_bps: 950,
        tenure_days: 180,
      });
      if (!ok || !data) {
        announceError(
          getErrorDetail(data, "Failed to calculate hypothetical estimate.")
        );
        return;
      }
      setFinanceRecord({
        title: "Hypothetical Credit Estimate",
        badgeStatus: "ESTIMATE",
        badgeLabel: "ESTIMATE — NOT A LENDER OFFER",
        badgeTone: "warn",
        subtitle:
          data.disclaimer ??
          "Educational illustration only — not an underwriting decision or lender offer.",
        rows: [
          { label: "Commodity", value: String(data.commodity ?? commodity) },
          {
            label: "Declared Value",
            value: formatInrFromPaise(data.declared_value_paise),
          },
          {
            label: "Indicative Principal",
            value: formatInrFromPaise(data.indicative_principal_paise),
          },
          {
            label: "Indicative Interest",
            value: formatInrFromPaise(data.indicative_interest_paise),
          },
          {
            label: "Indicative Total Repayable",
            value: formatInrFromPaise(data.indicative_total_repayable_paise),
          },
          { label: "Tenure", value: `${data.tenure_days ?? 180} days` },
          {
            label: "Live Lender Offer",
            value: data.is_live_offer ? "Yes" : "No (Educational Estimate)",
          },
        ],
        rawPayload: data,
      });
      announceStatus(
        `Hypothetical finance estimate calculated for ${commodity} (educational illustration only).`
      );
    } catch {
      reportApiFailure();
      announceError("Unable to reach pilot API while calculating estimate.");
    }
  }

  async function handleManualHandoff() {
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        submission_status?: string;
        disclaimer?: string;
        handoff_id?: string;
        commodity?: string;
        warehouse_receipt_ref?: string;
        outbound_referral_sent?: boolean;
        funds_handled_by_platform?: boolean;
      }>("/api/v1/finance/manual-handoff", {
        warehouse_receipt_ref: receiptRef,
        commodity,
        notes: "Self-directed branch visit; no credentials shared.",
      });
      if (!ok || !data) {
        announceError(
          getErrorDetail(data, "Failed to generate manual handoff receipt.")
        );
        return;
      }
      setFinanceRecord({
        title: "Manual Handoff Receipt",
        badgeStatus: String(data.submission_status ?? "NOT_SUBMITTED"),
        badgeLabel: "DRAFT — NOT SUBMITTED",
        badgeTone: "warn",
        subtitle:
          data.disclaimer ??
          "Self-directed manual branch checklist — zero outbound lender referral sent.",
        rows: [
          { label: "Handoff ID", value: String(data.handoff_id ?? "—") },
          {
            label: "Submission Status",
            value: String(data.submission_status ?? "NOT_SUBMITTED"),
          },
          { label: "Commodity", value: String(data.commodity ?? commodity) },
          {
            label: "Warehouse Receipt Ref",
            value: String(data.warehouse_receipt_ref ?? "Not provided"),
          },
          {
            label: "Outbound Referral Sent",
            value: data.outbound_referral_sent ? "Yes" : "No",
          },
          {
            label: "Platform Handles Funds",
            value: data.funds_handled_by_platform ? "Yes" : "No",
          },
        ],
        rawPayload: data,
      });
      announceStatus(
        "Manual handoff receipt generated (NOT_SUBMITTED — zero outbound referral)."
      );
    } catch {
      reportApiFailure();
      announceError(
        "Unable to reach pilot API while generating manual handoff receipt."
      );
    }
  }

  return (
    <>
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div className="btn-row">
          <TrustBanner
            tone="warning"
            message="Offline — submissions paused. Reconnect and retry before submitting."
          />
          <button
            className="btn btn-secondary"
            onClick={() => void loadChecklist()}
          >
            Retry connection
          </button>
        </div>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="finance-fallback-heading">
          <h2 id="finance-fallback-heading">
            Credit Exploration — Truthful Fallback
          </h2>
          <div className="banner banner-danger">
            <strong>Live Lender Referrals Disabled:</strong> Regulated lender
            referrals are not enabled during the Khed pilot. No financial
            credentials are collected.
          </div>
          <h3>Educational Eligibility Checklist</h3>
          {loading ? <ListSkeleton label="Loading educational checklist" compact /> : !checklist?.educational_checklist?.length && (
            <EmptyListState message="No educational eligibility checklist items are loaded yet." onRetry={() => void loadChecklist()} />
          )}
          <ul>
            {(checklist?.educational_checklist ?? []).map((item, idx) => (
              <li key={idx} className="muted">
                {item}
              </li>
            ))}
          </ul>
          <h3>Borrower Rights Notice</h3>
          {loading ? <ListSkeleton label="Loading borrower rights notices" compact /> : !checklist?.borrower_rights_notices?.length && (
            <EmptyListState message="No borrower rights notices are loaded yet." onRetry={() => void loadChecklist()} />
          )}
          <ul>
            {(checklist?.borrower_rights_notices ?? []).map((item, idx) => (
              <li key={idx} className="muted">
                {item}
              </li>
            ))}
          </ul>
          {checklist?.official_manual_pathway && (
            <p className="muted">
              <strong>Manual Pathway:</strong>{" "}
              {checklist.official_manual_pathway}
            </p>
          )}
        </section>

        <section className="card" aria-labelledby="finance-calc-heading">
          <h2 id="finance-calc-heading">
            Hypothetical Estimate &amp; Manual Handoff
          </h2>
          <div className="banner banner-warning">
            <strong>Hypothetical Only:</strong> Calculations below are
            educational illustrations, not an underwriting decision, lender
            offer, or loan approval.
          </div>
          <div className="field">
            <label htmlFor="commodity">Stored Commodity</label>
            <input
              id="commodity"
              value={commodity}
              onChange={(e) => setCommodity(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="declaredVal">
              Declared Produce Value (INR) —{" "}
              <span className="num-tabular">{formatInr(declaredValueInr)}</span>
            </label>
            <input
              id="declaredVal"
              className="num-tabular"
              type="number"
              value={declaredValueInr}
              onChange={(e) => setDeclaredValueInr(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="ltv">Illustrative LTV (%)</label>
            <input
              id="ltv"
              className="num-tabular"
              type="number"
              min={10}
              max={80}
              value={ltvPercent}
              onChange={(e) => setLtvPercent(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="receiptRef">Warehouse Receipt Ref (Optional)</label>
            <input
              id="receiptRef"
              value={receiptRef}
              onChange={(e) => setReceiptRef(e.target.value)}
            />
          </div>
          <div className="btn-row">
            <button
              className="btn btn-secondary"
              disabled={isOffline}
              onClick={() => void handleHypotheticalCalc()}
            >
              Calculate Hypothetical Estimate
            </button>
            <button
              className="btn"
              disabled={isOffline}
              onClick={() => void handleManualHandoff()}
            >
              Generate NOT_SUBMITTED Handoff Receipt
            </button>
          </div>
          {financeRecord && (
            <div role="region" aria-labelledby="finance-output-heading">
              <h3 id="finance-output-heading">Finance Estimate Output</h3>
              <RecordSummaryCard {...financeRecord} />
            </div>
          )}
        </section>
      </div>
    </>
  );
}
