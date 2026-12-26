"use client";

import { useEffect, useState } from "react";
import {
  apiFetch,
  CashSettlementRecord,
  ExplicitAiAction,
  PaymentMethod,
  ServiceKind,
  StructuredIntakeResponse,
  WorkRequestRecord,
} from "@/lib/api";
import {
  COPY,
  formatPaiseToInr,
  LOCALE_LABELS,
  LocaleCode,
} from "@/lib/i18n";

const PLOTS = [
  { id: "east_field_demo", label: "East field", centiAcres: 200, display: "2 acres (~0.81 ha)" },
  { id: "west_field_demo", label: "West field", centiAcres: 150, display: "1.50 acres (~0.61 ha)" },
];

const OPERATIONS: Record<ServiceKind, { code: string; label: string; rateNote: string }[]> = {
  MACHINERY: [
    { code: "ROTAVATOR", label: "Rotavator", rateNote: "₹1,025 / hour" },
    { code: "CULTIVATOR", label: "Cultivator", rateNote: "₹850 / hour" },
  ],
  LABOUR: [
    { code: "MANUAL_CLEANUP", label: "Manual cleanup", rateNote: "₹500 / worker-day" },
    { code: "WEEDING", label: "Weeding crew", rateNote: "₹450 / worker-day" },
  ],
};

