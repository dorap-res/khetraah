"use client";

import { useEffect, useState } from "react";
import {
  apiFetch,
  FpoClusterCostModel,
  FpoOpsTicket,
  ProviderFeeInvoice,
} from "@/lib/api";
import { formatPaiseToInr } from "@/lib/i18n";

export default function FpoOpsDeskPage() {
  const [tickets, setTickets] = useState<FpoOpsTicket[]>([]);
  const [costModel, setCostModel] = useState<FpoClusterCostModel | null>(null);
  const [invoices, setInvoices] = useState<ProviderFeeInvoice[]>([]);
  const [guardrailMsg, setGuardrailMsg] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  async function loadOps() {
    const [qRes, invRes] = await Promise.all([
      apiFetch<{ tickets: FpoOpsTicket[]; cost_model: FpoClusterCostModel | null }>(
        "/api/v1/ops/fpo/queue"
      ),
      apiFetch<ProviderFeeInvoice[]>("/api/v1/billing/provider-invoices"),
    ]);
    if (qRes.ok) {
      setTickets(qRes.data.tickets);
      setCostModel(qRes.data.cost_model);
    }
    if (invRes.ok) {
      setInvoices(invRes.data);
    }
  }

  useEffect(() => {
    loadOps();
  }, []);

  async function acknowledgeTicket(ticketId: string) {
    const res = await apiFetch<FpoOpsTicket>(
      `/api/v1/ops/fpo/tickets/${ticketId}/acknowledge`,
      {
        method: "POST",
        body: JSON.stringify({
          actor_id: "fpo_saathi_khed_01",
          actor_role: "FPO_FIELD_ASSOCIATE",
          support_minutes: 4,
          note: "Acknowledged by FPO field associate within 1 working day SLA.",
        }),
      }
    );
    if (res.ok) {
      setGuardrailMsg({
        kind: "success",
        text: "Ticket acknowledged (4 support minutes logged to Section 13.3 telemetry).",
      });
      await loadOps();
    }
  }

  async function testGuardrailBlock(mode: "consent" | "finance") {
    if (mode === "finance") {
      const res = await apiFetch<{ detail?: string }>(
        "/api/v1/ops/fpo/farmer-finance?actor_role=FPO_FIELD_ASSOCIATE"
      );
      setGuardrailMsg({
        kind: res.status === 403 ? "success" : "error",
        text: `HTTP ${res.status} — ${res.data.detail || "Guardrail enforced"}`,
      });
      return;
    }

    const start = new Date(Date.now() + 24 * 3600 * 1000);
    const end = new Date(start.getTime() + 6 * 3600 * 1000);
    const res = await apiFetch<{ detail?: string }>("/api/v1/ops/fpo/assisted-draft", {
      method: "POST",
      body: JSON.stringify({
        fpo_associate_id: "fpo_saathi_khed_01",
        actor_role: "FPO_FIELD_ASSOCIATE",
        farmer_id: "farmer_a_demo",
        attempt_confirm_as_farmer: true,
        request_farmer_finance_history: false,
        includes_farmer_credential: false,
        intake: {
          idempotency_key: `guardrail-test-${Date.now()}`,
          cluster_id: "khed-pune-01",
          farmer_id: "farmer_a_demo",
          plot_id: "east_field_demo",
          plot_label: "East field",
          area_acres_centi: 200,
          service_kind: "LABOUR",
          operation: "MANUAL_CLEANUP",
          preferred_window_start: start.toISOString(),
          latest_finish: end.toISOString(),
          quantity: 4,
          rate_basis: "WORKER_DAY",
          locale: "mr-IN",
          preferred_payment_method: "CASH_DUAL_ACK",
          assisted_by_fpo_id: "fpo_saathi_khed_01",
        },
      }),
    });
    setGuardrailMsg({
      kind: res.status === 403 ? "success" : "error",
      text: `HTTP ${res.status} — ${res.data.detail || "Consent impersonation blocked"}`,
    });
  }

  async function regenerateInvoices() {
    const res = await apiFetch<ProviderFeeInvoice[]>(
      "/api/v1/billing/provider-invoices/generate",
      {
        method: "POST",
        body: JSON.stringify({
          cluster_id: "khed-pune-01",
          billing_period_label: "2026-W52",
        }),
      }
    );
    if (res.ok) {
      setInvoices(res.data);
      setGuardrailMsg({
        kind: "success",
        text: `Generated ${res.data.length} periodic provider fee invoice(s) for reconciled cash orders.`,
      });
    }
  }

  return (
    <div>
      <section className="hero-banner">
        <span className="pill" style={{ background: "#E6EFE3", color: "#164C36" }}>
          Lean FPO-Hosted Ops Desk · ID-02 Guardrails Active
        </span>
        <h1>Deadline-Ranked Exception Queue & Lean Staffing</h1>
        <p>
          Existing FPO field associates handle tier-1 onboarding and exceptions on a seasonal
          stipend + revenue share. S0 safety and S1 breakdown incidents escalate immediately.
        </p>
      </section>

      {costModel && (
        <section className="card">
          <div className="card-head">
            <h2>{costModel.fpo_partner_name} — Fixed Cost Model</h2>
            <span className={`pill ${costModel.meets_lean_fixed_cost_target ? "" : "error"}`}>
              {costModel.meets_lean_fixed_cost_target
                ? "Below ₹10,000 target"
                : "Exceeds ₹10,000 target"}
            </span>
          </div>
          <div className="grid-3">
            <div className="metric-box">
              <span className="muted">FPO seasonal stipend</span>
              <strong className="money">
                {formatPaiseToInr(costModel.seasonal_stipend_paise)}
              </strong>
            </div>
            <div className="metric-box">
              <span className="muted">Shared infra & compliance</span>
              <strong className="money">
                {formatPaiseToInr(costModel.shared_infra_and_compliance_paise)}
              </strong>
            </div>
            <div className="metric-box">
              <span className="muted">Total fixed cluster cost / season</span>
              <strong className="money">
                {formatPaiseToInr(costModel.total_fixed_cluster_cost_paise)}
              </strong>
              <span className="muted">vs ₹20,000 dedicated-staff baseline</span>
            </div>
          </div>
        </section>
      )}

      {guardrailMsg && (
        <div
          className={`alert ${guardrailMsg.kind === "success" ? "success" : "error"}`}
          role="status"
        >
          {guardrailMsg.text}
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Deadline-ranked exception queue</h2>
            <span className="pill warn">SLA target: ≥90% in 1 working day</span>
          </div>

          {tickets.map((tk) => (
            <div
              key={tk.ticket_id}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 11,
                padding: 12,
                marginBottom: 10,
              }}
            >
              <div className="card-head">
                <strong>{tk.title}</strong>
                <span
                  className={`pill ${
                    tk.severity.startsWith("S0") || tk.severity.startsWith("S1_BREAKDOWN")
                      ? "error"
                      : tk.severity.startsWith("S1")
                      ? "warn"
                      : "info"
                  }`}
                >
                  {tk.severity} · {tk.status}
                </span>
              </div>
              <p className="muted" style={{ margin: "4px 0 8px" }}>
                {tk.summary}
              </p>
              <div className="row">
                <span>Assigned FPO associate</span>
                <strong>{tk.assigned_fpo_associate}</strong>
              </div>
              <div className="row">
                <span>On-call escalation</span>
                <strong>{tk.escalated_to_oncall ? "Immediate (Escalated)" : "Tier-1 FPO"}</strong>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-full"
                style={{ marginTop: 8 }}
                onClick={() => acknowledgeTicket(tk.ticket_id)}
              >
                {tk.acknowledged_at
                  ? `Acknowledged (${tk.support_minutes_logged} min logged)`
                  : "Acknowledge & log 4 support min"}
              </button>
            </div>
          ))}
        </section>

        <div>
          <section className="card">
            <div className="card-head">
              <h2>ID-02 Role & Privacy Guardrails</h2>
              <span className="pill">Enforced in Rust</span>
            </div>
            <p className="muted" style={{ marginBottom: 10 }}>
              FPO field associates may create attributed drafts with readback, but can NEVER
              impersonate farmer consent, hold passwords/PINs, or inspect farmer financial data.
            </p>
            <div style={{ display: "grid", gap: 8 }}>
              <button
                type="button"
                className="btn btn-danger btn-full"
                onClick={() => testGuardrailBlock("consent")}
              >
                Verify 403: Block consent impersonation
              </button>
              <button
                type="button"
                className="btn btn-danger btn-full"
                onClick={() => testGuardrailBlock("finance")}
              >
                Verify 403: Block unpermitted finance access
              </button>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Periodic provider fee invoicing</h2>
              <span className="pill">Cash reconciliation</span>
            </div>
            <p className="muted" style={{ marginBottom: 10 }}>
              Reconciles platform fees for dual-acknowledged cash jobs periodically — avoiding the
              ₹9 per-order PSP fee without holding user funds.
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-full"
              style={{ marginBottom: 10 }}
              onClick={regenerateInvoices}
            >
              Refresh periodic invoices (2026-W52)
            </button>

            {invoices.map((inv) => (
              <div
                key={inv.invoice_id}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 11,
                  padding: 10,
                  marginBottom: 8,
                }}
              >
                <div className="row">
                  <span>Provider</span>
                  <strong>{inv.provider_id}</strong>
                </div>
                <div className="row">
                  <span>Cash orders invoiced</span>
                  <strong>{inv.order_count}</strong>
                </div>
                <div className="row">
                  <span>Platform fee due</span>
                  <strong className="money">
                    {formatPaiseToInr(inv.total_platform_fee_paise)}
                  </strong>
                </div>
                <div className="row">
                  <span>PSP fees saved</span>
                  <strong className="money" style={{ color: "var(--green)" }}>
                    {formatPaiseToInr(inv.psp_fees_saved_paise)}
                  </strong>
                </div>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
