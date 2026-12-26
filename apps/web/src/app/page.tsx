"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ComplianceTabPanel,
  ComplianceTabs,
  type ComplianceTabItem,
} from "@/components/ComplianceTabs";
import { PilotShell } from "@/components/PilotShell";
import { EntityActionCard } from "@/components/EntityActionCard";
import {
  ConfirmActionDialog,
  type ConfirmActionDetail,
} from "@/components/ConfirmActionDialog";
import { ConsentGate } from "@/components/ConsentGate";
import { RecordSummaryCard, type RecordSummaryCardProps } from "@/components/RecordSummaryCard";
import { StatusBadge } from "@/components/StatusBadge";
import { TrustBanner } from "@/components/TrustBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { LiveFeedbackRegion, useFeedbackAnnouncer } from "@/components/LiveFeedback";
import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8080";
const PILOT_FARMER_ID = "farmer_pilot_001";

interface JsonResponse<T> {
  ok: boolean;
  status: number;
  data: T | null;
}

async function readJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function requestJson<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  options: { method?: "POST" | "PUT"; parseJson?: boolean } = {}
): Promise<JsonResponse<T>> {
  const { method = "POST", parseJson = true } = options;
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = parseJson || !res.ok ? ((await readJsonSafe(res)) as T | null) : null;
  return { ok: res.ok, status: res.status, data };
}