export default function FarmerIntakePage() {
  const [locale, setLocale] = useState<LocaleCode>("en-IN");
  const t = COPY[locale];

  const [plotIdx, setPlotIdx] = useState(0);
  const [serviceKind, setServiceKind] = useState<ServiceKind>("MACHINERY");
  const [operation, setOperation] = useState("ROTAVATOR");
  const [quantity, setQuantity] = useState(2);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH_DUAL_ACK");
  const [submitting, setSubmitting] = useState(false);

  const [lastResult, setLastResult] = useState<StructuredIntakeResponse | null>(null);
  const [requests, setRequests] = useState<WorkRequestRecord[]>([]);
  const [settlements, setSettlements] = useState<Record<string, CashSettlementRecord>>({});
  const [aiCallsTotal, setAiCallsTotal] = useState<number>(0);

  // Explicit-action AI/OCR state
  const [sessionId] = useState("web-session-khed-01");
  const [voiceInput, setVoiceInput] = useState("मला शुक्रवारी 2 एकर शेतासाठी रोटाव्हेटर हवा आहे");
  const [aiFeedback, setAiFeedback] = useState<{
    kind: "success" | "error";
    text: string;
    remainingPaise?: number;
  } | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  async function refreshData() {
    try {
      const [reqRes, setRes] = await Promise.all([
        apiFetch<{ requests: WorkRequestRecord[]; python_ai_invocations_total: number }>(
          "/api/v1/intake/requests"
        ),
        apiFetch<{ cash_settlements: CashSettlementRecord[] }>("/api/v1/settlements"),
      ]);
      if (reqRes.ok) {
        setRequests(reqRes.data.requests);
        setAiCallsTotal(reqRes.data.python_ai_invocations_total);
      }
      if (setRes.ok) {
        const map: Record<string, CashSettlementRecord> = {};
        for (const s of setRes.data.cash_settlements) {
          map[s.work_request_id] = s;
        }
        setSettlements(map);
      }
    } catch {
      setStatusBanner("API offline — draft stays on device; no booking sent.");
    }
  }

  useEffect(() => {
    refreshData();
  }, []);

  function handleServiceSwitch(kind: ServiceKind) {
    setServiceKind(kind);
    setOperation(OPERATIONS[kind][0].code);
    setQuantity(kind === "MACHINERY" ? 2 : 4);
  }

  async function handleStructuredSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setStatusBanner(null);
    const plot = PLOTS[plotIdx];
    const start = new Date(Date.now() + 24 * 3600 * 1000);
    const end = new Date(start.getTime() + 6 * 3600 * 1000);

    try {
      const res = await apiFetch<StructuredIntakeResponse>("/api/v1/intake/structured", {
        method: "POST",
        body: JSON.stringify({
          idempotency_key: `pwa-form-${Date.now()}`,
          cluster_id: "khed-pune-01",
          farmer_id: "farmer_a_demo",
          plot_id: plot.id,
          plot_label: plot.label,
          area_acres_centi: plot.centiAcres,
          service_kind: serviceKind,
          operation,
          preferred_window_start: start.toISOString(),
          latest_finish: end.toISOString(),
          quantity,
          rate_basis: serviceKind === "MACHINERY" ? "HOUR" : "WORKER_DAY",
          locale,
          preferred_payment_method: paymentMethod,
          assisted_by_fpo_id: null,
        }),
      });
      if (res.ok) {
        setLastResult(res.data);
        await refreshData();
      } else {
        setStatusBanner("Validation error submitting structured intake.");
      }
    } catch {
      setStatusBanner("Could not reach Rust API — draft not sent.");
    } finally {
      setSubmitting(false);
    }
  }

  async function triggerExplicitAi(action: ExplicitAiAction) {
    const serviceMap: Record<ExplicitAiAction, string> = {
      TAP_SPEAK: "SARVAM_STT",
      UPLOAD_SOIL_CARD: "DOCUMENT_AI_OCR",
      UPLOAD_SEED_PACK: "DOCUMENT_AI_OCR",
    };
    const costMap: Record<ExplicitAiAction, number> = {
      TAP_SPEAK: 550,
      UPLOAD_SOIL_CARD: 300,
      UPLOAD_SEED_PACK: 300,
    };

    try {
      const res = await apiFetch<{
        readback_summary?: string;
        charged_paise?: number;
        budget?: { remaining_paise: number; cap_paise: number };
        detail?: string;
      }>("/api/v1/ai/gate", {
        method: "POST",
        body: JSON.stringify({
          session_id: sessionId,
          cluster_id: "khed-pune-01",
          farmer_id: "farmer_a_demo",
          explicit_action: action,
          service_kind: serviceMap[action],
          locale,
          input_text_or_ref:
            action === "TAP_SPEAK"
              ? voiceInput
              : action === "UPLOAD_SOIL_CARD"
              ? "soil_card_east_field.jpg"
              : "seed_pack_SB4421.jpg",
          estimated_cost_paise: costMap[action],
          requested_tool_calls: 1,
          multi_intent: false,
        }),
      });
      if (res.ok && res.data.budget) {
        setAiFeedback({
          kind: "success",
          text: `${res.data.readback_summary} (Charged ${formatPaiseToInr(
            res.data.charged_paise || 0
          )}; remaining cap ${formatPaiseToInr(res.data.budget.remaining_paise)})`,
          remainingPaise: res.data.budget.remaining_paise,
        });
        await refreshData();
      } else {
        setAiFeedback({
          kind: "error",
          text: res.data.detail || "AI invocation blocked by cost cap or gate.",
        });
      }
    } catch {
      setAiFeedback({ kind: "error", text: "Unable to reach AI gate." });
    }
  }

  async function handleCashAck(
    workRequest: WorkRequestRecord,
    party: "FARMER" | "PROVIDER"
  ) {
    try {
      const res = await apiFetch<CashSettlementRecord>("/api/v1/settlements/cash/ack", {
        method: "POST",
        body: JSON.stringify({
          idempotency_key: `cash-${workRequest.request_id}-${party}-${Date.now()}`,
          cluster_id: workRequest.cluster_id,
          work_request_id: workRequest.request_id,
          provider_id: workRequest.service_kind === "MACHINERY" ? "provider_a_demo" : "crew_a_demo",
          party,
          actor_id: party === "FARMER" ? workRequest.farmer_id : "provider_a_demo",
          actor_role: party === "FARMER" ? "FARMER" : "PROVIDER",
          paid_amount_paise: workRequest.quote.total_paise,
          agreed_platform_fee_paise: workRequest.quote.platform_fee_paise,
        }),
      });
      if (res.ok) {
        setStatusBanner(
          res.data.status === "RECONCILED_CASH"
            ? `Dual cash acknowledgement matched (${formatPaiseToInr(
                workRequest.quote.total_paise
              )}). Balanced ledger posted · ₹0 PSP fee · No platform custody.`
            : `${party} cash acknowledgement recorded. Counterparty confirmation still required — unilateral completion blocked.`
        );
        await refreshData();
      }
    } catch {
      setStatusBanner("Could not record cash acknowledgement.");
    }
  }

  return (
    <div>
      <div className="lang-bar" role="group" aria-label="Language selector">
        {(Object.keys(LOCALE_LABELS) as LocaleCode[]).map((code) => (
          <button
            key={code}
            type="button"
            className={`lang-btn${locale === code ? " active" : ""}`}
            onClick={() => setLocale(code)}
          >
            {LOCALE_LABELS[code]}
          </button>
        ))}
      </div>

      <section className="hero-banner">
        <span className="pill" style={{ background: "#E6EFE3", color: "#164C36" }}>
          Form-First Default · {aiCallsTotal} Explicit AI Calls
        </span>
        <h1>{t.heroTitle}</h1>
        <p>{t.heroSub}</p>
      </section>

      {statusBanner && (
        <div className="alert success" role="status">
          {statusBanner}
        </div>
      )}

      <div className="grid-2">
        {/* Requirement 1: Deterministic Form-First Intake */}
        <section className="card">
          <div className="card-head">
            <h2>{t.formTitle}</h2>
            <span className="pill">{t.formBadge}</span>
          </div>

          <form onSubmit={handleStructuredSubmit}>
            <div className="field">
              <label>{t.plotLabel}</label>
              <div className="tap-grid">
                {PLOTS.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`tap-card${plotIdx === idx ? " selected" : ""}`}
                    onClick={() => setPlotIdx(idx)}
                  >
                    <span>{p.label}</span>
                    <small>{p.display}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>{t.serviceLabel}</label>
              <div className="tap-grid">
                <button
                  type="button"
                  className={`tap-card${serviceKind === "MACHINERY" ? " selected" : ""}`}
                  onClick={() => handleServiceSwitch("MACHINERY")}
                >
                  <span>{t.machinery}</span>
                  <small>Rotavator, Cultivator</small>
                </button>
                <button
                  type="button"
                  className={`tap-card${serviceKind === "LABOUR" ? " selected" : ""}`}
                  onClick={() => handleServiceSwitch("LABOUR")}
                >
                  <span>{t.labour}</span>
                  <small>Cleanup, Weeding</small>
                </button>
              </div>
            </div>

            <div className="field">
              <label>{t.operationLabel}</label>
              <div className="tap-grid">
                {OPERATIONS[serviceKind].map((op) => (
                  <button
                    key={op.code}
                    type="button"
                    className={`tap-card${operation === op.code ? " selected" : ""}`}
                    onClick={() => setOperation(op.code)}
                  >
                    <span>{op.label}</span>
                    <small>{op.rateNote}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="qty-input">{t.quantityLabel}</label>
              <input
                id="qty-input"
                type="number"
                min={1}
                max={20}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              />
            </div>

            <div className="field">
              <label>{t.paymentLabel}</label>
              <div className="tap-grid">
                <button
                  type="button"
                  className={`tap-card${paymentMethod === "CASH_DUAL_ACK" ? " selected" : ""}`}
                  onClick={() => setPaymentMethod("CASH_DUAL_ACK")}
                >
                  <span>Cash (Dual-Ack)</span>
                  <small>{t.cashOption}</small>
                </button>
                <button
                  type="button"
                  className={`tap-card${paymentMethod === "CONTRACTED_PSP" ? " selected" : ""}`}
                  onClick={() => setPaymentMethod("CONTRACTED_PSP")}
                >
                  <span>Contracted PSP</span>
                  <small>{t.pspOption}</small>
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={submitting}
            >
              {submitting ? "Submitting to Rust..." : t.submitForm}
            </button>
          </form>

          {lastResult && (
            <div className="alert success" style={{ marginTop: 12 }}>
              <strong>
                Order created directly in Rust · {lastResult.python_ai_calls_made} Python AI
                calls · {lastResult.stt_tts_calls_made} STT/TTS calls
              </strong>
              <div className="row">
                <span>Plot & area</span>
                <strong>
                  {lastResult.record.plot_label} ({lastResult.record.area_acres_display},{" "}
                  {lastResult.record.area_ha_display})
                </strong>
              </div>
              <div className="row">
                <span>Deterministic quote total</span>
                <strong className="money">
                  {formatPaiseToInr(lastResult.record.quote.total_paise)}
                </strong>
              </div>
              <div className="row">
                <span>AI cost charged</span>
                <strong className="money">₹0 (0 paise)</strong>
              </div>
            </div>
          )}
        </section>

        {/* Requirement 2: Explicit-Action Voice / OCR Gate + CH-02 Fallback */}
        <div>
          <section className="card">
            <div className="card-head">
              <h2>{t.voiceTitle}</h2>
              <span className="pill info">Per-session cap: ₹15</span>
            </div>
            <p className="muted" style={{ marginBottom: 10 }}>
              {t.voiceSub}
            </p>

            <div className="field">
              <label htmlFor="voice-sample">Voice utterance (Marathi / Hindi / English)</label>
              <input
                id="voice-sample"
                type="text"
                value={voiceInput}
                onChange={(e) => setVoiceInput(e.target.value)}
              />
            </div>

            <div style={{ display: "grid", gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary btn-full"
                onClick={() => triggerExplicitAi("TAP_SPEAK")}
              >
                ● {t.tapSpeak}
              </button>
              <div className="tap-grid" style={{ margin: 0 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => triggerExplicitAi("UPLOAD_SOIL_CARD")}
                >
                  {t.uploadSoil}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => triggerExplicitAi("UPLOAD_SEED_PACK")}
                >
                  {t.uploadSeed}
                </button>
              </div>
              <a href="/ops" className="btn btn-secondary btn-full">
                {t.askFpo}
              </a>
            </div>

            {aiFeedback && (
              <div
                className={`alert ${aiFeedback.kind === "success" ? "success" : "error"}`}
                role="status"
              >
                {aiFeedback.text}
              </div>
            )}
          </section>

          {/* Requirement 4: Dual-Acknowledged Cash Settlement */}
          <section className="card">
            <div className="card-head">
              <h2>{t.settlementTitle}</h2>
              <span className="pill">No platform wallet / custody</span>
            </div>
            <p className="muted" style={{ marginBottom: 10 }}>
              Both farmer and provider must confirm the exact paid amount. Unilateral claims stay
              pending; periodic provider fee invoicing avoids the ₹9 per-order PSP fee.
            </p>

            {requests.slice(0, 4).map((wr) => {
              const s = settlements[wr.request_id];
              return (
                <div
                  key={wr.request_id}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 11,
                    padding: 12,
                    marginBottom: 10,
                  }}
                >
                  <div className="card-head">
                    <strong>
                      {wr.operation} · {wr.plot_label}
                    </strong>
                    <span
                      className={`pill ${
                        s?.status === "RECONCILED_CASH"
                          ? ""
                          : s?.status === "AMOUNT_MISMATCH_DISPUTED"
                          ? "error"
                          : "warn"
                      }`}
                    >
                      {s ? s.status : wr.state}
                    </span>
                  </div>
                  <div className="row">
                    <span>Agreed total</span>
                    <strong className="money">{formatPaiseToInr(wr.quote.total_paise)}</strong>
                  </div>
                  <div className="row">
                    <span>Farmer ack / Provider ack</span>
                    <strong className="money">
                      {s?.farmer_ack_paise ? formatPaiseToInr(s.farmer_ack_paise) : "Pending"} /{" "}
                      {s?.provider_ack_paise ? formatPaiseToInr(s.provider_ack_paise) : "Pending"}
                    </strong>
                  </div>
                  {s?.status !== "RECONCILED_CASH" && (
                    <div className="tap-grid" style={{ marginBottom: 0 }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => handleCashAck(wr, "FARMER")}
                      >
                        {t.ackFarmer}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => handleCashAck(wr, "PROVIDER")}
                      >
                        {t.ackProvider}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        </div>
      </div>
    </div>
  );
}
