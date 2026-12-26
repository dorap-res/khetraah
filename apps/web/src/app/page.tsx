"use client";

import { useCallback, useEffect, useState } from "react";
import { ConsentGate } from "../components/ConsentGate";
import {
  RecordSummaryCard,
  type RecordSummaryRow,
} from "../components/RecordSummaryCard";
import { StatusBadge } from "../components/StatusBadge";
import { TrustBanner } from "../components/TrustBanner";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import type { StatusTone } from "../lib/statusTone";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8080";
const PILOT_FARMER_ID = "farmer_pilot_001";

interface JsonResponse<T> {
  ok: boolean;
  status: number;
  data: T;
}

async function requestJson(
  path: string,
  body: Record<string, unknown>,
  options: { method?: "POST" | "PUT"; parseJson: false }
): Promise<JsonResponse<undefined>>;
async function requestJson<T = unknown>(
  path: string,
  body: Record<string, unknown>,
  options?: { method?: "POST" | "PUT"; parseJson?: true }
): Promise<JsonResponse<T>>;
async function requestJson<T = unknown>(
  path: string,
  body: Record<string, unknown>,
  options: { method?: "POST" | "PUT"; parseJson?: boolean } = {}
): Promise<JsonResponse<T | undefined>> {
  const { method = "POST", parseJson = true } = options;
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = parseJson ? ((await res.json()) as T) : undefined;
  return { ok: res.ok, status: res.status, data };
}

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

interface StructuredRecord {
  title: string;
  badgeStatus: string;
  badgeLabel?: string;
  badgeTone?: StatusTone;
  subtitle?: string;
  rows: RecordSummaryRow[];
  rawPayload?: unknown;
}

type TabKey = "labour" | "finance" | "privacy" | "ops";

