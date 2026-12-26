"use client";

import { useEffect, useState } from "react";
import { apiFetch, ClusterTelemetrySummary } from "@/lib/api";
import { formatPaiseToInr, formatPercentX100 } from "@/lib/i18n";

export default function TelemetryPage() {
  const [summary, setSummary] = useState<ClusterTelemetrySummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadTelemetry() {
    try {
      const res = await apiFetch<ClusterTelemetrySummary>(
        "/api/v1/telemetry/cluster/khed-pune-01"
      );
      if (res.ok) {
        setSummary(res.data);
      } else {
        setError("Failed to fetch telemetry summary.");
      }
    } catch {
      setError("Rust API unreachable.");
    }
  }

  useEffect(() => {
    loadTelemetry();
  }, []);

  if (error) {
    return <div className="alert error">{error}</div>;
  }

  if (!summary) {
    return <div className="card">Loading PRD Section 13.3 cluster telemetry...</div>;
  }

  return (
    <div>
      <section className="hero-banner">
        <span className="pill" style={{ background: "#E6EFE3", color: "#164C36" }}>
          PRD Section 13.3 · Integer Paise Telemetry · Cluster {summary.cluster_id}
        </span>
        <h1>
          Net Cluster Margin: {formatPaiseToInr(summary.net_cluster_margin_paise)} (
          {summary.g5_economics_gate_passed ? "G5 Gate PASSED" : "G5 Gate BLOCKED"})
        </h1>
        <p>
          Includes all {summary.completed_orders} completed orders AND{" "}
          {summary.failed_or_ineligible_requests} failed/ineligible requests — no cherry-picking.
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Success Metrics & Viability Gates</h2>
          <span className={`pill ${summary.g5_economics_gate_passed ? "" : "error"}`}>
            {summary.g5_economics_gate_passed
              ? "All 5 targets met"
              : "Action needed before G5"}
          </span>
        </div>
        <div className="grid-3">
          <div className="metric-box">
            <span className="muted">AI + Msg + Support / completed order</span>
            <strong className="money">
              {formatPaiseToInr(summary.ai_messaging_support_per_completed_paise)}
            </strong>
            <span className="muted">
              -{formatPercentX100(summary.variable_cost_reduction_vs_baseline_percent_x100)} vs ₹30
              baseline (target ≥40%)
            </span>
          </div>
          <div className="metric-box">
            <span className="muted">Fixed cluster ops cost / season</span>
            <strong className="money">
              {formatPaiseToInr(summary.fixed_cluster_cost_paise)}
            </strong>
            <span className="muted">Target &lt; ₹10,000 (vs ₹20,000 baseline)</span>
          </div>
          <div className="metric-box">
            <span className="muted">Complaint SLA (≤1 working day)</span>
            <strong className="money">
              {formatPercentX100(summary.complaint_sla_ack_percent_x100)}
            </strong>
            <span className="muted">Target ≥ 90.00%</span>
          </div>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Channel & Payment Mix</h2>
            <span className="pill info">Integer Paise</span>
          </div>
          <div className="row">
            <span>Deterministic form-first orders</span>
            <strong>{summary.structured_form_orders}</strong>
          </div>
          <div className="row">
            <span>Explicit voice fallback orders</span>
            <strong>
              {summary.voice_fallback_orders} (
              {formatPercentX100(summary.voice_fallback_rate_percent_x100)})
            </strong>
          </div>
          <div className="row">
            <span>FPO-assisted orders</span>
            <strong>{summary.fpo_assisted_orders}</strong>
          </div>
          <div className="row">
            <span>Cash (Dual-Ack) vs Contracted PSP</span>
            <strong>
              {summary.cash_settled_orders} / {summary.psp_settled_orders} (
              {formatPercentX100(summary.cash_share_percent_x100)} cash)
            </strong>
          </div>
          <div className="row">
            <span>Voice critical-slot accuracy (target ≥95%)</span>
            <strong>
              {formatPercentX100(summary.voice_critical_slot_accuracy_percent_x100)}
            </strong>
          </div>
          <div className="row">
            <span>Total support minutes logged</span>
            <strong>
              {summary.total_support_minutes} min (avg{" "}
              {(summary.avg_support_minutes_per_case_x100 / 100).toFixed(2)} min/case)
            </strong>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Cluster P&L (Including Failed Requests)</h2>
            <span className="pill">Exact Paise Ledger</span>
          </div>
          <div className="row">
            <span>Platform service fee revenue</span>
            <strong className="money">{formatPaiseToInr(summary.total_revenue_paise)}</strong>
          </div>
          <div className="row">
            <span>Exact AI / STT / TTS / OCR spend</span>
            <strong className="money">{formatPaiseToInr(summary.total_ai_cost_paise)}</strong>
          </div>
          <div className="row">
            <span>Messaging spend</span>
            <strong className="money">
              {formatPaiseToInr(summary.total_messaging_cost_paise)}
            </strong>
          </div>
          <div className="row">
            <span>Field / FPO support cost</span>
            <strong className="money">
              {formatPaiseToInr(summary.total_support_cost_paise)}
            </strong>
          </div>
          <div className="row">
            <span>Contracted PSP fees</span>
            <strong className="money">{formatPaiseToInr(summary.total_psp_fee_paise)}</strong>
          </div>
          <div className="row">
            <span>Cancellation / refund reserve</span>
            <strong className="money">
              {formatPaiseToInr(summary.total_cancellation_reserve_paise)}
            </strong>
          </div>
          <div className="row">
            <span>Contribution before fixed cost</span>
            <strong className="money">
              {formatPaiseToInr(summary.contribution_before_fixed_paise)}
            </strong>
          </div>
          <div className="row">
            <span>Lean FPO fixed cluster cost</span>
            <strong className="money">
              -{formatPaiseToInr(summary.fixed_cluster_cost_paise)}
            </strong>
          </div>
          <div className="row">
            <span>Net cluster margin</span>
            <strong className="money" style={{ color: "var(--green)" }}>
              {formatPaiseToInr(summary.net_cluster_margin_paise)}
            </strong>
          </div>
        </section>
      </div>
    </div>
  );
}