function getErrorDetail(data: { detail?: unknown } | null, fallback: string): string {
  return typeof data?.detail === "string" && data.detail.trim().length > 0
    ? data.detail
    : fallback;
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

function formatInr(rupees: number): string {
  return inrFormatter.format(Number.isFinite(rupees) ? rupees : 0);
}

function formatInrFromPaise(paise?: number): string {
  return typeof paise === "number" && Number.isFinite(paise) ? formatInr(paise / 100) : "—";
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

type TabKey = "labour" | "finance" | "privacy" | "ops";

const PILOT_TABS: readonly ComplianceTabItem<TabKey>[] = [
  { id: "labour", label: "1. Farm Work (Mazdoor Pilot)", shortLabel: "Farm Work" },
  { id: "finance", label: "2. Storage & Finance (Fallback)", shortLabel: "Finance" },
  { id: "privacy", label: "3. Privacy & Data Rights", shortLabel: "Privacy" },
  { id: "ops", label: "4. Ops Compliance Control Plane", shortLabel: "Ops" },
];

interface PendingConfirmation {
  title: string;
  description: string;
  details: ConfirmActionDetail[];
  confirmLabel: string;
  variant: "danger" | "primary";
  triggerEl: HTMLElement | null;
  execute: () => Promise<void>;
}

export default function PilotHomePage() {
  const [tab, setTab] = useState<TabKey>("labour");
  const [pilotDetailsOpen, setPilotDetailsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<ComplianceSnapshot | null>(null);
  const [crews, setCrews] = useState<CrewProfile[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [checklist, setChecklist] = useState<ChecklistResponse | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const { status, error, announceStatus, announceError, clearFeedback } =
    useFeedbackAnnouncer();
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  // Farmer booking & grievance state
  const [dpdpAck, setDpdpAck] = useState(false);
  const [labourAck, setLabourAck] = useState(false);
  const [consentErrors, setConsentErrors] = useState<{
    dpdp?: string;
    labour?: string;
  }>({});
  const [workersCount, setWorkersCount] = useState(4);
  const [grievanceText, setGrievanceText] = useState("");
  const [bookingRecord, setBookingRecord] = useState<RecordSummaryCardProps | null>(null);

  // Finance fallback state
  const [commodity, setCommodity] = useState("WHEAT");
  const [declaredValueInr, setDeclaredValueInr] = useState(50000);
  const [ltvPercent, setLtvPercent] = useState(65);
  const [receiptRef, setReceiptRef] = useState("WDRA-MH-2026-001");
  const [financeRecord, setFinanceRecord] = useState<RecordSummaryCardProps | null>(null);

  // Privacy rights output
  const [privacyRecord, setPrivacyRecord] = useState<RecordSummaryCardProps | null>(null);

  // Ops retention inputs
  const [rawMediaDays, setRawMediaDays] = useState(30);
  const [draftsDays, setDraftsDays] = useState(30);
  const [transcriptsDays, setTranscriptsDays] = useState(180);

  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();
  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [snapRes, crewRes, consentRes, checkRes, auditRes] = await Promise.all([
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
    } finally {
      setIsLoading(false);
    }
  }, [reportApiSuccess, reportApiFailure]);

  const handleTabChange = useCallback(
    (nextTab: TabKey) => {
      clearFeedback();
      setTab(nextTab);
    },
    [clearFeedback]
  );

  useEffect(() => {
    void loadAll();
    const retry = () => void loadAll();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [loadAll]);

  function requestBookCrew(crew: CrewProfile, triggerEl: HTMLElement | null) {
    if (!dpdpAck || !labourAck) {
      const nextErrors: { dpdp?: string; labour?: string } = {};
      if (!dpdpAck) {
        nextErrors.dpdp =
          "Please acknowledge the DPDP privacy notice before booking a crew.";
      }
      if (!labourAck) {
        nextErrors.labour =
          "Please acknowledge the Mazdoor labour platform terms before booking a crew.";
      }
      setConsentErrors(nextErrors);
      announceError(
        "Please review and acknowledge both the DPDP privacy notice and Mazdoor labour terms before booking."
      );
      return;
    }
    setConsentErrors({});
    const perWorkerWage = formatInrFromPaise(crew.wage_paise);
    const totalDailyWage = formatInrFromPaise(crew.wage_paise * workersCount);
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
          value: `${perWorkerWage}/worker-day (Est. ${totalDailyWage}/day)`,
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

  async function handleBookCrew(crew: CrewProfile) {
    if (isOffline) {
      setBookingRecord({
        title: "Recent Response",
        badgeStatus: "DRAFT_NOT_SENT",
        badgeLabel: "PENDING — DRAFT NOT SENT",
        badgeTone: "warn",
        subtitle:
          "Reconnect and review the booking again before submitting.",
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
      announceError("Offline — draft not sent. Reconnect before submitting.");
      return;
    }
    try {
      const consentRes = await requestJson<{ consent_id?: string; detail?: string }>(
        "/api/v1/consents",
        {
          subject_id: PILOT_FARMER_ID,
          actor_id: PILOT_FARMER_ID,
          purpose: "LABOUR_BOOKING",
          recipient: crew.crew_name,
          field_scope: ["coarse_village", "work_window"],
          policy_version: "COUNSEL-DPDP-2026-01",
          locale: "mr-IN",
          ttl_days: 30,
        }
      );
      if (!consentRes.ok || !consentRes.data?.consent_id) {
        announceError(getErrorDetail(consentRes.data, "Consent capture failed."));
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
      if (!dispatchRes.ok || !dispatchRes.data) {
        announceError(getErrorDetail(dispatchRes.data, "Dispatch blocked by compliance gate."));
        return;
      }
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
      announceStatus("Crew booking dispatched under verified labour & DPDP controls.");
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while booking crew.");
    }
  }

  async function handleSubmitGrievance() {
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
      announceError("Offline — draft not sent. Reconnect before submitting.");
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
        summary: grievanceText || "Requesting safety shade and wage receipt verification",
      });
      if (!ok || !data) {
        announceError(getErrorDetail(data, "Failed to submit grievance."));
        return;
      }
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
      announceStatus("Non-retaliatory grievance logged with anti-retaliation shield.");
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while submitting grievance.");
    }
  }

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
        announceError(getErrorDetail(data, "Failed to calculate hypothetical estimate."));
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
      announceError("Unable to reach Rust compliance API while calculating estimate.");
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
        subject_id: PILOT_FARMER_ID,
        warehouse_receipt_ref: receiptRef,
        commodity,
        notes: "Self-directed branch visit; no credentials shared.",
      });
      if (!ok || !data) {
        announceError(getErrorDetail(data, "Failed to generate manual handoff receipt."));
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
      announceStatus("Manual handoff receipt generated (NOT_SUBMITTED — zero outbound referral).");
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while generating manual handoff receipt.");
    }
  }

  async function handleTestBlockedLiveReferral() {
    try {
      const { ok, status, data } = await requestJson<{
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
      setFinanceRecord({
        title: "Live Referral Gate Check",
        badgeStatus: status === 403 ? "BLOCKED_NO_OUTBOUND_REFERRAL" : "UNEXPECTED_RESPONSE",
        badgeLabel: status === 403 ? "BLOCKED — NO OUTBOUND REFERRAL" : "CHECK RESPONSE",
        badgeTone: "closed",
        subtitle:
          data?.detail ??
          `Referral check returned HTTP ${status}.`,
        rows: [
          { label: "HTTP Status", value: String(status) },
          {
            label: "Gate Code",
            value: String(data?.code ?? "—"),
          },
          { label: "Outcome", value: status === 403 ? "Blocked (No Outbound Referral)" : "Review required" },
          { label: "Trace ID", value: String(data?.trace_id ?? "—") },
        ],
        rawPayload: { http_status: status, response: data },
      });
      if (!ok) {
        announceError(
          getErrorDetail(
            data,
            `Live lender referral blocked by RBI finance gate (HTTP ${status}).`
          )
        );
      } else {
        announceStatus(`Live referral check completed (HTTP ${status}).`);
      }
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while verifying blocked live referral.");
    }
  }

  async function handleWithdrawConsent(consentId: string) {
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        plain_language_notice?: string;
        consent?: { consent_id?: string; recipient?: string };
        future_sharing_blocked?: boolean;
        external_erasure_promised?: boolean;
        active_legal_holds?: unknown[];
      }>(`/api/v1/consents/${consentId}/withdraw`, {
        actor_id: PILOT_FARMER_ID,
        reason: "Farmer withdrew consent from PWA",
      });
      if (!ok || !data) {
        announceError(getErrorDetail(data, "Failed to withdraw consent."));
        return;
      }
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
      announceStatus("Consent withdrawn — future partner sharing immediately blocked.");
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while withdrawing consent.");
    }
  }

  async function handleRequestDeletion() {
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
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
      if (!ok || !data) {
        announceError(getErrorDetail(data, "Failed to process data deletion request."));
        return;
      }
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
      announceStatus("Deletion propagated across object storage, search index, and cache.");
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while requesting data deletion.");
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

  function requestDeletion(triggerEl: HTMLElement | null) {
    const policy = snapshot?.retention_policy;
    setPendingConfirmation({
      title: "Confirm Data Deletion Request",
      description:
        "This permanently purges eligible raw voice recordings and unverified drafts across object storage, search indexes, and caches while preserving disclosed statutory legal holds.",
      details: [
        { label: "Subject", value: PILOT_FARMER_ID },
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
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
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
      if (!ok || !data) {
        announceError(getErrorDetail(data, "Failed to export personal data."));
        return;
      }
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
      announceStatus("Personal data export generated and displayed in the rights execution output.");
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while exporting personal data.");
    }
  }

  async function handleUpdateRetention() {
    try {
      const { ok, data } = await requestJson(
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
      if (!ok) {
        announceError(getErrorDetail(data, "Failed to update DPDP retention schedule."));
        return;
      }
      announceStatus("DPDP retention schedule updated at runtime without code redeployment.");
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while updating retention policy.");
    }
  }

  async function handleRevokePartner(partnerId: string) {
    try {
      const { ok, data } = await requestJson(
        `/api/v1/ops/partners/${partnerId}/revoke`,
        {
          actor_id: "ops_compliance_admin",
          reason: "Revoked via Ops compliance console",
        },
        { parseJson: false }
      );
      if (!ok) {
        announceError(getErrorDetail(data, `Failed to revoke partner '${partnerId}'.`));
        return;
      }
      announceStatus(`Partner '${partnerId}' revoked immediately.`);
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while revoking partner.");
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
    if (!pendingConfirmation || isConfirming || isOffline) {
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
    try {
      const { ok, data } = await requestJson(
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
      if (!ok) {
        announceError(getErrorDetail(data, "Failed to place dispute legal hold."));
        return;
      }
      announceStatus(`Legal hold placed on dispute_case_001 for ${PILOT_FARMER_ID}.`);
      await loadAll();
    } catch {
      reportApiFailure();
      announceError("Unable to reach Rust compliance API while placing legal hold.");
    }
  }

  const tenant = snapshot?.tenant;

  const crewTitleCounts = new Map<string, number>();
  for (const crew of crews) {
    crewTitleCounts.set(crew.crew_name, (crewTitleCounts.get(crew.crew_name) ?? 0) + 1);
  }

  const consentTitleCounts = new Map<string, number>();
  for (const consent of consents) {
    const title = `${consent.purpose} → ${consent.recipient}`;
    consentTitleCounts.set(title, (consentTitleCounts.get(title) ?? 0) + 1);
  }

  const partners = snapshot?.partners ?? [];
  const partnerTitleCounts = new Map<string, number>();
  for (const partner of partners) {
    const title = `${partner.partner_name} (${partner.kind})`;
    partnerTitleCounts.set(title, (partnerTitleCounts.get(title) ?? 0) + 1);
  }

  const educationalChecklist = checklist?.educational_checklist ?? [];
  const borrowerRightsNotices = checklist?.borrower_rights_notices ?? [];
  const featureFlags = snapshot?.feature_flags ?? [];
  const approvals = snapshot?.approvals ?? [];

  return (
    <PilotShell
      header={
        <div className="topbar-layout">
          <div className="topbar-header-row">
            <h1 className="brand-title">
              {tenant?.tenant_brand_name ?? "Khed FPO Pilot Desk"}
            </h1>
            <button
              type="button"
              id="pilot-details-toggle"
              className="topbar-details-toggle"
              aria-expanded={pilotDetailsOpen}
              aria-controls="pilot-details-panel"
              onClick={() => setPilotDetailsOpen((open) => !open)}
            >
              <span>Pilot details</span>
              <span className="topbar-details-chevron" aria-hidden="true">
                ▾
              </span>
            </button>
          </div>
          <div
            id="pilot-details-panel"
            className={`topbar-details-panel${
              pilotDetailsOpen ? "" : " topbar-details-panel--collapsed"
            }`}
          >
            <div className="brand-meta">
              Domain: {tenant?.allowed_domain ?? "pilot.khed-fpo.internal"} | Public Store Listing:{" "}
              {tenant?.public_store_listing_enabled ? "Enabled" : "Disabled (Pending Trademark Clearance)"}
            </div>
            <div className="topbar-pills">
              <span className="pill pill-invite">INVITE-ONLY FPO PILOT</span>
              <StatusBadge status="NO_OUTBOUND_REFERRAL" label="FINANCE GATE: NO_OUTBOUND_REFERRAL" />
            </div>
          </div>
        </div>
      }
      aboveMain={
        <ComplianceTabs
          tabs={PILOT_TABS}
          activeTab={tab}
          onChange={handleTabChange}
          ariaLabel="Pilot Compliance Surfaces"
        />
      }
    >
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div className="btn-row">
          <TrustBanner tone="warning" message="Offline — submissions paused. Reconnect and retry before submitting." />
          <button className="btn btn-secondary" onClick={() => void loadAll()}>Retry connection</button>
        </div>
      )}

      {tab === "labour" && (
        <ComplianceTabPanel id="labour" className="grid">
          <div className="card">
            <h2>Book Verified Mazdoor Crew</h2>
            <div className="banner banner-ok">
              <strong>Active Pilot Signoffs:</strong> DPDP Notices (COUNSEL-DPDP-2026-01), Labour
              Terms (COUNSEL-LAB-2026-01), Sarvam AI &amp; India Cloud DPAs archived.
            </div>
            <ConsentGate
              dpdpAck={dpdpAck}
              labourAck={labourAck}
              errors={consentErrors}
              onDpdpChange={(checked) => {
                setDpdpAck(checked);
                if (checked) setConsentErrors((prev) => ({ ...prev, dpdp: undefined }));
              }}
              onLabourChange={(checked) => {
                setLabourAck(checked);
                if (checked) setConsentErrors((prev) => ({ ...prev, labour: undefined }));
              }}
            />
            <div className="field">
              <label htmlFor="workersCount">Workers Requested</label>
              <input
                id="workersCount"
                className="num-tabular"
                type="number"
                min={1}
                max={6}
                value={workersCount}
                onChange={(e) => setWorkersCount(Number(e.target.value))}
              />
            </div>
            {isLoading && crews.length === 0 ? (
              <ListSkeleton label="Loading verified Mazdoor crews" rows={2} />
            ) : crews.length === 0 ? (
              <EmptyListState
                message={
                  isOffline
                    ? "Verified crews will load once connection returns."
                    : "No verified crews are currently available."
                }
                guidance="Check your connection or retry loading the FPO crew directory."
                onRetry={() => void loadAll()}
                retryLabel="Retry loading crews"
              />
            ) : null}
            {crews.map((crew) => (
              <EntityActionCard
                key={crew.crew_id}
                title={crew.crew_name}
                headingLevel="h3"
                disambiguator={
                  (crewTitleCounts.get(crew.crew_name) ?? 0) > 1
                    ? crew.crew_id
                    : undefined
                }
                metadata={
                  <span className="num-tabular">
                    Region: {crew.region} | Capacity: {crew.capacity} | Wage:{" "}
                    {formatInrFromPaise(crew.wage_paise)}/worker-day (Min:{" "}
                    {formatInrFromPaise(crew.statutory_min_wage_paise)})
                  </span>
                }
                actions={[
                  {
                    label: "Grant Consent & Book Crew",
                    disabled: isOffline,
                    onClick: (e) => requestBookCrew(crew, e.currentTarget),
                  },
                ]}
              />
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
            <button className="btn btn-secondary" disabled={isOffline} onClick={handleSubmitGrievance}>
              Submit Protected Grievance
            </button>
            {bookingRecord && (
              <div role="region" aria-labelledby="booking-result-heading">
                <h3 id="booking-result-heading">Verified Rust Policy Response</h3>
                <RecordSummaryCard {...bookingRecord} />
              </div>
            )}
          </div>
        </ComplianceTabPanel>
      )}

      {tab === "finance" && (
        <ComplianceTabPanel id="finance" className="grid">
          <div className="card">
            <h2>Credit Exploration — Truthful Fallback</h2>
            <div className="banner banner-danger">
              <strong>RBI Finance Gate Hard-Closed (NO_OUTBOUND_REFERRAL):</strong> Live lender
              referrals (FIN-01 through FIN-07) are disabled until RBI counsel and regulated lender
              contracts are signed. No financial credentials are collected.
            </div>
            <h3>Educational Eligibility Checklist</h3>
            {isLoading && !checklist ? (
              <ListSkeleton label="Loading educational eligibility checklist" rows={2} compact />
            ) : educationalChecklist.length === 0 ? (
              <EmptyListState
                message="No educational eligibility checklist items are loaded yet."
                guidance="Reconnect or retry loading the compliance checklist from the pilot desk."
                onRetry={() => void loadAll()}
                retryLabel="Retry loading checklist"
              />
            ) : (
              <ul>
                {educationalChecklist.map((item, idx) => (
                  <li key={idx} className="muted">
                    {item}
                  </li>
                ))}
              </ul>
            )}
            <h3>Borrower Rights Notice</h3>
            {isLoading && !checklist ? (
              <ListSkeleton label="Loading borrower rights notices" rows={2} compact />
            ) : borrowerRightsNotices.length === 0 ? (
              <EmptyListState
                message="No borrower rights notices are loaded yet."
                guidance="Retry loading to fetch the latest RBI borrower rights guidance."
                onRetry={() => void loadAll()}
                retryLabel="Retry loading notices"
              />
            ) : (
              <ul>
                {borrowerRightsNotices.map((item, idx) => (
                  <li key={idx} className="muted">
                    {item}
                  </li>
                ))}
              </ul>
            )}
            <div className="btn-row">
              <button className="btn btn-danger" disabled={isOffline} onClick={handleTestBlockedLiveReferral}>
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
              <button className="btn btn-secondary" disabled={isOffline} onClick={handleHypotheticalCalc}>
                Calculate Hypothetical Estimate
              </button>
              <button className="btn" disabled={isOffline} onClick={handleManualHandoff}>
                Generate NOT_SUBMITTED Handoff Receipt
              </button>
            </div>
            {financeRecord && (
              <div role="region" aria-labelledby="finance-output-heading">
                <h3 id="finance-output-heading">Finance Gate Output</h3>
                <RecordSummaryCard {...financeRecord} />
              </div>
            )}
          </div>
        </ComplianceTabPanel>
      )}

      {tab === "privacy" && (
        <ComplianceTabPanel id="privacy" className="grid">
          <div className="card">
            <h2>Consent Withdrawal &amp; Data Rights (DPDP 2025)</h2>
            <p className="muted">
              Active Retention Policy v{snapshot?.retention_policy.policy_version ?? 1}: Raw media{" "}
              <strong>{snapshot?.retention_policy.raw_media_days ?? 30}d</strong>, Unverified
              drafts <strong>{snapshot?.retention_policy.unverified_drafts_days ?? 30}d</strong>,
              Transcripts <strong>{snapshot?.retention_policy.transcripts_days ?? 180}d</strong>.
            </p>
            <div className="btn-row">
              <button className="btn btn-secondary" disabled={isOffline} onClick={handleExportData}>
                Export My Data
              </button>
              <button
                className="btn btn-danger" disabled={isOffline}
                onClick={(e) => requestDeletion(e.currentTarget)}
              >
                Request Deletion (Purge Eligible Media &amp; Drafts)
              </button>
            </div>
            <h3>Recorded Consents ({PILOT_FARMER_ID})</h3>
            {isLoading && consents.length === 0 ? (
              <ListSkeleton label="Loading recorded consents" rows={1} />
            ) : consents.length === 0 ? (
              <EmptyListState
                message="No consents recorded yet."
                guidance="Book a verified crew in Farm Work to record a DPDP consent, or retry loading."
                onRetry={() => void loadAll()}
                retryLabel="Retry loading consents"
              />
            ) : null}
            {consents.map((c) => {
              const consentTitle = `${c.purpose} → ${c.recipient}`;
              return (
                <EntityActionCard
                  key={c.consent_id}
                  title={consentTitle}
                  headingLevel="h4"
                  disambiguator={
                    (consentTitleCounts.get(consentTitle) ?? 0) > 1
                      ? c.consent_id
                      : undefined
                  }
                  metadata={
                    <>
                      Status:{" "}
                      <StatusBadge status={c.status} />{" "}
                      | Policy: {c.policy_version}
                    </>
                  }
                  actions={
                    c.status === "ACTIVE"
                      ? [
                          {
                            label: "Withdraw Consent Immediately",
                            variant: "danger",
                            disabled: isOffline,
                            onClick: (e) => requestWithdrawConsent(c, e.currentTarget),
                          },
                        ]
                      : []
                  }
                />
              );
            })}
          </div>

          <div className="card" role="region" aria-labelledby="privacy-output-heading">
            <h2 id="privacy-output-heading">Deterministic Rights Execution Output</h2>
            <p className="muted">
              Deletion propagates across object storage, search indexes, and caches while preserving
              disclosed statutory legal holds. External third-party erasure is never falsely
              promised.
            </p>
            {privacyRecord ? (
              <RecordSummaryCard {...privacyRecord} />
            ) : (
              <RecordSummaryCard
                title="Rights Execution Status"
                badgeStatus="PENDING"
                badgeLabel="AWAITING ACTION"
                rows={[]}
                emptyMessage="Trigger a data export, consent withdrawal, or deletion request to inspect the audited report."
              />
            )}
          </div>
        </ComplianceTabPanel>
      )}

      {tab === "ops" && (
        <ComplianceTabPanel id="ops" className="grid">
          <div className="card">
            <h2>DPDP Retention Policy &amp; Legal Holds (No Redeploy)</h2>
            <div className="field">
              <label htmlFor="rawMediaDays">Raw Media Retention (days)</label>
              <input
                id="rawMediaDays"
                className="num-tabular"
                type="number"
                value={rawMediaDays}
                onChange={(e) => setRawMediaDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="draftsDays">Unverified Drafts Retention (days)</label>
              <input
                id="draftsDays"
                className="num-tabular"
                type="number"
                value={draftsDays}
                onChange={(e) => setDraftsDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="transcriptsDays">Transcripts Retention (days)</label>
              <input
                id="transcriptsDays"
                className="num-tabular"
                type="number"
                value={transcriptsDays}
                onChange={(e) => setTranscriptsDays(Number(e.target.value))}
              />
            </div>
            <div className="btn-row">
              <button className="btn" disabled={isOffline} onClick={handleUpdateRetention}>
                Save Retention Policy
              </button>
              <button className="btn btn-secondary" disabled={isOffline} onClick={handlePlaceLegalHold}>
                Place Dispute Legal Hold
              </button>
            </div>

            <h3>Region / Category / Channel Feature Flags</h3>
            {isLoading && !snapshot ? (
              <ListSkeleton label="Loading feature flags" rows={2} />
            ) : featureFlags.length === 0 ? (
              <EmptyListState
                message="No region or channel feature flags are loaded."
                guidance="Retry loading the compliance snapshot to inspect active rollout gates."
                onRetry={() => void loadAll()}
                retryLabel="Retry loading flags"
              />
            ) : (
              featureFlags.map((flag, i) => (
                <div key={i} className="list-item">
                  <strong>
                    {flag.key.region} / {flag.key.category} / {flag.key.channel}
                  </strong>{" "}
                  <StatusBadge status={flag.enabled ? "ENABLED" : "HARD-CLOSED"} />
                  <div className="muted">{flag.reason}</div>
                </div>
              ))
            )}
          </div>

          <div className="card">
            <h2>Counsel Signoffs &amp; Partner DPA Register</h2>
            {isLoading && !snapshot ? (
              <ListSkeleton label="Loading counsel signoffs" rows={2} />
            ) : approvals.length === 0 ? (
              <EmptyListState
                message="No counsel signoff records are available."
                guidance="Retry loading to fetch the latest privacy and labour counsel signoffs."
                onRetry={() => void loadAll()}
                retryLabel="Retry loading signoffs"
              />
            ) : (
              approvals.map((a) => (
                <div key={a.approval_id} className="list-item">
                  <strong>{a.gate_key}</strong>{" "}
                  <StatusBadge status={a.status} />
                  <div className="muted">
                    Ref: {a.document_ref} | Approver: {a.approver_name}
                  </div>
                </div>
              ))
            )}

            <h3>Vendor &amp; Partner DPAs</h3>
            {isLoading && !snapshot ? (
              <ListSkeleton label="Loading vendor and partner DPAs" rows={2} />
            ) : partners.length === 0 ? (
              <EmptyListState
                message="No vendor or partner DPAs are registered."
                guidance="Retry loading to sync the latest partner compliance register."
                onRetry={() => void loadAll()}
                retryLabel="Retry loading partners"
              />
            ) : (
              partners.map((p) => {
                const partnerTitle = `${p.partner_name} (${p.kind})`;
                return (
                  <EntityActionCard
                    key={p.partner_id}
                    title={partnerTitle}
                    headingLevel="h4"
                    disambiguator={
                      (partnerTitleCounts.get(partnerTitle) ?? 0) > 1
                        ? p.partner_id
                        : undefined
                    }
                    statusPill={{ label: p.status }}
                    metadata={
                      <>
                        Region: {p.hosting_region} | DPA:{" "}
                        {p.dpa_document_ref ?? "Pending"} | DPDP Controls
                        Validated: {p.dpdp_controls_validated ? "Yes" : "No"}
                      </>
                    }
                    actions={
                      p.status === "APPROVED"
                        ? [
                            {
                              label: "Revoke Partner Immediately",
                              variant: "danger",
                              disabled: isOffline,
                              onClick: (e) => requestRevokePartner(p, e.currentTarget),
                            },
                          ]
                        : []
                    }
                  />
                );
              })
            )}

            <h3>Recent Compliance Audit Events ({audit.length})</h3>
            {isLoading && audit.length === 0 ? (
              <ListSkeleton label="Loading compliance audit events" rows={2} />
            ) : audit.length === 0 ? (
              <EmptyListState
                message="No compliance audit events recorded yet."
                guidance="Events appear here after pilot actions are logged, or retry loading."
                onRetry={() => void loadAll()}
                retryLabel="Retry loading audit log"
              />
            ) : (
              audit.slice(0, 5).map((evt) => (
                <div key={evt.event_id} className="list-item">
                  <strong>{evt.action}</strong> — <StatusBadge status={evt.outcome} />
                  <div className="muted">
                    Actor: {evt.actor_id} | {evt.reason}
                  </div>
                </div>
              ))
            )}
          </div>
        </ComplianceTabPanel>
      )}
      <ConfirmActionDialog
        open={pendingConfirmation !== null}
        title={pendingConfirmation?.title ?? ""}
        description={pendingConfirmation?.description ?? ""}
        details={pendingConfirmation?.details}
        confirmLabel={pendingConfirmation?.confirmLabel ?? "Confirm"}
        variant={pendingConfirmation?.variant ?? "danger"}
        pending={isConfirming}
        disabled={isOffline}
        returnFocusTo={pendingConfirmation?.triggerEl ?? null}
        onConfirm={handleConfirmPendingAction}
        onCancel={handleCancelPendingAction}
      />
    </PilotShell>
  );
}