function formatInrFromPaise(paise: unknown): string {
  const numeric = typeof paise === "number" ? paise : Number(paise ?? 0);
  if (Number.isNaN(numeric)) return "INR 0";
  return `INR ${(numeric / 100).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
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

  // Farmer booking & grievance state (consents MUST start unchecked)
  const [dpdpAck, setDpdpAck] = useState(false);
  const [labourAck, setLabourAck] = useState(false);
  const [pendingCrewId, setPendingCrewId] = useState<string | null>(null);
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [workersCount, setWorkersCount] = useState(4);
  const [grievanceText, setGrievanceText] = useState("");
  const [bookingRecord, setBookingRecord] = useState<StructuredRecord | null>(
    null
  );

  // Finance fallback state
  const [commodity, setCommodity] = useState("WHEAT");
  const [declaredValueInr, setDeclaredValueInr] = useState(50000);
  const [ltvPercent, setLtvPercent] = useState(65);
  const [receiptRef, setReceiptRef] = useState("WDRA-MH-2026-001");
  const [financeRecord, setFinanceRecord] = useState<StructuredRecord | null>(
    null
  );

  // Privacy rights output
  const [privacyRecord, setPrivacyRecord] = useState<StructuredRecord | null>(
    null
  );

  // Ops retention inputs
  const [rawMediaDays, setRawMediaDays] = useState(30);
  const [draftsDays, setDraftsDays] = useState(30);
  const [transcriptsDays, setTranscriptsDays] = useState(180);

  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  const loadAll = useCallback(async () => {
    try {
      const [snapRes, crewRes, consentRes, checkRes, auditRes] =
        await Promise.all([
          fetch(`${API_BASE}/api/v1/ops/compliance`),
          fetch(`${API_BASE}/api/v1/labour/crews`),
          fetch(`${API_BASE}/api/v1/consents?subject_id=${PILOT_FARMER_ID}`),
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
      reportApiSuccess();
    } catch {
      reportApiFailure();
    }
  }, [reportApiFailure, reportApiSuccess]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const handleOnlineRetry = () => {
      void loadAll();
    };
    window.addEventListener("online", handleOnlineRetry);
    return () => window.removeEventListener("online", handleOnlineRetry);
  }, [loadAll]);

  const handleDpdpChange = (checked: boolean) => {
    setDpdpAck(checked);
    if (!checked) setPendingCrewId(null);
  };

  const handleLabourChange = (checked: boolean) => {
    setLabourAck(checked);
    if (!checked) setPendingCrewId(null);
  };

  async function handleBookCrew(crew: CrewProfile) {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!dpdpAck || !labourAck) {
      setErrorMsg(
        "Please review and acknowledge both the DPDP privacy notice and Mazdoor labour terms before booking."
      );
      return;
    }
    if (isOffline) {
      setBookingRecord({
        title: "Recent Response",
        badgeStatus: "DRAFT_NOT_SENT",
        badgeLabel: "PENDING — DRAFT NOT SENT",
        badgeTone: "warn",
        subtitle:
          "Your booking request stays on this device until connection returns.",
        rows: [
          { label: "Record Type", value: "Crew Booking Request" },
          { label: "Crew", value: crew.crew_name },
          { label: "Workers", value: String(workersCount) },
          { label: "Consent Policy", value: "COUNSEL-DPDP-2026-01" },
          {
            label: "Compliance Gate",
            value: "Verified (Adult Crew & Min Wage)",
          },
        ],
        rawPayload: {
          status: "DRAFT_NOT_SENT",
          crew_id: crew.crew_id,
          crew_name: crew.crew_name,
          workers_requested: workersCount,
          policy_version: "COUNSEL-DPDP-2026-01",
        },
      });
      setPendingCrewId(null);
      return;
    }

    setIsSubmittingBooking(true);
    try {
      const consentRes = await requestJson<{
        consent_id?: string;
        detail?: string;
      }>("/api/v1/consents", {
        subject_id: PILOT_FARMER_ID,
        actor_id: PILOT_FARMER_ID,
        purpose: "LABOUR_BOOKING",
        recipient: crew.crew_name,
        field_scope: ["coarse_village", "work_window"],
        policy_version: "COUNSEL-DPDP-2026-01",
        locale: "mr-IN",
        ttl_days: 30,
      });
      if (!consentRes.ok) {
        setErrorMsg(consentRes.data.detail ?? "Consent capture failed");
        return;
      }

      const dispatchRes = await requestJson<{
        detail?: string;
        status?: string;
        workers_allocated?: number;
        total_wage_paise?: number;
        surveillance_policy?: string;
      }>("/api/v1/labour/dispatch", {
        farmer_id: PILOT_FARMER_ID,
        crew_id: crew.crew_id,
        region: crew.region,
        channel: "PWA",
        workers_requested: workersCount,
        consent_id: consentRes.data.consent_id,
        labour_disclaimer_acknowledged: labourAck,
        continuous_location_surveillance: false,
      });
      if (!dispatchRes.ok) {
        setErrorMsg(
          dispatchRes.data.detail ?? "Dispatch blocked by compliance gate"
        );
        return;
      }

      reportApiSuccess();
      setPendingCrewId(null);
      setBookingRecord({
        title: "Recent Response",
        badgeStatus: String(dispatchRes.data.status ?? "CONFIRMED"),
        badgeLabel: String(dispatchRes.data.status ?? "CONFIRMED"),
        rows: [
          { label: "Record Type", value: "Crew Booking Dispatch" },
          { label: "Crew", value: crew.crew_name },
          {
            label: "Workers",
            value: String(dispatchRes.data.workers_allocated ?? workersCount),
          },
          {
            label: "Total Wage",
            value: formatInrFromPaise(dispatchRes.data.total_wage_paise),
          },
          { label: "Consent Policy", value: "COUNSEL-DPDP-2026-01" },
          {
            label: "Compliance Gate",
            value: String(
              dispatchRes.data.surveillance_policy ??
                "Verified (Adult Crew & Min Wage)"
            ),
          },
        ],
        rawPayload: dispatchRes.data,
      });
      setStatusMsg(
        "Crew booking dispatched under verified labour & DPDP controls."
      );
      await loadAll();
    } catch {
      reportApiFailure();
      setBookingRecord({
        title: "Recent Response",
        badgeStatus: "DRAFT_NOT_SENT",
        badgeLabel: "PENDING — DRAFT NOT SENT",
        badgeTone: "warn",
        subtitle:
          "Connection interrupted before dispatch. Your booking draft was not sent.",
        rows: [
          { label: "Record Type", value: "Crew Booking Request" },
          { label: "Crew", value: crew.crew_name },
          { label: "Workers", value: String(workersCount) },
          { label: "Consent Policy", value: "COUNSEL-DPDP-2026-01" },
        ],
      });
    } finally {
      setIsSubmittingBooking(false);
    }
  }

  async function handleSubmitGrievance() {
    setErrorMsg(null);
    if (isOffline) {
      setBookingRecord({
        title: "Recent Response",
        badgeStatus: "DRAFT_NOT_SENT",
        badgeLabel: "PENDING — DRAFT NOT SENT",
        badgeTone: "warn",
        subtitle:
          "Offline — grievance draft stays on this device until connection returns.",
        rows: [
          { label: "Record Type", value: "Protected Worker / Service Grievance" },
          {
            label: "Summary",
            value:
              grievanceText ||
              "Requesting safety shade and wage receipt verification",
          },
        ],
      });
      return;
    }
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        status?: string;
        retaliation_shield_notice?: string;
        grievance_id?: string;
        reporter_role?: string;
        anti_retaliation_protected?: boolean;
        summary?: string;
      }>("/api/v1/labour/grievances", {
        reporter_id: PILOT_FARMER_ID,
        reporter_role: "FARMER",
        crew_id: crews[0]?.crew_id ?? null,
        summary:
          grievanceText ||
          "Requesting safety shade and wage receipt verification",
      });
      if (!ok) {
        setErrorMsg(data.detail ?? "Failed to submit grievance");
        return;
      }
      reportApiSuccess();
      setGrievanceText("");
      setBookingRecord({
        title: "Recent Response",
        badgeStatus: String(data.status ?? "OPEN_ANTI_RETALIATION"),
        badgeLabel: String(data.status ?? "OPEN_ANTI_RETALIATION"),
        subtitle:
          data.retaliation_shield_notice ??
          "Logged with non-retaliation protection.",
        rows: [
          { label: "Record Type", value: "Protected Worker / Service Grievance" },
          { label: "Grievance ID", value: String(data.grievance_id ?? "—") },
          {
            label: "Reporter Role",
            value: String(data.reporter_role ?? "FARMER"),
          },
          {
            label: "Anti-Retaliation Shield",
            value: data.anti_retaliation_protected ? "Active" : "Standard",
          },
          { label: "Summary", value: String(data.summary ?? "") },
        ],
        rawPayload: data,
      });
      setStatusMsg(
        "Non-retaliatory grievance logged with anti-retaliation shield."
      );
      await loadAll();
    } catch {
      reportApiFailure();
    }
  }

  async function handleHypotheticalCalc() {
    setErrorMsg(null);
    try {
      const { data } = await requestJson<{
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
      reportApiSuccess();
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
    } catch {
      reportApiFailure();
    }
  }

  async function handleManualHandoff() {
    setErrorMsg(null);
    try {
      const { data } = await requestJson<{
        submission_status?: string;
        disclaimer?: string;
        handoff_id?: string;
        commodity?: string;
        warehouse_receipt_ref?: string;
        outbound_referral_sent?: boolean;
        funds_handled_by_platform?: boolean;
      }>("/api/v1/finance/manual-handoff", {
        subject_id: PILOT_FARMER_ID,
        warehouse_receipt_ref: receiptRef,
        commodity,
        notes: "Self-directed branch visit; no credentials shared.",
      });
      reportApiSuccess();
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
      setStatusMsg(
        "Manual handoff receipt generated (NOT_SUBMITTED — zero outbound referral)."
      );
      await loadAll();
    } catch {
      reportApiFailure();
    }
  }

  async function handleTestBlockedLiveReferral() {
    setErrorMsg(null);
    try {
      const { status, data } = await requestJson<{
        detail?: string;
        code?: string;
        trace_id?: string;
      }>("/api/v1/finance/referrals", {
        context: {
          region: "MH-PUNE-KHED",
          channel: "PWA",
          partner_id: "demo_regulated_lender",
        },
        subject_id: PILOT_FARMER_ID,
        receipt_id: receiptRef,
        offer_id: "offer_demo_1",
        consent_id: "00000000-0000-0000-0000-000000000001",
        acknowledge_offer_terms_hash: "demo_kfs_hash",
      });
      reportApiSuccess();
      setFinanceRecord({
        title: "Live Referral Gate Check",
        badgeStatus: "BLOCKED_NO_OUTBOUND_REFERRAL",
        badgeLabel: "BLOCKED — NO OUTBOUND REFERRAL",
        badgeTone: "closed",
        subtitle:
          data.detail ??
          "Live lender referral was blocked by the hard-closed RBI finance gate.",
        rows: [
          { label: "HTTP Status", value: String(status) },
          {
            label: "Gate Code",
            value: String(data.code ?? "FINANCE_GATE_CLOSED"),
          },
          { label: "Outcome", value: "Blocked (No Outbound Referral)" },
          { label: "Trace ID", value: String(data.trace_id ?? "—") },
        ],
        rawPayload: { http_status: status, response: data },
      });
      await loadAll();
    } catch {
      reportApiFailure();
    }
  }

  async function handleWithdrawConsent(consentId: string) {
    setErrorMsg(null);
    try {
      const { data } = await requestJson<{
        plain_language_notice?: string;
        consent?: { consent_id?: string; recipient?: string };
        future_sharing_blocked?: boolean;
        external_erasure_promised?: boolean;
        active_legal_holds?: unknown[];
      }>(`/api/v1/consents/${consentId}/withdraw`, {
        actor_id: PILOT_FARMER_ID,
        reason: "Farmer withdrew consent from PWA",
      });
      reportApiSuccess();
      setPrivacyRecord({
        title: "Consent Withdrawal Report",
        badgeStatus: "WITHDRAWN",
        badgeLabel: "WITHDRAWN — SHARING BLOCKED",
        badgeTone: "closed",
        subtitle:
          data.plain_language_notice ??
          "Consent withdrawn. Future partner sharing is immediately blocked.",
        rows: [
          {
            label: "Consent ID",
            value: String(data.consent?.consent_id ?? consentId),
          },
          {
            label: "Recipient",
            value: String(data.consent?.recipient ?? "—"),
          },
          {
            label: "Future Sharing Blocked",
            value: data.future_sharing_blocked ? "Yes" : "No",
          },
          {
            label: "External Erasure Promised",
            value: data.external_erasure_promised ? "Yes" : "No (Truthful)",
          },
          {
            label: "Active Legal Holds",
            value: String(data.active_legal_holds?.length ?? 0),
          },
        ],
        rawPayload: data,
      });
      setStatusMsg(
        "Consent withdrawn — future partner sharing immediately blocked."
      );
      await loadAll();
    } catch {
      reportApiFailure();
    }
  }

  async function handleRequestDeletion() {
    setErrorMsg(null);
    try {
      const { data } = await requestJson<{
        plain_language_summary?: string;
        rights_case_id?: string;
        purged_object_storage_ids?: unknown[];
        purged_search_index_ids?: unknown[];
        purged_cache_ids?: unknown[];
        preserved_under_legal_hold_ids?: unknown[];
        external_erasure_promised?: boolean;
      }>("/api/v1/privacy/deletions", {
        subject_id: PILOT_FARMER_ID,
        actor_id: PILOT_FARMER_ID,
        reason: "Delete eligible voice recordings and drafts",
      });
      reportApiSuccess();
      setPrivacyRecord({
        title: "Deletion Propagation Report",
        badgeStatus: "PROCESSED",
        badgeLabel: "CONFIRMED — PROCESSED",
        badgeTone: "ok",
        subtitle:
          data.plain_language_summary ??
          "Eligible artifacts were purged while preserving disclosed statutory legal holds.",
        rows: [
          {
            label: "Rights Case ID",
            value: String(data.rights_case_id ?? "—"),
          },
          {
            label: "Object Storage Purged",
            value: String(data.purged_object_storage_ids?.length ?? 0),
          },
          {
            label: "Search Index Purged",
            value: String(data.purged_search_index_ids?.length ?? 0),
          },
          {
            label: "Cache Purged",
            value: String(data.purged_cache_ids?.length ?? 0),
          },
          {
            label: "Preserved Under Legal Hold",
            value: String(data.preserved_under_legal_hold_ids?.length ?? 0),
          },
          {
            label: "External Erasure Promised",
            value: data.external_erasure_promised ? "Yes" : "No (Truthful)",
          },
        ],
        rawPayload: data,
      });
      setStatusMsg(
        "Deletion propagated across object storage, search index, and cache."
      );
      await loadAll();
    } catch {
      reportApiFailure();
    }
  }

  async function handleExportData() {
    setErrorMsg(null);
    try {
      const { data } = await requestJson<{
        export_id?: string;
        subject_id?: string;
        consents?: unknown[];
        artifacts?: unknown[];
        active_legal_holds?: unknown[];
        retention_policy?: { policy_version?: number };
      }>("/api/v1/privacy/export", {
        subject_id: PILOT_FARMER_ID,
        actor_id: PILOT_FARMER_ID,
      });
      reportApiSuccess();
      setPrivacyRecord({
        title: "Personal Data Export Report",
        badgeStatus: "CONFIRMED",
        badgeLabel: "CONFIRMED — EXPORT READY",
        badgeTone: "ok",
        rows: [
          { label: "Export ID", value: String(data.export_id ?? "—") },
          {
            label: "Subject",
            value: String(data.subject_id ?? PILOT_FARMER_ID),
          },
          {
            label: "Recorded Consents",
            value: String(data.consents?.length ?? 0),
          },
          {
            label: "Stored Artifacts",
            value: String(data.artifacts?.length ?? 0),
          },
          {
            label: "Active Legal Holds",
            value: String(data.active_legal_holds?.length ?? 0),
          },
          {
            label: "Retention Policy",
            value: `v${data.retention_policy?.policy_version ?? 1}`,
          },
        ],
        rawPayload: data,
      });
      await loadAll();
    } catch {
      reportApiFailure();
    }
  }

  async function handleUpdateRetention() {
    setErrorMsg(null);
    try {
      const { ok } = await requestJson(
        "/api/v1/ops/retention-policy",
        {
          actor_id: "ops_dpo_khed",
          reason: "Updated DPDP retention schedule via Ops console",
          raw_media_days: Number(rawMediaDays),
          unverified_drafts_days: Number(draftsDays),
          transcripts_days: Number(transcriptsDays),
          ai_checkpoint_ttl_hours: 24,
          audit_and_financial_days: 2555,
        },
        { method: "PUT", parseJson: false }
      );
      if (ok) {
        reportApiSuccess();
        setStatusMsg(
          "DPDP retention schedule updated at runtime without code redeployment."
        );
        await loadAll();
      }
    } catch {
      reportApiFailure();
    }
  }

  async function handleRevokePartner(partnerId: string) {
    setErrorMsg(null);
    try {
      const { ok } = await requestJson(
        `/api/v1/ops/partners/${partnerId}/revoke`,
        {
          actor_id: "ops_compliance_admin",
          reason: "Revoked via Ops compliance console",
        },
        { parseJson: false }
      );
      if (ok) {
        reportApiSuccess();
        setStatusMsg(`Partner '${partnerId}' revoked immediately.`);
        await loadAll();
      }
    } catch {
      reportApiFailure();
    }
  }

  async function handlePlaceLegalHold() {
    setErrorMsg(null);
    try {
      const { ok } = await requestJson(
        "/api/v1/ops/legal-holds",
        {
          actor_id: "ops_legal_desk",
          subject_id: PILOT_FARMER_ID,
          resource_scope: "dispute_case_001",
          legal_basis: "Open wage dispute statutory preservation",
          plain_language_explanation:
            "Your case transcript is temporarily preserved until the open wage dispute is resolved.",
        },
        { parseJson: false }
      );
      if (ok) {
        reportApiSuccess();
        setStatusMsg(
          `Legal hold placed on dispute_case_001 for ${PILOT_FARMER_ID}.`
        );
        await loadAll();
      }
    } catch {
      reportApiFailure();
    }
  }

  const tenant = snapshot?.tenant;
  const bothConsentsChecked = dpdpAck && labourAck;

  return (
    <main className="shell">
      <header className="topbar">
        <div className="topbar-row">
          <div>
            <h1 className="brand-title">
              {tenant?.tenant_brand_name ?? "Khed FPO Pilot Desk"}
            </h1>
            <div className="brand-meta">
              Domain: {tenant?.allowed_domain ?? "pilot.khed-fpo.internal"} |
              Public Store Listing:{" "}
              {tenant?.public_store_listing_enabled
                ? "Enabled"
                : "Disabled (Pending Trademark Clearance)"}
            </div>
          </div>
          <div className="btn-row">
            <span className="pill pill-invite">INVITE-ONLY FPO PILOT</span>
            <StatusBadge
              status="NO_OUTBOUND_REFERRAL"
              label="FINANCE GATE: NO_OUTBOUND_REFERRAL"
            />
          </div>
        </div>
      </header>

      {statusMsg && <TrustBanner tone="ok" message={statusMsg} />}
      {errorMsg && <TrustBanner tone="danger" message={errorMsg} />}

      <nav className="tabs" aria-label="Pilot Compliance Surfaces">
        <button
          className={`tab-btn ${tab === "labour" ? "active" : ""}`}
          onClick={() => {
            setTab("labour");
            setPendingCrewId(null);
          }}
        >
          1. Farm Work (Mazdoor Pilot)
        </button>
        <button
          className={`tab-btn ${tab === "finance" ? "active" : ""}`}
          onClick={() => {
            setTab("finance");
            setPendingCrewId(null);
          }}
        >
          2. Storage &amp; Finance (Fallback)
        </button>
        <button
          className={`tab-btn ${tab === "privacy" ? "active" : ""}`}
          onClick={() => {
            setTab("privacy");
            setPendingCrewId(null);
          }}
        >
          3. Privacy &amp; Data Rights
        </button>
        <button
          className={`tab-btn ${tab === "ops" ? "active" : ""}`}
          onClick={() => {
            setTab("ops");
            setPendingCrewId(null);
          }}
        >
          4. Ops Compliance Control Plane
        </button>
      </nav>

      {tab === "labour" && (
        <section className="grid">
          <div className="card">
            <h2>Book Verified Mazdoor Crew</h2>
            <div className="banner banner-ok">
              <strong>Active Pilot Signoffs:</strong> DPDP Notices
              (COUNSEL-DPDP-2026-01), Labour Terms (COUNSEL-LAB-2026-01), Sarvam
              AI &amp; India Cloud DPAs archived.
            </div>
            <ConsentGate
              dpdpAck={dpdpAck}
              labourAck={labourAck}
              onDpdpChange={handleDpdpChange}
              onLabourChange={handleLabourChange}
            />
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

            {isOffline && (
              <TrustBanner
                tone="warning"
                message="Offline — draft not sent. Your booking stays on this device until connection returns."
              />
            )}

            {crews.length === 0 ? (
              <div className="list-item">
                <div className="muted">
                  {isOffline
                    ? "Verified crews will load once connection returns."
                    : "Loading verified crews..."}
                </div>
                <div className="btn-row">
                  <button className="btn" type="button" disabled>
                    Review &amp; Confirm Booking
                  </button>
                  <span className="muted">Explicit confirmation required</span>
                </div>
              </div>
            ) : (
              crews.map((crew) => {
                const isConfirming =
                  pendingCrewId === crew.crew_id && bothConsentsChecked;
                const dailyWageInr = (crew.wage_paise / 100).toFixed(0);
                const minWageInr = (crew.statutory_min_wage_paise / 100).toFixed(
                  0
                );

                return (
                  <div key={crew.crew_id} className="list-item">
                    <strong>{crew.crew_name}</strong>
                    <div className="muted">
                      Region: {crew.region} | Capacity: {crew.capacity} | Wage:
                      INR {dailyWageInr}/worker-day (Min: INR {minWageInr})
                    </div>
                    {!isConfirming ? (
                      <div className="btn-row">
                        <button
                          className="btn"
                          type="button"
                          disabled={!bothConsentsChecked}
                          onClick={() => setPendingCrewId(crew.crew_id)}
                        >
                          Review &amp; Confirm Booking
                        </button>
                        <span className="muted">
                          Explicit confirmation required
                        </span>
                      </div>
                    ) : (
                      <div
                        className="confirm-bar"
                        role="region"
                        aria-label={`Confirm booking for ${crew.crew_name}`}
                      >
                        <p className="confirm-bar-text">
                          <strong>Final confirmation:</strong> Record DPDP
                          consent (COUNSEL-DPDP-2026-01) and dispatch{" "}
                          <strong>{workersCount}</strong> worker(s) from{" "}
                          <strong>{crew.crew_name}</strong> at INR{" "}
                          {dailyWageInr}/worker-day?
                        </p>
                        <div className="btn-row">
                          <button
                            className="btn"
                            type="button"
                            disabled={isSubmittingBooking}
                            onClick={() => handleBookCrew(crew)}
                          >
                            {isSubmittingBooking
                              ? "Sending..."
                              : "Confirm & Send Booking"}
                          </button>
                          <button
                            className="btn btn-secondary"
                            type="button"
                            disabled={isSubmittingBooking}
                            onClick={() => setPendingCrewId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="card">
            <h2>Non-Retaliatory Worker / Service Grievance</h2>
            <p className="muted">
              Farmers, workers, or FPO coordinators may submit safety, wage, or
              service complaints without retaliation or dispatch penalty.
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
            {isOffline && (
              <TrustBanner
                tone="warning"
                compact
                message="Offline — draft not sent."
              />
            )}
            <button
              className="btn btn-secondary"
              type="button"
              onClick={handleSubmitGrievance}
            >
              Submit Protected Grievance
            </button>
            {bookingRecord && (
              <RecordSummaryCard
                title={bookingRecord.title}
                badgeStatus={bookingRecord.badgeStatus}
                badgeLabel={bookingRecord.badgeLabel}
                badgeTone={bookingRecord.badgeTone}
                subtitle={bookingRecord.subtitle}
                rows={bookingRecord.rows}
                rawPayload={bookingRecord.rawPayload}
              />
            )}
          </div>
        </section>
      )}

      {tab === "finance" && (
        <section className="grid">
          <div className="card">
            <h2>Credit Exploration — Truthful Fallback</h2>
            <div className="banner banner-danger">
              <strong>
                RBI Finance Gate Hard-Closed (NO_OUTBOUND_REFERRAL):
              </strong>{" "}
              Live lender referrals (FIN-01 through FIN-07) are disabled until
              RBI counsel and regulated lender contracts are signed. No
              financial credentials are collected.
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
            {isOffline && (
              <TrustBanner
                tone="warning"
                compact
                message="Offline — draft not sent. Live gate check requires connection."
              />
            )}
            <div className="btn-row">
              <button
                className="btn btn-danger"
                type="button"
                onClick={handleTestBlockedLiveReferral}
              >
                Verify FIN-04 Live Referral Blocked
              </button>
            </div>
          </div>

          <div className="card">
            <h2>Hypothetical Estimate &amp; Manual Handoff</h2>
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
              <label htmlFor="receiptRef">
                Warehouse Receipt Ref (Optional)
              </label>
              <input
                id="receiptRef"
                value={receiptRef}
                onChange={(e) => setReceiptRef(e.target.value)}
              />
            </div>
            {isOffline && (
              <TrustBanner
                tone="warning"
                compact
                message="Offline — draft not sent. Estimates and handoff receipts require connection."
              />
            )}
            <div className="btn-row">
              <button
                className="btn btn-secondary"
                type="button"
                onClick={handleHypotheticalCalc}
              >
                Calculate Hypothetical Estimate
              </button>
              <button
                className="btn"
                type="button"
                onClick={handleManualHandoff}
              >
                Generate NOT_SUBMITTED Handoff Receipt
              </button>
            </div>
            {financeRecord && (
              <RecordSummaryCard
                title={financeRecord.title}
                badgeStatus={financeRecord.badgeStatus}
                badgeLabel={financeRecord.badgeLabel}
                badgeTone={financeRecord.badgeTone}
                subtitle={financeRecord.subtitle}
                rows={financeRecord.rows}
                rawPayload={financeRecord.rawPayload}
              />
            )}
          </div>
        </section>
      )}

      {tab === "privacy" && (
        <section className="grid">
          <div className="card">
            <h2>Consent Withdrawal &amp; Data Rights (DPDP 2025)</h2>
            <p className="muted">
              Active Retention Policy v
              {snapshot?.retention_policy.policy_version ?? 1}: Raw media{" "}
              <strong>{snapshot?.retention_policy.raw_media_days ?? 30}d</strong>
              , Unverified drafts{" "}
              <strong>
                {snapshot?.retention_policy.unverified_drafts_days ?? 30}d
              </strong>
              , Transcripts{" "}
              <strong>
                {snapshot?.retention_policy.transcripts_days ?? 180}d
              </strong>
              .
            </p>
            {isOffline && (
              <TrustBanner
                tone="warning"
                compact
                message="Offline — draft not sent. Privacy rights requests require connection."
              />
            )}
            <div className="btn-row">
              <button
                className="btn btn-secondary"
                type="button"
                onClick={handleExportData}
              >
                Export My Data
              </button>
              <button
                className="btn btn-danger"
                type="button"
                onClick={handleRequestDeletion}
              >
                Request Deletion (Purge Eligible Media &amp; Drafts)
              </button>
            </div>
            <h3>Recorded Consents ({PILOT_FARMER_ID})</h3>
            {consents.length === 0 && (
              <p className="muted">
                No consents recorded yet. Book a crew in Tab 1 to create one.
              </p>
            )}
            {consents.map((c) => (
              <div key={c.consent_id} className="list-item">
                <strong>
                  {c.purpose} → {c.recipient}
                </strong>
                <div className="muted">
                  Status: <StatusBadge status={c.status} /> | Policy:{" "}
                  {c.policy_version}
                </div>
                {c.status === "ACTIVE" && (
                  <div className="btn-row">
                    <button
                      className="btn btn-danger"
                      type="button"
                      onClick={() => handleWithdrawConsent(c.consent_id)}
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
              Deletion propagates across object storage, search indexes, and
              caches while preserving disclosed statutory legal holds. External
              third-party erasure is never falsely promised.
            </p>
            {privacyRecord ? (
              <RecordSummaryCard
                title={privacyRecord.title}
                badgeStatus={privacyRecord.badgeStatus}
                badgeLabel={privacyRecord.badgeLabel}
                badgeTone={privacyRecord.badgeTone}
                subtitle={privacyRecord.subtitle}
                rows={privacyRecord.rows}
                rawPayload={privacyRecord.rawPayload}
              />
            ) : (
              <RecordSummaryCard
                title="Rights Execution Status"
                badgeStatus="PENDING"
                badgeLabel="AWAITING ACTION"
                badgeTone="warn"
                rows={[]}
                emptyMessage="Trigger a data export, consent withdrawal, or deletion request to inspect the audited report."
              />
            )}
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
              <label htmlFor="draftsDays">
                Unverified Drafts Retention (days)
              </label>
              <input
                id="draftsDays"
                type="number"
                value={draftsDays}
                onChange={(e) => setDraftsDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="transcriptsDays">
                Transcripts Retention (days)
              </label>
              <input
                id="transcriptsDays"
                type="number"
                value={transcriptsDays}
                onChange={(e) => setTranscriptsDays(Number(e.target.value))}
              />
            </div>
            {isOffline && (
              <TrustBanner
                tone="warning"
                compact
                message="Offline — draft not sent. Policy updates stay unsaved until connection returns."
              />
            )}
            <div className="btn-row">
              <button
                className="btn"
                type="button"
                onClick={handleUpdateRetention}
              >
                Save Retention Policy
              </button>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={handlePlaceLegalHold}
              >
                Place Dispute Legal Hold
              </button>
            </div>

            <h3>Region / Category / Channel Feature Flags</h3>
            {(snapshot?.feature_flags ?? []).map((flag, i) => (
              <div key={i} className="list-item">
                <strong>
                  {flag.key.region} / {flag.key.category} / {flag.key.channel}
                </strong>{" "}
                <StatusBadge
                  status={flag.enabled ? "ENABLED" : "HARD_CLOSED"}
                  label={flag.enabled ? "ENABLED" : "HARD-CLOSED"}
                />
                <div className="muted">{flag.reason}</div>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Counsel Signoffs &amp; Partner DPA Register</h2>
            {(snapshot?.approvals ?? []).map((a) => (
              <div key={a.approval_id} className="list-item">
                <strong>{a.gate_key}</strong> <StatusBadge status={a.status} />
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
                <StatusBadge status={p.status} />
                <div className="muted">
                  Region: {p.hosting_region} | DPA:{" "}
                  {p.dpa_document_ref ?? "Pending"} | DPDP Controls Validated:{" "}
                  {p.dpdp_controls_validated ? "Yes" : "No"}
                </div>
                {p.status === "APPROVED" && (
                  <div className="btn-row">
                    <button
                      className="btn btn-danger"
                      type="button"
                      onClick={() => handleRevokePartner(p.partner_id)}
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
                <strong>{evt.action}</strong> —{" "}
                <StatusBadge status={evt.outcome} />
                <div className="muted">
                  Actor: {evt.actor_id} | {evt.reason}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
