"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ConfirmActionDialog,
  type ConfirmActionDetail,
} from "@/components/ConfirmActionDialog";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8080";

interface TenantBranding {
  tenant_brand_name: string;
  allowed_domain: string;
  invite_only: boolean;
  public_store_listing_enabled: boolean;
  trademark_clearance_approved: boolean;
  pilot_disclaimer: string;
}

interface RetentionPolicy {
  policy_version: number;
  raw_media_days: number;
  unverified_drafts_days: number;
  transcripts_days: number;
  ai_checkpoint_ttl_hours: number;
  audit_and_financial_days: number;
  updated_by: string;
  reason: string;
}

interface ApprovalRecord {
  approval_id: string;
  gate_key: string;
  status: string;
  approver_name: string;
  document_ref: string;
  expires_at: string | null;
}

interface PartnerRecord {
  partner_id: string;
  partner_name: string;
  kind: string;
  status: string;
  dpa_document_ref: string | null;
  hosting_region: string;
  dpdp_controls_validated: boolean;
  no_training_on_farmer_data: boolean;
  revoked_reason: string | null;
}

interface FeatureFlag {
  key: { region: string; category: string; channel: string };
  enabled: boolean;
  reason: string;
}

interface LegalHold {
  hold_id: string;
  subject_id: string;
  resource_scope: string;
  legal_basis: string;
  plain_language_explanation: string;
  active: boolean;
}

interface ComplianceSnapshot {
  tenant: TenantBranding;
  retention_policy: RetentionPolicy;
  approvals: ApprovalRecord[];
  partners: PartnerRecord[];
  feature_flags: FeatureFlag[];
  active_legal_holds: LegalHold[];
}

interface CrewProfile {
  crew_id: string;
  crew_name: string;
  region: string;
  capacity: number;
  wage_paise: number;
  statutory_min_wage_paise: number;
  labour_terms_version: string;
}

interface ConsentRecord {
  consent_id: string;
  subject_id: string;
  purpose: string;
  recipient: string;
  status: string;
  policy_version: string;
}

interface ChecklistResponse {
  finance_gate_status: string;
  outbound_referral_enabled: boolean;
  educational_checklist: string[];
  borrower_rights_notices: string[];
  official_manual_pathway: string;
}

interface AuditEvent {
  event_id: string;
  occurred_at: string;
  actor_id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  outcome: string;
  reason: string;
}

type TabKey = "labour" | "finance" | "privacy" | "ops";

interface PendingConfirmation {
  title: string;
  description: string;
  details: ConfirmActionDetail[];
  confirmLabel: string;
  variant: "danger" | "primary";
  triggerEl: HTMLElement | null;
  execute: () => Promise<void>;
}

