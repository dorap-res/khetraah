"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import { FieldError, getFieldErrorProps } from "@/components/FieldError";
import { RecordSummaryCard, type RecordSummaryCardProps } from "@/components/RecordSummaryCard";
import { StatusBadge } from "@/components/StatusBadge";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { LiveFeedbackRegion, useFeedbackAnnouncer } from "@/components/LiveFeedback";
import {
  apiGet,
  apiMutate,
  generateIdempotencyKey,
} from "@/lib/apiClient";

const PILOT_FARMER_ID = "farmer_pilot_001";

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
  { id: "labour", label: "1. Farm Work (Mazdoor Pilot)" },
  { id: "finance", label: "2. Storage & Finance (Fallback)" },
  { id: "privacy", label: "3. Privacy & Data Rights" },
  { id: "ops", label: "4. Ops Compliance Control Plane" },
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
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [pendingActions, setPendingActions] = useState<Record<string, boolean>>({});
  const activeLocksRef = useRef<Set<string>>(new Set());
  const retryKeysRef = useRef<Map<string, string>>(new Map());

  // Farmer booking & grievance state
  const [dpdpAck, setDpdpAck] = useState(false);
  const [labourAck, setLabourAck] = useState(false);
  const [consentErrors, setConsentErrors] = useState<{
    dpdp?: string;
    labour?: string;
  }>({});
  const [workersCount, setWorkersCount] = useState(4);
  const [workersError, setWorkersError] = useState<string | null>(null);
  const [grievanceText, setGrievanceText] = useState("");
  const [grievanceError, setGrievanceError] = useState<string | null>(null);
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
  const [retentionErrors, setRetentionErrors] = useState<{
    rawMedia?: string;
    drafts?: string;
    transcripts?: string;
  }>({});

  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  function isActionPending(actionKey: string): boolean {
    return Boolean(pendingActions[actionKey]);
  }

  function getOrCreateIdempotencyKey(actionKey: string): string {
    let existing = retryKeysRef.current.get(actionKey);
    if (!existing) {
      existing = generateIdempotencyKey();
      retryKeysRef.current.set(actionKey, existing);
    }
    return existing;
  }

  function clearIdempotencyKey(actionKey: string) {
    retryKeysRef.current.delete(actionKey);
  }

  async function runWithLock(actionKey: string, task: () => Promise<void>) {
    if (activeLocksRef.current.has(actionKey)) {
      return;
    }
    activeLocksRef.current.add(actionKey);
    setPendingActions((prev) => ({ ...prev, [actionKey]: true }));
    try {
      await task();
    } finally {
      activeLocksRef.current.delete(actionKey);
      setPendingActions((prev) => {
        const next = { ...prev };
        delete next[actionKey];
        return next;
      });
    }
  }

  function handleTabChange(nextTab: TabKey) {
    clearFeedback();
    setTab(nextTab);
  }

  const loadAll = useCallback(async () => {
    setIsLoadingData(true);
    try {
      const [snapRes, crewRes, consentRes, checkRes, auditRes] = await Promise.all([
        apiGet<ComplianceSnapshot>("/api/v1/ops/compliance"),
        apiGet<CrewProfile[]>("/api/v1/labour/crews"),
        apiGet<ConsentRecord[]>(`/api/v1/consents?subject_id=${PILOT_FARMER_ID}`),
        apiGet<ChecklistResponse>("/api/v1/finance/checklist"),
        apiGet<AuditEvent[]>("/api/v1/ops/audit"),
      ]);

      const anyNetworkFailure = [snapRes, crewRes, consentRes, checkRes, auditRes].some(
        (res) => !res.ok && res.isNetworkError
      );
      if (anyNetworkFailure) {
        reportApiFailure();
      } else {
        reportApiSuccess();
      }

      if (snapRes.ok && snapRes.data) {
        setSnapshot(snapRes.data);
        setRawMediaDays(snapRes.data.retention_policy.raw_media_days);
        setDraftsDays(snapRes.data.retention_policy.unverified_drafts_days);
        setTranscriptsDays(snapRes.data.retention_policy.transcripts_days);
      }
      if (crewRes.ok && Array.isArray(crewRes.data)) setCrews(crewRes.data);
      if (consentRes.ok && Array.isArray(consentRes.data)) setConsents(consentRes.data);
      if (checkRes.ok && checkRes.data) setChecklist(checkRes.data);
      if (auditRes.ok && Array.isArray(auditRes.data)) setAudit(auditRes.data);
    } finally {
      setIsLoadingData(false);
    }
  }, [reportApiSuccess, reportApiFailure]);

  useEffect(() => {
    void loadAll();
    const retry = () => void loadAll();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [loadAll]);

  function validateWorkersCount(crew: CrewProfile): boolean {
    if (!Number.isInteger(workersCount) || workersCount < 1) {
      const msg = "Please request at least 1 worker.";
      setWorkersError(msg);
      announceError(msg);
      return false;
    }
    if (workersCount > crew.capacity) {
      const msg = `Requested ${workersCount} workers, but ${crew.crew_name} has a maximum capacity of ${crew.capacity}.`;
      setWorkersError(msg);
      announceError(msg);
      return false;
    }
    setWorkersError(null);
    return true;
  }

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
    if (!validateWorkersCount(crew)) {
      return;
    }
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
    await runWithLock(`book-${crew.crew_id}`, async () => {
      clearFeedback();
      if (!validateWorkersCount(crew)) {
        return;
      }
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
        announceError("Not sent while offline. Reconnect before submitting.");
        return;
      }

      const consentKeyName = `book-consent-${crew.crew_id}`;
      const dispatchKeyName = `book-dispatch-${crew.crew_id}`;
      const consentRes = await apiMutate<{ consent_id?: string }>(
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
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey(consentKeyName),
          fallbackError: "Consent capture failed.",
        }
      );

      if (!consentRes.ok) {
        if (consentRes.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey(consentKeyName);
        }
        announceError(consentRes.message);
        return;
      }
      reportApiSuccess();
      if (!consentRes.data?.consent_id) {
        clearIdempotencyKey(consentKeyName);
        announceError("Consent capture returned an incomplete response.");
        return;
      }

      const dispatchRes = await apiMutate<{
        status?: string;
        workers_allocated?: number;
        total_wage_paise?: number;
        surveillance_policy?: string;
      }>(
        "/api/v1/labour/dispatch",
        {
          farmer_id: PILOT_FARMER_ID,
          crew_id: crew.crew_id,
          region: crew.region,
          channel: "PWA",
          workers_requested: workersCount,
          consent_id: consentRes.data.consent_id,
          labour_disclaimer_acknowledged: labourAck,
          continuous_location_surveillance: false,
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey(dispatchKeyName),
          fallbackError: "Dispatch blocked by compliance gate.",
        }
      );

      if (!dispatchRes.ok) {
        if (dispatchRes.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey(consentKeyName);
          clearIdempotencyKey(dispatchKeyName);
        }
        announceError(dispatchRes.message);
        return;
      }

      clearIdempotencyKey(consentKeyName);
      clearIdempotencyKey(dispatchKeyName);
      reportApiSuccess();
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
    });
  }

  async function handleSubmitGrievance() {
    await runWithLock("submit-grievance", async () => {
      clearFeedback();
      const trimmedGrievance = grievanceText.trim();
      if (!trimmedGrievance) {
        const msg = "Please enter grievance details before submitting.";
        setGrievanceError(msg);
        announceError(msg);
        return;
      }
      setGrievanceError(null);

      if (isOffline) {
        setBookingRecord({
          title: "Recent Response",
          badgeStatus: "DRAFT_NOT_SENT",
          badgeLabel: "PENDING — DRAFT NOT SENT",
          badgeTone: "warn",
          subtitle:
            "Not sent while offline. Reconnect to submit your grievance.",
          rows: [
            { label: "Record Type", value: "Protected Worker / Service Grievance" },
            { label: "Summary", value: trimmedGrievance },
          ],
        });
        announceError("Not sent while offline. Reconnect to submit your grievance.");
        return;
      }

      const res = await apiMutate<{
        status?: string;
        retaliation_shield_notice?: string;
        grievance_id?: string;
        reporter_role?: string;
        anti_retaliation_protected?: boolean;
        summary?: string;
      }>(
        "/api/v1/labour/grievances",
        {
          reporter_id: PILOT_FARMER_ID,
          reporter_role: "FARMER",
          crew_id: crews[0]?.crew_id ?? null,
          summary: trimmedGrievance,
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey("submit-grievance"),
          fallbackError: "Failed to submit grievance.",
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey("submit-grievance");
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey("submit-grievance");
      reportApiSuccess();
      setGrievanceText("");
      setBookingRecord({
        title: "Recent Response",
        badgeStatus: String(res.data.status ?? "OPEN_ANTI_RETALIATION"),
        badgeLabel: String(res.data.status ?? "OPEN_ANTI_RETALIATION"),
        subtitle:
          res.data.retaliation_shield_notice ??
          "Logged with non-retaliation protection.",
        rows: [
          { label: "Record Type", value: "Protected Worker / Service Grievance" },
          { label: "Grievance ID", value: String(res.data.grievance_id ?? "—") },
          {
            label: "Reporter Role",
            value: String(res.data.reporter_role ?? "FARMER"),
          },
          {
            label: "Anti-Retaliation Shield",
            value: res.data.anti_retaliation_protected ? "Active" : "Standard",
          },
          { label: "Summary", value: String(res.data.summary ?? trimmedGrievance) },
        ],
        rawPayload: res.data,
      });
      announceStatus("Non-retaliatory grievance logged with anti-retaliation shield.");
      await loadAll();
    });
  }

  async function handleHypotheticalCalc() {
    await runWithLock("hypothetical-calc", async () => {
      clearFeedback();
      setFinanceRecord(null);
      if (isOffline) {
        announceError("Not sent while offline. Reconnect to calculate an estimate.");
        return;
      }

      const res = await apiMutate<{
        disclaimer?: string;
        commodity?: string;
        declared_value_paise?: number;
        indicative_principal_paise?: number;
        indicative_interest_paise?: number;
        indicative_total_repayable_paise?: number;
        tenure_days?: number;
        is_live_offer?: boolean;
      }>(
        "/api/v1/finance/hypothetical-estimate",
        {
          commodity,
          declared_value_paise: declaredValueInr * 100,
          indicative_ltv_percent: ltvPercent,
          indicative_annual_rate_bps: 950,
          tenure_days: 180,
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey("hypothetical-calc"),
          fallbackError: "Failed to calculate hypothetical estimate.",
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey("hypothetical-calc");
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey("hypothetical-calc");
      reportApiSuccess();
      setFinanceRecord({
        title: "Hypothetical Credit Estimate",
        badgeStatus: "ESTIMATE",
        badgeLabel: "ESTIMATE — NOT A LENDER OFFER",
        badgeTone: "warn",
        subtitle:
          res.data.disclaimer ??
          "Educational illustration only — not an underwriting decision or lender offer.",
        rows: [
          { label: "Commodity", value: String(res.data.commodity ?? commodity) },
          {
            label: "Declared Value",
            value: formatInrFromPaise(res.data.declared_value_paise),
          },
          {
            label: "Indicative Principal",
            value: formatInrFromPaise(res.data.indicative_principal_paise),
          },
          {
            label: "Indicative Interest",
            value: formatInrFromPaise(res.data.indicative_interest_paise),
          },
          {
            label: "Indicative Total Repayable",
            value: formatInrFromPaise(res.data.indicative_total_repayable_paise),
          },
          { label: "Tenure", value: `${res.data.tenure_days ?? 180} days` },
          {
            label: "Live Lender Offer",
            value: res.data.is_live_offer ? "Yes" : "No (Educational Estimate)",
          },
        ],
        rawPayload: res.data,
      });
      announceStatus(
        `Hypothetical finance estimate calculated for ${commodity} (educational illustration only).`
      );
    });
  }

  async function handleManualHandoff() {
    await runWithLock("manual-handoff", async () => {
      clearFeedback();
      if (isOffline) {
        announceError("Not sent while offline. Reconnect to generate a manual handoff receipt.");
        return;
      }

      const res = await apiMutate<{
        submission_status?: string;
        disclaimer?: string;
        handoff_id?: string;
        commodity?: string;
        warehouse_receipt_ref?: string;
        outbound_referral_sent?: boolean;
        funds_handled_by_platform?: boolean;
      }>(
        "/api/v1/finance/manual-handoff",
        {
          subject_id: PILOT_FARMER_ID,
          warehouse_receipt_ref: receiptRef,
          commodity,
          notes: "Self-directed branch visit; no credentials shared.",
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey("manual-handoff"),
          fallbackError: "Failed to generate manual handoff receipt.",
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey("manual-handoff");
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey("manual-handoff");
      reportApiSuccess();
      setFinanceRecord({
        title: "Manual Handoff Receipt",
        badgeStatus: String(res.data.submission_status ?? "NOT_SUBMITTED"),
        badgeLabel: "DRAFT — NOT SUBMITTED",
        badgeTone: "warn",
        subtitle:
          res.data.disclaimer ??
          "Self-directed manual branch checklist — zero outbound lender referral sent.",
        rows: [
          { label: "Handoff ID", value: String(res.data.handoff_id ?? "—") },
          {
            label: "Submission Status",
            value: String(res.data.submission_status ?? "NOT_SUBMITTED"),
          },
          { label: "Commodity", value: String(res.data.commodity ?? commodity) },
          {
            label: "Warehouse Receipt Ref",
            value: String(res.data.warehouse_receipt_ref ?? "Not provided"),
          },
          {
            label: "Outbound Referral Sent",
            value: res.data.outbound_referral_sent ? "Yes" : "No",
          },
          {
            label: "Platform Handles Funds",
            value: res.data.funds_handled_by_platform ? "Yes" : "No",
          },
        ],
        rawPayload: res.data,
      });
      announceStatus("Manual handoff receipt generated (NOT_SUBMITTED — zero outbound referral).");
      await loadAll();
    });
  }

  async function handleTestBlockedLiveReferral() {
    await runWithLock("test-blocked-referral", async () => {
      clearFeedback();
      if (isOffline) {
        announceError("Not sent while offline. Reconnect to verify the finance gate.");
        return;
      }

      const res = await apiMutate<Record<string, unknown>>(
        "/api/v1/finance/referrals",
        {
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
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey("test-blocked-referral"),
          fallbackError: "Live lender referral blocked by RBI finance gate.",
        }
      );

      if (!res.ok && res.isNetworkError) {
        reportApiFailure();
        announceError(res.message);
        return;
      }

      clearIdempotencyKey("test-blocked-referral");
      reportApiSuccess();
      const httpStatus = res.status;
      const problemOrData = res.ok ? res.data : res.problem;
      setFinanceRecord({
        title: "Live Referral Gate Check",
        badgeStatus:
          httpStatus === 403 ? "BLOCKED_NO_OUTBOUND_REFERRAL" : "UNEXPECTED_RESPONSE",
        badgeLabel:
          httpStatus === 403 ? "BLOCKED — NO OUTBOUND REFERRAL" : "CHECK RESPONSE",
        badgeTone: "closed",
        subtitle:
          (!res.ok ? res.message : undefined) ??
          `Referral check returned HTTP ${httpStatus}.`,
        rows: [
          { label: "HTTP Status", value: String(httpStatus) },
          {
            label: "Gate Code",
            value: String(
              problemOrData && typeof problemOrData === "object" && "code" in problemOrData
                ? problemOrData.code ?? "—"
                : "—"
            ),
          },
          {
            label: "Outcome",
            value:
              httpStatus === 403
                ? "Blocked (No Outbound Referral)"
                : "Review required",
          },
          {
            label: "Trace ID",
            value: String(
              problemOrData && typeof problemOrData === "object" && "trace_id" in problemOrData
                ? problemOrData.trace_id ?? "—"
                : "—"
            ),
          },
        ],
        rawPayload: { http_status: httpStatus, response: problemOrData },
      });
      if (!res.ok) {
        announceError(res.message);
      } else {
        announceStatus(`Live referral check completed (HTTP ${httpStatus}).`);
      }
      await loadAll();
    });
  }

  async function handleWithdrawConsent(consentId: string) {
    await runWithLock(`withdraw-${consentId}`, async () => {
      clearFeedback();
      if (isOffline) {
        announceError("Not sent while offline. Reconnect to withdraw consent.");
        return;
      }

      const keyName = `withdraw-${consentId}`;
      const res = await apiMutate<{
        plain_language_notice?: string;
        consent?: { consent_id?: string; recipient?: string };
        future_sharing_blocked?: boolean;
        external_erasure_promised?: boolean;
        active_legal_holds?: unknown[];
      }>(
        `/api/v1/consents/${consentId}/withdraw`,
        {
          actor_id: PILOT_FARMER_ID,
          reason: "Farmer withdrew consent from PWA",
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey(keyName),
          fallbackError: "Failed to withdraw consent.",
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey(keyName);
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey(keyName);
      reportApiSuccess();
      setPrivacyRecord({
        title: "Consent Withdrawal Report",
        badgeStatus: "WITHDRAWN",
        badgeLabel: "WITHDRAWN — SHARING BLOCKED",
        badgeTone: "closed",
        subtitle:
          res.data.plain_language_notice ??
          "Consent withdrawn. Future partner sharing is immediately blocked.",
        rows: [
          {
            label: "Consent ID",
            value: String(res.data.consent?.consent_id ?? consentId),
          },
          {
            label: "Recipient",
            value: String(res.data.consent?.recipient ?? "—"),
          },
          {
            label: "Future Sharing Blocked",
            value: res.data.future_sharing_blocked ? "Yes" : "No",
          },
          {
            label: "External Erasure Promised",
            value: res.data.external_erasure_promised ? "Yes" : "No (Truthful)",
          },
          {
            label: "Active Legal Holds",
            value: String(res.data.active_legal_holds?.length ?? 0),
          },
        ],
        rawPayload: res.data,
      });
      announceStatus("Consent withdrawn — future partner sharing immediately blocked.");
      await loadAll();
    });
  }

  async function handleRequestDeletion() {
    await runWithLock("request-deletion", async () => {
      clearFeedback();
      if (isOffline) {
        announceError("Not sent while offline. Reconnect to request data deletion.");
        return;
      }

      const res = await apiMutate<{
        plain_language_summary?: string;
        rights_case_id?: string;
        purged_object_storage_ids?: unknown[];
        purged_search_index_ids?: unknown[];
        purged_cache_ids?: unknown[];
        preserved_under_legal_hold_ids?: unknown[];
        external_erasure_promised?: boolean;
      }>(
        "/api/v1/privacy/deletions",
        {
          subject_id: PILOT_FARMER_ID,
          actor_id: PILOT_FARMER_ID,
          reason: "Delete eligible voice recordings and drafts",
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey("request-deletion"),
          fallbackError: "Failed to process data deletion request.",
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey("request-deletion");
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey("request-deletion");
      reportApiSuccess();
      setPrivacyRecord({
        title: "Deletion Propagation Report",
        badgeStatus: "PROCESSED",
        badgeLabel: "CONFIRMED — PROCESSED",
        badgeTone: "ok",
        subtitle:
          res.data.plain_language_summary ??
          "Eligible artifacts were purged while preserving disclosed statutory legal holds.",
        rows: [
          {
            label: "Rights Case ID",
            value: String(res.data.rights_case_id ?? "—"),
          },
          {
            label: "Object Storage Purged",
            value: String(res.data.purged_object_storage_ids?.length ?? 0),
          },
          {
            label: "Search Index Purged",
            value: String(res.data.purged_search_index_ids?.length ?? 0),
          },
          {
            label: "Cache Purged",
            value: String(res.data.purged_cache_ids?.length ?? 0),
          },
          {
            label: "Preserved Under Legal Hold",
            value: String(res.data.preserved_under_legal_hold_ids?.length ?? 0),
          },
          {
            label: "External Erasure Promised",
            value: res.data.external_erasure_promised ? "Yes" : "No (Truthful)",
          },
        ],
        rawPayload: res.data,
      });
      announceStatus("Deletion propagated across object storage, search index, and cache.");
      await loadAll();
    });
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
    await runWithLock("export-data", async () => {
      clearFeedback();
      if (isOffline) {
        announceError("Not sent while offline. Reconnect to export personal data.");
        return;
      }

      const res = await apiMutate<{
        export_id?: string;
        subject_id?: string;
        consents?: unknown[];
        artifacts?: unknown[];
        active_legal_holds?: unknown[];
        retention_policy?: { policy_version?: number };
      }>(
        "/api/v1/privacy/export",
        {
          subject_id: PILOT_FARMER_ID,
          actor_id: PILOT_FARMER_ID,
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey("export-data"),
          fallbackError: "Failed to export personal data.",
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey("export-data");
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey("export-data");
      reportApiSuccess();
      setPrivacyRecord({
        title: "Personal Data Export Report",
        badgeStatus: "CONFIRMED",
        badgeLabel: "CONFIRMED — EXPORT READY",
        badgeTone: "ok",
        rows: [
          { label: "Export ID", value: String(res.data.export_id ?? "—") },
          {
            label: "Subject",
            value: String(res.data.subject_id ?? PILOT_FARMER_ID),
          },
          {
            label: "Recorded Consents",
            value: String(res.data.consents?.length ?? 0),
          },
          {
            label: "Stored Artifacts",
            value: String(res.data.artifacts?.length ?? 0),
          },
          {
            label: "Active Legal Holds",
            value: String(res.data.active_legal_holds?.length ?? 0),
          },
          {
            label: "Retention Policy",
            value: `v${res.data.retention_policy?.policy_version ?? 1}`,
          },
        ],
        rawPayload: res.data,
      });
      announceStatus("Personal data export generated and displayed in the rights execution output.");
      await loadAll();
    });
  }

  async function handleUpdateRetention() {
    await runWithLock("update-retention", async () => {
      clearFeedback();
      const nextErrors: {
        rawMedia?: string;
        drafts?: string;
        transcripts?: string;
      } = {};
      if (!Number.isInteger(rawMediaDays) || rawMediaDays < 1) {
        nextErrors.rawMedia = "Raw media retention must be at least 1 day.";
      }
      if (!Number.isInteger(draftsDays) || draftsDays < 1) {
        nextErrors.drafts = "Unverified drafts retention must be at least 1 day.";
      }
      if (!Number.isInteger(transcriptsDays) || transcriptsDays < 1) {
        nextErrors.transcripts = "Transcripts retention must be at least 1 day.";
      }
      if (nextErrors.rawMedia || nextErrors.drafts || nextErrors.transcripts) {
        setRetentionErrors(nextErrors);
        announceError(
          "Invalid request: All DPDP retention durations must be greater than zero."
        );
        return;
      }
      setRetentionErrors({});

      if (isOffline) {
        announceError("Not sent while offline. Reconnect to save the retention policy.");
        return;
      }

      const res = await apiMutate(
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
        {
          method: "PUT",
          idempotencyKey: getOrCreateIdempotencyKey("update-retention"),
          fallbackError: "Failed to update DPDP retention schedule.",
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey("update-retention");
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey("update-retention");
      reportApiSuccess();
      announceStatus("DPDP retention schedule updated at runtime without code redeployment.");
      await loadAll();
    });
  }

  async function handleRevokePartner(partnerId: string) {
    await runWithLock(`revoke-${partnerId}`, async () => {
      clearFeedback();
      if (isOffline) {
        announceError("Not sent while offline. Reconnect to revoke partner access.");
        return;
      }

      const keyName = `revoke-${partnerId}`;
      const res = await apiMutate(
        `/api/v1/ops/partners/${partnerId}/revoke`,
        {
          actor_id: "ops_compliance_admin",
          reason: "Revoked via Ops compliance console",
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey(keyName),
          fallbackError: `Failed to revoke partner '${partnerId}'.`,
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey(keyName);
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey(keyName);
      reportApiSuccess();
      announceStatus(`Partner '${partnerId}' revoked immediately.`);
      await loadAll();
    });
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

  function requestPlaceLegalHold(triggerEl: HTMLElement | null) {
    setPendingConfirmation({
      title: "Confirm Dispute Legal Hold",
      description:
        "Placing a legal hold preserves records in scope from automated deletion until the open wage dispute is resolved and the hold is released.",
      details: [
        { label: "Subject", value: PILOT_FARMER_ID },
        { label: "Resource scope", value: "dispute_case_001" },
        {
          label: "Legal basis",
          value: "Open wage dispute statutory preservation",
        },
      ],
      confirmLabel: "Confirm Legal Hold",
      variant: "danger",
      triggerEl,
      execute: handlePlaceLegalHold,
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
    await runWithLock("place-legal-hold", async () => {
      clearFeedback();
      if (isOffline) {
        announceError("Not sent while offline. Reconnect to place a legal hold.");
        return;
      }

      const res = await apiMutate(
        "/api/v1/ops/legal-holds",
        {
          actor_id: "ops_legal_desk",
          subject_id: PILOT_FARMER_ID,
          resource_scope: "dispute_case_001",
          legal_basis: "Open wage dispute statutory preservation",
          plain_language_explanation:
            "Your case transcript is temporarily preserved until the open wage dispute is resolved.",
        },
        {
          idempotencyKey: getOrCreateIdempotencyKey("place-legal-hold"),
          fallbackError: "Failed to place dispute legal hold.",
        }
      );

      if (!res.ok) {
        if (res.isNetworkError) {
          reportApiFailure();
        } else {
          reportApiSuccess();
          clearIdempotencyKey("place-legal-hold");
        }
        announceError(res.message);
        return;
      }

      clearIdempotencyKey("place-legal-hold");
      reportApiSuccess();
      announceStatus(`Legal hold placed on dispute_case_001 for ${PILOT_FARMER_ID}.`);
      await loadAll();
    });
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
      header={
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
            <StatusBadge status="NO_OUTBOUND_REFERRAL" label="FINANCE GATE: NO_OUTBOUND_REFERRAL" />
          </div>
        </div>
      }
      aboveMain={
        <>
          {isOffline && (
            <section
              aria-live="polite"
              className="offline-alert-banner"
              data-testid="offline-alert-banner"
            >
              <p className="offline-alert-text">
                You are offline or the pilot server is unreachable. Changes cannot be sent until
                connection returns.
              </p>
              <button
                type="button"
                className="btn"
                disabled={isLoadingData}
                aria-busy={isLoadingData}
                onClick={() => void loadAll()}
              >
                {isLoadingData ? "Retrying..." : "Retry Connection"}
              </button>
            </section>
          )}
          <ComplianceTabs
            tabs={PILOT_TABS}
            activeTab={tab}
            onChange={handleTabChange}
            ariaLabel="Pilot Compliance Surfaces"
          />
        </>
      }
    >
      <LiveFeedbackRegion status={status} error={error} />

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
                value={workersCount}
                onChange={(e) => {
                  setWorkersCount(Number(e.target.value));
                  if (workersError) setWorkersError(null);
                }}
                {...getFieldErrorProps("workersCount-error", workersError)}
              />
              <FieldError id="workersCount-error" message={workersError} />
            </div>
            {isLoadingData && crews.length === 0 && (
              <div aria-busy="true" aria-label="Loading verified Mazdoor crews">
                <div className="skeleton-card" aria-hidden="true">
                  <div className="skeleton-line skeleton-line-title" />
                  <div className="skeleton-line skeleton-line-meta" />
                  <div className="skeleton-line skeleton-line-btn" />
                </div>
                <div className="skeleton-card" aria-hidden="true">
                  <div className="skeleton-line skeleton-line-title" />
                  <div className="skeleton-line skeleton-line-meta" />
                  <div className="skeleton-line skeleton-line-btn" />
                </div>
              </div>
            )}
            {!isLoadingData && crews.length === 0 && (
              <div className="recovery-card" data-testid="crews-recovery-card">
                <h3 className="recovery-card-title">
                  {isOffline ? "Crews unavailable offline" : "No verified crews available"}
                </h3>
                <p className="recovery-card-desc">
                  {isOffline
                    ? "Reconnect to load verified Mazdoor crews and check capacity."
                    : "No verified Mazdoor crews are currently listed for this pilot desk."}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={isLoadingData}
                  aria-busy={isLoadingData}
                  onClick={() => void loadAll()}
                >
                  Reload Crews
                </button>
              </div>
            )}
            {crews.map((crew) => {
              const isBooking = isActionPending(`book-${crew.crew_id}`);
              return (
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
                      label: isBooking ? "Booking Crew..." : "Grant Consent & Book Crew",
                      disabled: isOffline || isBooking,
                      onClick: (e) => requestBookCrew(crew, e.currentTarget),
                    },
                  ]}
                />
              );
            })}
            {isOffline && crews.length > 0 && (
              <p className="offline-inline-notice">
                Not sent while offline. Reconnect to book a crew.
              </p>
            )}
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
                onChange={(e) => {
                  setGrievanceText(e.target.value);
                  if (grievanceError && e.target.value.trim().length > 0) {
                    setGrievanceError(null);
                  }
                }}
                {...getFieldErrorProps("grievanceText-error", grievanceError)}
              />
              <FieldError id="grievanceText-error" message={grievanceError} />
            </div>
            <div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isOffline}
                aria-disabled={isOffline || isActionPending("submit-grievance")}
                aria-busy={isActionPending("submit-grievance")}
                onClick={handleSubmitGrievance}
              >
                {isActionPending("submit-grievance")
                  ? "Submitting Grievance..."
                  : "Submit Protected Grievance"}
              </button>
              {isOffline && (
                <div>
                  <p className="offline-inline-notice">
                    Not sent while offline. Reconnect to submit your grievance.
                  </p>
                </div>
              )}
            </div>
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
              <button
                type="button"
                className="btn btn-danger"
                disabled={isOffline}
                aria-disabled={isOffline || isActionPending("test-blocked-referral")}
                aria-busy={isActionPending("test-blocked-referral")}
                onClick={handleTestBlockedLiveReferral}
              >
                {isActionPending("test-blocked-referral")
                  ? "Verifying..."
                  : "Verify FIN-04 Live Referral Blocked"}
              </button>
            </div>
            {isOffline && (
              <p className="offline-inline-notice">
                Not sent while offline. Reconnect to verify the finance gate.
              </p>
            )}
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
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isOffline}
                aria-disabled={isOffline || isActionPending("hypothetical-calc")}
                aria-busy={isActionPending("hypothetical-calc")}
                onClick={handleHypotheticalCalc}
              >
                {isActionPending("hypothetical-calc")
                  ? "Calculating..."
                  : "Calculate Hypothetical Estimate"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={isOffline}
                aria-disabled={isOffline || isActionPending("manual-handoff")}
                aria-busy={isActionPending("manual-handoff")}
                onClick={handleManualHandoff}
              >
                {isActionPending("manual-handoff")
                  ? "Generating..."
                  : "Generate NOT_SUBMITTED Handoff Receipt"}
              </button>
            </div>
            {isOffline && (
              <p className="offline-inline-notice">
                Not sent while offline. Reconnect to run finance tools.
              </p>
            )}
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
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isOffline}
                aria-disabled={isOffline || isActionPending("export-data")}
                aria-busy={isActionPending("export-data")}
                onClick={handleExportData}
              >
                {isActionPending("export-data") ? "Exporting..." : "Export My Data"}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={isOffline}
                aria-disabled={isOffline || isActionPending("request-deletion")}
                aria-busy={isActionPending("request-deletion")}
                onClick={(e) => requestDeletion(e.currentTarget)}
              >
                {isActionPending("request-deletion")
                  ? "Processing Deletion..."
                  : "Request Deletion (Purge Eligible Media & Drafts)"}
              </button>
            </div>
            {isOffline && (
              <p className="offline-inline-notice">
                Not sent while offline. Reconnect to manage data rights.
              </p>
            )}
            <h3>Recorded Consents ({PILOT_FARMER_ID})</h3>
            {consents.length === 0 && (
              <p className="muted">No consents recorded yet. Book a crew in Tab 1 to create one.</p>
            )}
            {consents.map((c) => {
              const consentTitle = `${c.purpose} → ${c.recipient}`;
              const isWithdrawing = isActionPending(`withdraw-${c.consent_id}`);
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
                            label: isWithdrawing
                              ? "Withdrawing..."
                              : "Withdraw Consent Immediately",
                            variant: "danger",
                            disabled: isOffline || isWithdrawing,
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
                min={1}
                value={rawMediaDays}
                onChange={(e) => {
                  setRawMediaDays(Number(e.target.value));
                  if (retentionErrors.rawMedia) {
                    setRetentionErrors((prev) => ({ ...prev, rawMedia: undefined }));
                  }
                }}
                {...getFieldErrorProps("rawMediaDays-error", retentionErrors.rawMedia)}
              />
              <FieldError id="rawMediaDays-error" message={retentionErrors.rawMedia} />
            </div>
            <div className="field">
              <label htmlFor="draftsDays">Unverified Drafts Retention (days)</label>
              <input
                id="draftsDays"
                className="num-tabular"
                type="number"
                min={1}
                value={draftsDays}
                onChange={(e) => {
                  setDraftsDays(Number(e.target.value));
                  if (retentionErrors.drafts) {
                    setRetentionErrors((prev) => ({ ...prev, drafts: undefined }));
                  }
                }}
                {...getFieldErrorProps("draftsDays-error", retentionErrors.drafts)}
              />
              <FieldError id="draftsDays-error" message={retentionErrors.drafts} />
            </div>
            <div className="field">
              <label htmlFor="transcriptsDays">Transcripts Retention (days)</label>
              <input
                id="transcriptsDays"
                className="num-tabular"
                type="number"
                min={1}
                value={transcriptsDays}
                onChange={(e) => {
                  setTranscriptsDays(Number(e.target.value));
                  if (retentionErrors.transcripts) {
                    setRetentionErrors((prev) => ({ ...prev, transcripts: undefined }));
                  }
                }}
                {...getFieldErrorProps("transcriptsDays-error", retentionErrors.transcripts)}
              />
              <FieldError id="transcriptsDays-error" message={retentionErrors.transcripts} />
            </div>
            <div className="btn-row">
              <button
                type="button"
                className="btn"
                disabled={isOffline}
                aria-disabled={isOffline || isActionPending("update-retention")}
                aria-busy={isActionPending("update-retention")}
                onClick={handleUpdateRetention}
              >
                {isActionPending("update-retention") ? "Saving..." : "Save Retention Policy"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isOffline}
                aria-disabled={isOffline || isActionPending("place-legal-hold")}
                aria-busy={isActionPending("place-legal-hold")}
                onClick={(e) => requestPlaceLegalHold(e.currentTarget)}
              >
                {isActionPending("place-legal-hold")
                  ? "Placing Hold..."
                  : "Place Dispute Legal Hold"}
              </button>
            </div>
            {isOffline && (
              <p className="offline-inline-notice">
                Not sent while offline. Reconnect to update Ops controls.
              </p>
            )}

            <h3>Region / Category / Channel Feature Flags</h3>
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
            <h2>Counsel Signoffs &amp; Partner DPA Register</h2>
            {(snapshot?.approvals ?? []).map((a) => (
              <div key={a.approval_id} className="list-item">
                <strong>{a.gate_key}</strong>{" "}
                <StatusBadge status={a.status} />
                <div className="muted">
                  Ref: {a.document_ref} | Approver: {a.approver_name}
                </div>
              </div>
            ))}

            <h3>Vendor &amp; Partner DPAs</h3>
            {partners.map((p) => {
              const partnerTitle = `${p.partner_name} (${p.kind})`;
              const isRevoking = isActionPending(`revoke-${p.partner_id}`);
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
                            label: isRevoking
                              ? "Revoking..."
                              : "Revoke Partner Immediately",
                            variant: "danger",
                            disabled: isOffline || isRevoking,
                            onClick: (e) => requestRevokePartner(p, e.currentTarget),
                          },
                        ]
                      : []
                  }
                />
              );
            })}

            <h3>Recent Compliance Audit Events ({audit.length})</h3>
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
