"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
import { LanguageSelector } from "@/components/LanguageSelector";
import { VoiceReadbackBar } from "@/components/VoiceReadbackBar";
import {
  HeaderLockButton,
  PrivacyMaskedPanel,
  SharedPhonePrivacyCard,
  StepUpUnlockDialog,
} from "@/components/SharedPhoneLock";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { MESSAGES, type SupportedLocale } from "@/lib/i18n/messages";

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
  const { locale, setLocale, t } = useLocale();
  const [tab, setTab] = useState<TabKey>("labour");
  const [isPrivacyLocked, setIsPrivacyLocked] = useState(false);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [unlockTriggerEl, setUnlockTriggerEl] = useState<HTMLElement | null>(null);
  const [snapshot, setSnapshot] = useState<ComplianceSnapshot | null>(null);
  const [crews, setCrews] = useState<CrewProfile[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [checklist, setChecklist] = useState<ChecklistResponse | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const { status, error, announceStatus, announceError } = useFeedbackAnnouncer();
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  const pilotTabs = useMemo<readonly ComplianceTabItem<TabKey>[]>(
    () => [
      { id: "labour", label: t.tabs.labour },
      { id: "finance", label: t.tabs.finance },
      { id: "privacy", label: t.tabs.privacy },
      { id: "ops", label: t.tabs.ops },
    ],
    [t]
  );

  function handleLocaleChange(nextLocale: SupportedLocale) {
    setLocale(nextLocale);
    announceStatus(MESSAGES[nextLocale].languageSwitched);
  }

  function handleTogglePrivacyLock(triggerEl: HTMLElement | null) {
    if (!isPrivacyLocked) {
      setIsPrivacyLocked(true);
      announceStatus(t.privacy.lockedAnnouncement);
      return;
    }
    setUnlockTriggerEl(triggerEl);
    setUnlockDialogOpen(true);
  }

  function handleStepUpUnlocked() {
    setUnlockDialogOpen(false);
    setIsPrivacyLocked(false);
    announceStatus(t.privacy.unlockedAnnouncement);
  }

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
    }
  }, [reportApiSuccess, reportApiFailure]);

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
        nextErrors.dpdp = t.labour.dpdpError;
      }
      if (!labourAck) {
        nextErrors.labour = t.labour.labourError;
      }
      setConsentErrors(nextErrors);
      announceError(t.labour.bothConsentError);
      return;
    }
    setConsentErrors({});
    const perWorkerWage = formatInrFromPaise(crew.wage_paise);
    const totalDailyWage = formatInrFromPaise(crew.wage_paise * workersCount);
    setPendingConfirmation({
      title: t.labour.confirmBookingTitle,
      description: t.labour.confirmBookingDesc,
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
        { label: "Locale", value: locale },
        { label: "Labour terms version", value: crew.labour_terms_version },
      ],
      confirmLabel: t.labour.confirmBookingBtn,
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
          locale,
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
      announceStatus(t.labour.bookingSuccess);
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
      announceStatus(t.labour.grievanceSuccess);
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

  return (
    <PilotShell
      skipLinkText={t.skipToMain}
      header={
        <div className="topbar-row">
          <div>
            <h1 className="brand-title">
              {locale === "en-IN"
                ? (tenant?.tenant_brand_name ?? t.header.defaultBrand)
                : t.header.defaultBrand}
            </h1>
            <div className="brand-meta">
              {t.header.domainLabel}: {tenant?.allowed_domain ?? "pilot.khed-fpo.internal"} |{" "}
              {t.header.publicStoreLabel}:{" "}
              {tenant?.public_store_listing_enabled
                ? t.header.publicStoreEnabled
                : t.header.publicStoreDisabled}
            </div>
          </div>
          <div className="btn-row">
            <span className="pill pill-invite">{t.header.inviteOnlyPill}</span>
            <StatusBadge
              status="NO_OUTBOUND_REFERRAL"
              label={t.header.financeGatePill}
            />
            <HeaderLockButton
              locked={isPrivacyLocked}
              lockedLabel={t.header.lockButtonLocked}
              unlockedLabel={t.header.lockButtonUnlocked}
              onToggle={handleTogglePrivacyLock}
            />
          </div>
        </div>
      }
      aboveMain={
        <>
          <LanguageSelector
            locale={locale}
            ariaLabel={t.languageSelectorLabel}
            onChange={handleLocaleChange}
          />
          <VoiceReadbackBar
            locale={locale}
            sectionLabel={t.voice.sectionLabel}
            listenLabel={t.voice.listenLabel}
            stopLabel={t.voice.stopLabel}
            plotLine={t.voice.plotLine}
            plotSubline={t.voice.plotSubline}
            readbackText={t.voice.statusReadback}
            transcriptLabel={t.voice.transcriptLabel}
            fallbackNote={t.voice.fallbackNote}
            speakingAnnouncement={t.voice.speakingAnnouncement}
            stoppedAnnouncement={t.voice.stoppedAnnouncement}
            fallbackAnnouncement={t.voice.fallbackAnnouncement}
            onAnnounce={announceStatus}
          />
          <ComplianceTabs
            tabs={pilotTabs}
            activeTab={tab}
            onChange={setTab}
            ariaLabel={t.tabs.ariaLabel}
          />
        </>
      }
    >
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div className="btn-row">
          <TrustBanner tone="warning" message={t.offline.banner} />
          <button className="btn btn-secondary" onClick={() => void loadAll()}>
            {t.offline.retryBtn}
          </button>
        </div>
      )}

      {tab === "labour" && (
        <ComplianceTabPanel id="labour" className="grid">
          <div className="card">
            <h2>{t.labour.bookHeading}</h2>
            <div className="banner banner-ok">
              <strong>{t.labour.signoffsStrong}</strong> {t.labour.signoffsBody}
            </div>
            <ConsentGate
              dpdpAck={dpdpAck}
              labourAck={labourAck}
              errors={consentErrors}
              copy={{
                legend: t.labour.dpdpLegend,
                dpdpNotice: t.labour.dpdpNotice,
                labourTerms: t.labour.labourTerms,
                helperChecked: t.labour.consentHelperChecked,
                helperUnchecked: t.labour.consentHelperUnchecked,
              }}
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
              <label htmlFor="workersCount">{t.labour.workersLabel}</label>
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
            {crews.length === 0 && (
              <p className="muted">
                {isOffline ? t.offline.crewsPending : t.offline.noCrews}
              </p>
            )}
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
                    label: t.labour.bookCrewBtn,
                    disabled: isOffline,
                    onClick: (e) => requestBookCrew(crew, e.currentTarget),
                  },
                ]}
              />
            ))}
          </div>

          <div className="card">
            <h2>{t.labour.grievanceHeading}</h2>
            <p className="muted">{t.labour.grievanceDesc}</p>
            <div className="field">
              <label htmlFor="grievanceText">{t.labour.grievanceLabel}</label>
              <textarea
                id="grievanceText"
                rows={3}
                placeholder={t.labour.grievancePlaceholder}
                value={grievanceText}
                onChange={(e) => setGrievanceText(e.target.value)}
              />
              {grievanceText.trim().length > 0 && (
                <span className="draft-preserved-note" id="grievance-draft-note">
                  ✓ {t.labour.draftPreserved}
                </span>
              )}
            </div>
            <button className="btn btn-secondary" disabled={isOffline} onClick={handleSubmitGrievance}>
              {t.labour.submitGrievanceBtn}
            </button>
            {bookingRecord &&
              (isPrivacyLocked ? (
                <PrivacyMaskedPanel
                  title={t.privacy.maskedTitle}
                  description={t.privacy.maskedBookingDesc}
                  unlockLabel={t.privacy.unlockCta}
                  onRequestUnlock={(el) => {
                    setUnlockTriggerEl(el);
                    setUnlockDialogOpen(true);
                  }}
                />
              ) : (
                <div role="region" aria-labelledby="booking-result-heading">
                  <h3 id="booking-result-heading">{t.labour.responseHeading}</h3>
                  <RecordSummaryCard {...bookingRecord} />
                </div>
              ))}
          </div>
        </ComplianceTabPanel>
      )}

      {tab === "finance" && (
        <ComplianceTabPanel id="finance" className="grid">
          <div className="card">
            <h2>{t.finance.fallbackHeading}</h2>
            <div className="banner banner-danger">
              <strong>{t.finance.rbiBannerStrong}</strong> {t.finance.rbiBannerBody}
            </div>
            <h3>{t.finance.checklistHeading}</h3>
            <ul>
              {(checklist?.educational_checklist ?? []).map((item, idx) => (
                <li key={idx} className="muted">
                  {item}
                </li>
              ))}
            </ul>
            <h3>{t.finance.borrowerRightsHeading}</h3>
            <ul>
              {(checklist?.borrower_rights_notices ?? []).map((item, idx) => (
                <li key={idx} className="muted">
                  {item}
                </li>
              ))}
            </ul>
            <div className="btn-row">
              <button className="btn btn-danger" disabled={isOffline} onClick={handleTestBlockedLiveReferral}>
                {t.finance.verifyBlockedBtn}
              </button>
            </div>
          </div>

          {isPrivacyLocked ? (
            <PrivacyMaskedPanel
              title={t.privacy.maskedTitle}
              description={t.privacy.maskedFinanceDesc}
              unlockLabel={t.privacy.unlockCta}
              onRequestUnlock={(el) => {
                setUnlockTriggerEl(el);
                setUnlockDialogOpen(true);
              }}
            />
          ) : (
            <div className="card">
              <h2>{t.finance.estimateHeading}</h2>
              <div className="banner banner-warning">
                <strong>{t.finance.hypotheticalStrong}</strong> {t.finance.hypotheticalBody}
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
                <label htmlFor="ltv">{t.finance.ltvLabel}</label>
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
                <label htmlFor="receiptRef">{t.finance.receiptRefLabel}</label>
                <input
                  id="receiptRef"
                  value={receiptRef}
                  onChange={(e) => setReceiptRef(e.target.value)}
                />
              </div>
              <div className="btn-row">
                <button className="btn btn-secondary" disabled={isOffline} onClick={handleHypotheticalCalc}>
                  {t.finance.calcEstimateBtn}
                </button>
                <button className="btn" disabled={isOffline} onClick={handleManualHandoff}>
                  {t.finance.handoffBtn}
                </button>
              </div>
              {financeRecord && (
                <div role="region" aria-labelledby="finance-output-heading">
                  <h3 id="finance-output-heading">{t.finance.outputHeading}</h3>
                  <RecordSummaryCard {...financeRecord} />
                </div>
              )}
            </div>
          )}
        </ComplianceTabPanel>
      )}

      {tab === "privacy" && (
        <ComplianceTabPanel id="privacy" className="grid">
          {isPrivacyLocked ? (
            <PrivacyMaskedPanel
              title={t.privacy.maskedTitle}
              description={t.privacy.maskedConsentDesc}
              unlockLabel={t.privacy.unlockCta}
              onRequestUnlock={(el) => {
                setUnlockTriggerEl(el);
                setUnlockDialogOpen(true);
              }}
            />
          ) : (
            <>
              <div className="card">
                <h2>{t.dataRights.heading}</h2>
                <p className="muted">
                  Active Retention Policy v{snapshot?.retention_policy.policy_version ?? 1}: Raw media{" "}
                  <strong>{snapshot?.retention_policy.raw_media_days ?? 30}d</strong>, Unverified
                  drafts <strong>{snapshot?.retention_policy.unverified_drafts_days ?? 30}d</strong>,
                  Transcripts <strong>{snapshot?.retention_policy.transcripts_days ?? 180}d</strong>.
                </p>
                <div className="btn-row">
                  <button className="btn btn-secondary" disabled={isOffline} onClick={handleExportData}>
                    {t.dataRights.exportBtn}
                  </button>
                  <button
                    className="btn btn-danger" disabled={isOffline}
                    onClick={(e) => requestDeletion(e.currentTarget)}
                  >
                    {t.dataRights.deleteBtn}
                  </button>
                </div>
                <h3>
                  {t.dataRights.recordedConsentsHeading} ({PILOT_FARMER_ID})
                </h3>
                {consents.length === 0 && (
                  <p className="muted">{t.dataRights.noConsents}</p>
                )}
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
                                label: t.dataRights.withdrawBtn,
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
                <h2 id="privacy-output-heading">{t.dataRights.outputHeading}</h2>
                <p className="muted">{t.dataRights.outputDesc}</p>
                {privacyRecord ? (
                  <RecordSummaryCard {...privacyRecord} />
                ) : (
                  <RecordSummaryCard
                    title="Rights Execution Status"
                    badgeStatus="PENDING"
                    badgeLabel={t.dataRights.awaitingAction}
                    rows={[]}
                    emptyMessage={t.dataRights.emptyOutput}
                  />
                )}
              </div>
            </>
          )}
        </ComplianceTabPanel>
      )}

      {tab === "ops" && (
        <ComplianceTabPanel id="ops" className="grid">
          <div className="card">
            <h2>{t.ops.retentionHeading}</h2>
            <div className="field">
              <label htmlFor="rawMediaDays">{t.ops.rawMediaLabel}</label>
              <input
                id="rawMediaDays"
                className="num-tabular"
                type="number"
                value={rawMediaDays}
                onChange={(e) => setRawMediaDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="draftsDays">{t.ops.draftsLabel}</label>
              <input
                id="draftsDays"
                className="num-tabular"
                type="number"
                value={draftsDays}
                onChange={(e) => setDraftsDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="transcriptsDays">{t.ops.transcriptsLabel}</label>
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
                {t.ops.saveRetentionBtn}
              </button>
              <button className="btn btn-secondary" disabled={isOffline} onClick={handlePlaceLegalHold}>
                {t.ops.legalHoldBtn}
              </button>
            </div>

            <h3>{t.ops.featureFlagsHeading}</h3>
            {(snapshot?.feature_flags ?? []).map((flag, i) => (
              <div key={i} className="list-item">
                <strong>
                  {flag.key.region} / {flag.key.category} / {flag.key.channel}
                </strong>{" "}
                <StatusBadge status={flag.enabled ? "ENABLED" : "HARD-CLOSED"} />
                <div className="muted">{flag.reason}</div>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>{t.ops.signoffsHeading}</h2>
            {(snapshot?.approvals ?? []).map((a) => (
              <div key={a.approval_id} className="list-item">
                <strong>{a.gate_key}</strong>{" "}
                <StatusBadge status={a.status} />
                <div className="muted">
                  Ref: {a.document_ref} | Approver: {a.approver_name}
                </div>
              </div>
            ))}

            <h3>{t.ops.partnersHeading}</h3>
            {partners.map((p) => {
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
                            label: t.ops.revokePartnerBtn,
                            variant: "danger",
                            disabled: isOffline,
                            onClick: (e) => requestRevokePartner(p, e.currentTarget),
                          },
                        ]
                      : []
                  }
                />
              );
            })}

            <h3>
              {t.ops.auditHeading} ({audit.length})
            </h3>
            {audit.slice(0, 5).map((evt) => (
              <div key={evt.event_id} className="list-item">
                <strong>{evt.action}</strong> — <StatusBadge status={evt.outcome} />
                <div className="muted">
                  Actor: {evt.actor_id} | {evt.reason}
                </div>
              </div>
            ))}
          </div>
        </ComplianceTabPanel>
      )}

      <SharedPhonePrivacyCard
        locked={isPrivacyLocked}
        title={t.privacy.cardTitle}
        description={t.privacy.cardDesc}
        toggleLabel={t.privacy.toggleLabel}
        onToggle={handleTogglePrivacyLock}
      />

      <StepUpUnlockDialog
        open={unlockDialogOpen}
        title={t.privacy.stepUpTitle}
        description={t.privacy.stepUpDesc}
        pinLabel={t.privacy.pinLabel}
        pinPlaceholder={t.privacy.pinPlaceholder}
        pinHint={t.privacy.pinHint}
        pinErrorText={t.privacy.pinError}
        confirmLabel={t.privacy.unlockConfirm}
        cancelLabel={t.privacy.cancel}
        returnFocusTo={unlockTriggerEl}
        onUnlock={handleStepUpUnlocked}
        onCancel={() => setUnlockDialogOpen(false)}
      />

      <ConfirmActionDialog
        open={pendingConfirmation !== null}
        title={pendingConfirmation?.title ?? ""}
        description={pendingConfirmation?.description ?? ""}
        details={pendingConfirmation?.details}
        confirmLabel={pendingConfirmation?.confirmLabel ?? t.common.confirm}
        cancelLabel={t.common.cancel}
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