async function safeJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export default function PilotHomePage() {
  const [tab, setTab] = useState<TabKey>("labour");
  const [snapshot, setSnapshot] = useState<ComplianceSnapshot | null>(null);
  const [crews, setCrews] = useState<CrewProfile[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [checklist, setChecklist] = useState<ChecklistResponse | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  // Farmer booking & grievance state
  const [dpdpAck, setDpdpAck] = useState(false);
  const [labourAck, setLabourAck] = useState(false);
  const [workersCount, setWorkersCount] = useState(4);
  const [grievanceText, setGrievanceText] = useState("");
  const [bookingResult, setBookingResult] = useState<string | null>(null);

  // Finance fallback state
  const [commodity, setCommodity] = useState("WHEAT");
  const [declaredValueInr, setDeclaredValueInr] = useState(50000);
  const [ltvPercent, setLtvPercent] = useState(65);
  const [receiptRef, setReceiptRef] = useState("WDRA-MH-2026-001");
  const [financeOutput, setFinanceOutput] = useState<string | null>(null);

  // Privacy rights output
  const [privacyOutput, setPrivacyOutput] = useState<string | null>(null);

  // Ops retention inputs
  const [rawMediaDays, setRawMediaDays] = useState(30);
  const [draftsDays, setDraftsDays] = useState(30);
  const [transcriptsDays, setTranscriptsDays] = useState(180);

  const loadAll = useCallback(async () => {
    try {
      const [snapRes, crewRes, consentRes, checkRes, auditRes] = await Promise.all([
        fetch(`${API_BASE}/api/v1/ops/compliance`),
        fetch(`${API_BASE}/api/v1/labour/crews`),
        fetch(`${API_BASE}/api/v1/consents?subject_id=farmer_pilot_001`),
        fetch(`${API_BASE}/api/v1/finance/checklist`),
        fetch(`${API_BASE}/api/v1/ops/audit`),
      ]);
      if (snapRes.ok) {
        const snap: ComplianceSnapshot = await snapRes.json();
        setSnapshot(snap);
        setRawMediaDays(snap.retention_policy.raw_media_days);
        setDraftsDays(snap.retention_policy.unverified_drafts_days);
        setTranscriptsDays(snap.retention_policy.transcripts_days);
      }
      if (crewRes.ok) setCrews(await crewRes.json());
      if (consentRes.ok) setConsents(await consentRes.json());
      if (checkRes.ok) setChecklist(await checkRes.json());
      if (auditRes.ok) setAudit(await auditRes.json());
    } catch {
      setErrorMsg("Unable to reach Rust compliance API at " + API_BASE);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleBookCrew(crew: CrewProfile) {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!dpdpAck || !labourAck) {
      setErrorMsg(
        "Please review and acknowledge both the DPDP privacy notice and Mazdoor labour terms before booking."
      );
      return;
    }
    try {
      const consentRes = await fetch(`${API_BASE}/api/v1/consents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject_id: "farmer_pilot_001",
          actor_id: "farmer_pilot_001",
          purpose: "LABOUR_BOOKING",
          recipient: crew.crew_name,
          field_scope: ["coarse_village", "work_window"],
          policy_version: "COUNSEL-DPDP-2026-01",
          locale: "mr-IN",
          ttl_days: 30,
        }),
      });
      const consentData = await safeJson(consentRes);
      if (!consentRes.ok) {
        setErrorMsg(
          typeof consentData.detail === "string"
            ? consentData.detail
            : "Consent capture failed"
        );
        return;
      }

      const dispatchRes = await fetch(`${API_BASE}/api/v1/labour/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          farmer_id: "farmer_pilot_001",
          crew_id: crew.crew_id,
          region: crew.region,
          channel: "PWA",
          workers_requested: workersCount,
          consent_id: consentData.consent_id,
          labour_disclaimer_acknowledged: labourAck,
          continuous_location_surveillance: false,
        }),
      });
      const dispatchData = await safeJson(dispatchRes);
      if (!dispatchRes.ok) {
        setErrorMsg(
          typeof dispatchData.detail === "string"
            ? dispatchData.detail
            : "Dispatch blocked by compliance gate"
        );
        return;
      }
      setBookingResult(JSON.stringify(dispatchData, null, 2));
      setStatusMsg("Crew booking dispatched under verified labour & DPDP controls.");
      await loadAll();
    } catch {
      setErrorMsg("Unable to complete crew booking request. Please try again.");
    }
  }

  function requestBookCrew(crew: CrewProfile, triggerEl: HTMLElement | null) {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!dpdpAck || !labourAck) {
      setErrorMsg(
        "Please review and acknowledge both the DPDP privacy notice and Mazdoor labour terms before booking."
      );
      return;
    }
    const perWorkerWage = (crew.wage_paise / 100).toFixed(0);
    const totalDailyWage = ((crew.wage_paise / 100) * workersCount).toFixed(0);
    setPendingConfirmation({
      title: "Confirm Consent & Crew Booking",
      description:
        "Review the booking and consent details below. Confirming will record your DPDP consent and dispatch the verified Mazdoor crew.",
      details: [
        { label: "Crew", value: `${crew.crew_name} (${crew.region})` },
        {
          label: "Workers requested",
          value: `${workersCount} of ${crew.capacity} capacity`,
        },
        {
          label: "Wage summary",
          value: `INR ${perWorkerWage}/worker-day (Est. INR ${totalDailyWage}/day)`,
        },
        { label: "DPDP policy version", value: "COUNSEL-DPDP-2026-01" },
        { label: "Labour terms version", value: crew.labour_terms_version },
      ],
      confirmLabel: "Confirm & Book Crew",
      variant: "primary",
      triggerEl,
      execute: () => handleBookCrew(crew),
    });
  }

  async function handleSubmitGrievance() {
    setErrorMsg(null);
    const res = await fetch(`${API_BASE}/api/v1/labour/grievances`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reporter_id: "farmer_pilot_001",
        reporter_role: "FARMER",
        crew_id: crews[0]?.crew_id ?? null,
        summary: grievanceText || "Requesting safety shade and wage receipt verification",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.detail ?? "Failed to submit grievance");
      return;
    }
    setGrievanceText("");
    setBookingResult(JSON.stringify(data, null, 2));
    setStatusMsg("Non-retaliatory grievance logged with anti-retaliation shield.");
    await loadAll();
  }

  async function handleHypotheticalCalc() {
    setErrorMsg(null);
    const res = await fetch(`${API_BASE}/api/v1/finance/hypothetical-estimate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commodity,
        declared_value_paise: declaredValueInr * 100,
        indicative_ltv_percent: ltvPercent,
        indicative_annual_rate_bps: 950,
        tenure_days: 180,
      }),
    });
    const data = await res.json();
    setFinanceOutput(JSON.stringify(data, null, 2));
  }

  async function handleManualHandoff() {
    setErrorMsg(null);
    const res = await fetch(`${API_BASE}/api/v1/finance/manual-handoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject_id: "farmer_pilot_001",
        warehouse_receipt_ref: receiptRef,
        commodity,
        notes: "Self-directed branch visit; no credentials shared.",
      }),
    });
    const data = await res.json();
    setFinanceOutput(JSON.stringify(data, null, 2));
    setStatusMsg("Manual handoff receipt generated (NOT_SUBMITTED — zero outbound referral).");
    await loadAll();
  }

  async function handleTestBlockedLiveReferral() {
    setErrorMsg(null);
    const res = await fetch(`${API_BASE}/api/v1/finance/referrals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: {
          region: "MH-PUNE-KHED",
          channel: "PWA",
          partner_id: "demo_regulated_lender",
        },
        subject_id: "farmer_pilot_001",
        receipt_id: receiptRef,
        offer_id: "offer_demo_1",
        consent_id: "00000000-0000-0000-0000-000000000001",
        acknowledge_offer_terms_hash: "demo_kfs_hash",
      }),
    });
    const data = await res.json();
    setFinanceOutput(JSON.stringify({ http_status: res.status, response: data }, null, 2));
    await loadAll();
  }

  async function handleWithdrawConsent(consentId: string) {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/consents/${consentId}/withdraw`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor_id: "farmer_pilot_001",
          reason: "Farmer withdrew consent from PWA",
        }),
      });
      const data = await safeJson(res);
      if (!res.ok) {
        setErrorMsg(
          typeof data.detail === "string"
            ? data.detail
            : "Failed to withdraw consent."
        );
        return;
      }
      setPrivacyOutput(JSON.stringify(data, null, 2));
      setStatusMsg("Consent withdrawn — future partner sharing immediately blocked.");
      await loadAll();
    } catch {
      setErrorMsg("Unable to withdraw consent. Please try again.");
    }
  }

  function requestWithdrawConsent(
    consent: ConsentRecord,
    triggerEl: HTMLElement | null
  ) {
    setPendingConfirmation({
      title: "Confirm Consent Withdrawal",
      description:
        "Withdrawing this consent immediately blocks future partner data sharing for this purpose. This action cannot be undone.",
      details: [
        { label: "Subject", value: consent.subject_id },
        { label: "Purpose", value: consent.purpose },
        { label: "Recipient", value: consent.recipient },
        { label: "Policy version", value: consent.policy_version },
      ],
      confirmLabel: "Withdraw Consent",
      variant: "danger",
      triggerEl,
      execute: () => handleWithdrawConsent(consent.consent_id),
    });
  }

  async function handleRequestDeletion() {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/privacy/deletions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject_id: "farmer_pilot_001",
          actor_id: "farmer_pilot_001",
          reason: "Delete eligible voice recordings and drafts",
        }),
      });
      const data = await safeJson(res);
      if (!res.ok) {
        setErrorMsg(
          typeof data.detail === "string"
            ? data.detail
            : "Failed to submit deletion request."
        );
        return;
      }
      setPrivacyOutput(JSON.stringify(data, null, 2));
      setStatusMsg("Deletion propagated across object storage, search index, and cache.");
      await loadAll();
    } catch {
      setErrorMsg("Unable to submit deletion request. Please try again.");
    }
  }

  function requestDeletion(triggerEl: HTMLElement | null) {
    const policy = snapshot?.retention_policy;
    setPendingConfirmation({
      title: "Confirm Data Deletion Request",
      description:
        "This permanently purges eligible raw voice recordings and unverified drafts across object storage, search indexes, and caches while preserving disclosed statutory legal holds.",
      details: [
        { label: "Subject", value: "farmer_pilot_001" },
        { label: "Deletion scope", value: "Eligible raw media & unverified drafts" },
        {
          label: "Retention policy",
          value: `v${policy?.policy_version ?? 1} (${policy?.raw_media_days ?? 30}d media / ${policy?.unverified_drafts_days ?? 30}d drafts)`,
        },
      ],
      confirmLabel: "Confirm Deletion",
      variant: "danger",
      triggerEl,
      execute: handleRequestDeletion,
    });
  }

  async function handleExportData() {
    const res = await fetch(`${API_BASE}/api/v1/privacy/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject_id: "farmer_pilot_001",
        actor_id: "farmer_pilot_001",
      }),
    });
    const data = await res.json();
    setPrivacyOutput(JSON.stringify(data, null, 2));
    await loadAll();
  }

  async function handleUpdateRetention() {
    const res = await fetch(`${API_BASE}/api/v1/ops/retention-policy`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actor_id: "ops_dpo_khed",
        reason: "Updated DPDP retention schedule via Ops console",
        raw_media_days: Number(rawMediaDays),
        unverified_drafts_days: Number(draftsDays),
        transcripts_days: Number(transcriptsDays),
        ai_checkpoint_ttl_hours: 24,
        audit_and_financial_days: 2555,
      }),
    });
    if (res.ok) {
      setStatusMsg("DPDP retention schedule updated at runtime without code redeployment.");
      await loadAll();
    }
  }

  async function handleRevokePartner(partnerId: string) {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/ops/partners/${partnerId}/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor_id: "ops_compliance_admin",
          reason: "Revoked via Ops compliance console",
        }),
      });
      const data = await safeJson(res);
      if (!res.ok) {
        setErrorMsg(
          typeof data.detail === "string"
            ? data.detail
            : `Failed to revoke partner '${partnerId}'.`
        );
        return;
      }
      setStatusMsg(`Partner '${partnerId}' revoked immediately.`);
      await loadAll();
    } catch {
      setErrorMsg(`Unable to revoke partner '${partnerId}'. Please try again.`);
    }
  }

  function requestRevokePartner(
    partner: PartnerRecord,
    triggerEl: HTMLElement | null
  ) {
    setPendingConfirmation({
      title: "Confirm Partner DPA Revocation",
      description:
        "Revoking this partner immediately disables vendor access across the compliance control plane and marks the DPA as REVOKED.",
      details: [
        { label: "Partner", value: `${partner.partner_name} (${partner.kind})` },
        { label: "DPA reference", value: partner.dpa_document_ref ?? "Pending" },
        { label: "Hosting region", value: partner.hosting_region },
      ],
      confirmLabel: "Revoke Partner",
      variant: "danger",
      triggerEl,
      execute: () => handleRevokePartner(partner.partner_id),
    });
  }

  async function handleConfirmPendingAction() {
    if (!pendingConfirmation || isConfirming) {
      return;
    }
    setIsConfirming(true);
    try {
      await pendingConfirmation.execute();
    } finally {
      setIsConfirming(false);
      setPendingConfirmation(null);
    }
  }

  function handleCancelPendingAction() {
    if (isConfirming) {
      return;
    }
    setPendingConfirmation(null);
  }

  async function handlePlaceLegalHold() {
    const res = await fetch(`${API_BASE}/api/v1/ops/legal-holds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actor_id: "ops_legal_desk",
        subject_id: "farmer_pilot_001",
        resource_scope: "dispute_case_001",
        legal_basis: "Open wage dispute statutory preservation",
        plain_language_explanation:
          "Your case transcript is temporarily preserved until the open wage dispute is resolved.",
      }),
    });
    if (res.ok) {
      setStatusMsg("Legal hold placed on dispute_case_001 for farmer_pilot_001.");
      await loadAll();
    }
  }

  const tenant = snapshot?.tenant;

  return (
    <main className="shell">
      <header className="topbar">
        <div className="topbar-row">
          <div>
            <h1 className="brand-title">
              {tenant?.tenant_brand_name ?? "Khed FPO Pilot Desk"}
            </h1>
            <div className="brand-meta">
              Domain: {tenant?.allowed_domain ?? "pilot.khed-fpo.internal"} | Public Store Listing:{" "}
              {tenant?.public_store_listing_enabled ? "Enabled" : "Disabled (Pending Trademark Clearance)"}
            </div>
          </div>
          <div className="btn-row">
            <span className="pill pill-invite">INVITE-ONLY FPO PILOT</span>
            <span className="pill pill-closed">FINANCE GATE: NO_OUTBOUND_REFERRAL</span>
          </div>
        </div>
      </header>

      {statusMsg && (
        <div className="banner banner-ok" role="status" aria-live="polite">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="banner banner-danger" role="alert">
          {errorMsg}
        </div>
      )}

      <nav className="tabs" aria-label="Pilot Compliance Surfaces">
        <button
          className={`tab-btn ${tab === "labour" ? "active" : ""}`}
          onClick={() => setTab("labour")}
        >
          1. Farm Work (Mazdoor Pilot)
        </button>
        <button
          className={`tab-btn ${tab === "finance" ? "active" : ""}`}
          onClick={() => setTab("finance")}
        >
          2. Storage &amp; Finance (Fallback)
        </button>
        <button
          className={`tab-btn ${tab === "privacy" ? "active" : ""}`}
          onClick={() => setTab("privacy")}
        >
          3. Privacy &amp; Data Rights
        </button>
        <button
          className={`tab-btn ${tab === "ops" ? "active" : ""}`}
          onClick={() => setTab("ops")}
        >
          4. Ops Compliance Control Plane
        </button>
      </nav>

      {tab === "labour" && (
        <section className="grid">
          <div className="card">
            <h2>Book Verified Mazdoor Crew</h2>
            <div className="banner banner-ok">
              <strong>Active Pilot Signoffs:</strong> DPDP Notices (COUNSEL-DPDP-2026-01), Labour
              Terms (COUNSEL-LAB-2026-01), Sarvam AI &amp; India Cloud DPAs archived.
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={dpdpAck}
                onChange={(e) => setDpdpAck(e.target.checked)}
              />
              <span>
                I have reviewed the counsel-approved DPDP privacy notice (minimal sharing, 30-day
                raw audio / 180-day transcript retention, withdrawable anytime).
              </span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={labourAck}
                onChange={(e) => setLabourAck(e.target.checked)}
              />
              <span>
                I acknowledge the Mazdoor labour platform terms: verified adult crews, lawful
                minimum wage protection, and zero continuous worker location surveillance.
              </span>
            </label>
            <div className="field">
              <label htmlFor="workersCount">Workers Requested</label>
              <input
                id="workersCount"
                type="number"
                min={1}
                max={6}
                value={workersCount}
                onChange={(e) => setWorkersCount(Number(e.target.value))}
              />
            </div>
            {crews.map((crew) => (
              <div key={crew.crew_id} className="list-item">
                <strong>{crew.crew_name}</strong>
                <div className="muted">
                  Region: {crew.region} | Capacity: {crew.capacity} | Wage: INR{" "}
                  {(crew.wage_paise / 100).toFixed(0)}/worker-day (Min: INR{" "}
                  {(crew.statutory_min_wage_paise / 100).toFixed(0)})
                </div>
                <div className="btn-row">
                  <button
                    className="btn"
                    onClick={(e) => requestBookCrew(crew, e.currentTarget)}
                  >
                    Grant Consent &amp; Book Crew
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Non-Retaliatory Worker / Service Grievance</h2>
            <p className="muted">
              Farmers, workers, or FPO coordinators may submit safety, wage, or service complaints
              without retaliation or dispatch penalty.
            </p>
            <div className="field">
              <label htmlFor="grievanceText">Grievance Details</label>
              <textarea
                id="grievanceText"
                rows={3}
                placeholder="Describe any safety, wage, or service concern..."
                value={grievanceText}
                onChange={(e) => setGrievanceText(e.target.value)}
              />
            </div>
            <button className="btn btn-secondary" onClick={handleSubmitGrievance}>
              Submit Protected Grievance
            </button>
            {bookingResult && (
              <>
                <h3>Verified Rust Policy Response</h3>
                <pre className="mono">{bookingResult}</pre>
              </>
            )}
          </div>
        </section>
      )}

      {tab === "finance" && (
        <section className="grid">
          <div className="card">
            <h2>Credit Exploration — Truthful Fallback</h2>
            <div className="banner banner-danger">
              <strong>RBI Finance Gate Hard-Closed (NO_OUTBOUND_REFERRAL):</strong> Live lender
              referrals (FIN-01 through FIN-07) are disabled until RBI counsel and regulated lender
              contracts are signed. No financial credentials are collected.
            </div>
            <h3>Educational Eligibility Checklist</h3>
            <ul>
              {(checklist?.educational_checklist ?? []).map((item, idx) => (
                <li key={idx} className="muted">
                  {item}
                </li>
              ))}
            </ul>
            <h3>Borrower Rights Notice</h3>
            <ul>
              {(checklist?.borrower_rights_notices ?? []).map((item, idx) => (
                <li key={idx} className="muted">
                  {item}
                </li>
              ))}
            </ul>
            <div className="btn-row">
              <button className="btn btn-danger" onClick={handleTestBlockedLiveReferral}>
                Verify FIN-04 Live Referral Blocked
              </button>
            </div>
          </div>

          <div className="card">
            <h2>Hypothetical Estimate &amp; Manual Handoff</h2>
            <div className="banner banner-warning">
              <strong>Hypothetical Only:</strong> Calculations below are educational illustrations,
              not an underwriting decision, lender offer, or loan approval.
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
              <label htmlFor="declaredVal">Declared Produce Value (INR)</label>
              <input
                id="declaredVal"
                type="number"
                value={declaredValueInr}
                onChange={(e) => setDeclaredValueInr(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="ltv">Illustrative LTV (%)</label>
              <input
                id="ltv"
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
              <button className="btn btn-secondary" onClick={handleHypotheticalCalc}>
                Calculate Hypothetical Estimate
              </button>
              <button className="btn" onClick={handleManualHandoff}>
                Generate NOT_SUBMITTED Handoff Receipt
              </button>
            </div>
            {financeOutput && (
              <>
                <h3>Finance Gate Output</h3>
                <pre className="mono">{financeOutput}</pre>
              </>
            )}
          </div>
        </section>
      )}

      {tab === "privacy" && (
        <section className="grid">
          <div className="card">
            <h2>Consent Withdrawal &amp; Data Rights (DPDP 2025)</h2>
            <p className="muted">
              Active Retention Policy v{snapshot?.retention_policy.policy_version ?? 1}: Raw media{" "}
              <strong>{snapshot?.retention_policy.raw_media_days ?? 30}d</strong>, Unverified
              drafts <strong>{snapshot?.retention_policy.unverified_drafts_days ?? 30}d</strong>,
              Transcripts <strong>{snapshot?.retention_policy.transcripts_days ?? 180}d</strong>.
            </p>
            <div className="btn-row">
              <button className="btn btn-secondary" onClick={handleExportData}>
                Export My Data
              </button>
              <button
                className="btn btn-danger"
                onClick={(e) => requestDeletion(e.currentTarget)}
              >
                Request Deletion (Purge Eligible Media &amp; Drafts)
              </button>
            </div>
            <h3>Recorded Consents (farmer_pilot_001)</h3>
            {consents.length === 0 && (
              <p className="muted">No consents recorded yet. Book a crew in Tab 1 to create one.</p>
            )}
            {consents.map((c) => (
              <div key={c.consent_id} className="list-item">
                <strong>
                  {c.purpose} → {c.recipient}
                </strong>
                <div className="muted">
                  Status: <span className={`pill ${c.status === "ACTIVE" ? "pill-ok" : "pill-closed"}`}>{c.status}</span> | Policy: {c.policy_version}
                </div>
                {c.status === "ACTIVE" && (
                  <div className="btn-row">
                    <button
                      className="btn btn-danger"
                      onClick={(e) => requestWithdrawConsent(c, e.currentTarget)}
                    >
                      Withdraw Consent Immediately
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Deterministic Rights Execution Output</h2>
            <p className="muted">
              Deletion propagates across object storage, search indexes, and caches while preserving
              disclosed statutory legal holds. External third-party erasure is never falsely
              promised.
            </p>
            <pre className="mono">
              {privacyOutput ?? "Trigger a data export, consent withdrawal, or deletion request to inspect the audited report."}
            </pre>
          </div>
        </section>
      )}

      {tab === "ops" && (
        <section className="grid">
          <div className="card">
            <h2>DPDP Retention Policy &amp; Legal Holds (No Redeploy)</h2>
            <div className="field">
              <label htmlFor="rawMediaDays">Raw Media Retention (days)</label>
              <input
                id="rawMediaDays"
                type="number"
                value={rawMediaDays}
                onChange={(e) => setRawMediaDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="draftsDays">Unverified Drafts Retention (days)</label>
              <input
                id="draftsDays"
                type="number"
                value={draftsDays}
                onChange={(e) => setDraftsDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="transcriptsDays">Transcripts Retention (days)</label>
              <input
                id="transcriptsDays"
                type="number"
                value={transcriptsDays}
                onChange={(e) => setTranscriptsDays(Number(e.target.value))}
              />
            </div>
            <div className="btn-row">
              <button className="btn" onClick={handleUpdateRetention}>
                Save Retention Policy
              </button>
              <button className="btn btn-secondary" onClick={handlePlaceLegalHold}>
                Place Dispute Legal Hold
              </button>
            </div>

            <h3>Region / Category / Channel Feature Flags</h3>
            {(snapshot?.feature_flags ?? []).map((flag, i) => (
              <div key={i} className="list-item">
                <strong>
                  {flag.key.region} / {flag.key.category} / {flag.key.channel}
                </strong>{" "}
                <span className={`pill ${flag.enabled ? "pill-ok" : "pill-closed"}`}>
                  {flag.enabled ? "ENABLED" : "HARD-CLOSED"}
                </span>
                <div className="muted">{flag.reason}</div>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Counsel Signoffs &amp; Partner DPA Register</h2>
            {(snapshot?.approvals ?? []).map((a) => (
              <div key={a.approval_id} className="list-item">
                <strong>{a.gate_key}</strong>{" "}
                <span className={`pill ${a.status === "APPROVED" ? "pill-ok" : "pill-warn"}`}>
                  {a.status}
                </span>
                <div className="muted">
                  Ref: {a.document_ref} | Approver: {a.approver_name}
                </div>
              </div>
            ))}

            <h3>Vendor &amp; Partner DPAs</h3>
            {(snapshot?.partners ?? []).map((p) => (
              <div key={p.partner_id} className="list-item">
                <strong>
                  {p.partner_name} ({p.kind})
                </strong>{" "}
                <span
                  className={`pill ${
                    p.status === "APPROVED"
                      ? "pill-ok"
                      : p.status === "REVOKED"
                      ? "pill-closed"
                      : "pill-warn"
                  }`}
                >
                  {p.status}
                </span>
                <div className="muted">
                  Region: {p.hosting_region} | DPA: {p.dpa_document_ref ?? "Pending"} | DPDP
                  Controls Validated: {p.dpdp_controls_validated ? "Yes" : "No"}
                </div>
                {p.status === "APPROVED" && (
                  <div className="btn-row">
                    <button
                      className="btn btn-danger"
                      onClick={(e) => requestRevokePartner(p, e.currentTarget)}
                    >
                      Revoke Partner Immediately
                    </button>
                  </div>
                )}
              </div>
            ))}

            <h3>Recent Compliance Audit Events ({audit.length})</h3>
            {audit.slice(0, 5).map((evt) => (
              <div key={evt.event_id} className="list-item">
                <strong>{evt.action}</strong> — <span className="pill pill-ok">{evt.outcome}</span>
                <div className="muted">
                  Actor: {evt.actor_id} | {evt.reason}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <ConfirmActionDialog
        open={pendingConfirmation !== null}
        title={pendingConfirmation?.title ?? ""}
        description={pendingConfirmation?.description ?? ""}
        details={pendingConfirmation?.details}
        confirmLabel={pendingConfirmation?.confirmLabel ?? "Confirm"}
        variant={pendingConfirmation?.variant ?? "danger"}
        pending={isConfirming}
        returnFocusTo={pendingConfirmation?.triggerEl ?? null}
        onConfirm={handleConfirmPendingAction}
        onCancel={handleCancelPendingAction}
      />
    </main>
  );
}
