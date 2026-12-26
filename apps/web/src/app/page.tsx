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
import { LanguageToggle } from "@/components/LanguageToggle";
import {
  BookingReceiptCard,
  FinanceEstimateCard,
  GrievanceConfirmationCard,
  LoanAvailabilityCard,
  ManualHandoffCard,
  PrivacyOutcomeCard,
  type FarmWorkOutcome,
  type FinanceOutcome,
  type PrivacyOutcome,
} from "@/components/FarmerResponseCards";
import { StatusBadge } from "@/components/StatusBadge";
import { TrustBanner } from "@/components/TrustBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { LiveFeedbackRegion, useFeedbackAnnouncer } from "@/components/LiveFeedback";
import {
  DEFAULT_LOCALE,
  formatConsentPurpose,
  formatInr,
  formatInrFromPaise,
  formatStatusLabel,
  getMessages,
  type SupportedLocale,
} from "@/lib/i18n";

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
  const [locale, setLocale] = useState<SupportedLocale>(DEFAULT_LOCALE);
  const [tab, setTab] = useState<TabKey>("labour");
  const [snapshot, setSnapshot] = useState<ComplianceSnapshot | null>(null);
  const [crews, setCrews] = useState<CrewProfile[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [checklist, setChecklist] = useState<ChecklistResponse | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const { status, error, announceStatus, announceError } = useFeedbackAnnouncer();
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  // Farmer booking & grievance state (both consent checkboxes always start unchecked)
  const [dpdpAck, setDpdpAck] = useState(false);
  const [labourAck, setLabourAck] = useState(false);
  const [consentErrors, setConsentErrors] = useState<{
    dpdp?: string;
    labour?: string;
  }>({});
  const [workersCount, setWorkersCount] = useState(4);
  const [grievanceText, setGrievanceText] = useState("");
  const [farmOutcome, setFarmOutcome] = useState<FarmWorkOutcome | null>(null);

  // Finance fallback state
  const [commodity, setCommodity] = useState("WHEAT");
  const [declaredValueInr, setDeclaredValueInr] = useState(50000);
  const [ltvPercent, setLtvPercent] = useState(65);
  const [receiptRef, setReceiptRef] = useState("WDRA-MH-2026-001");
  const [financeOutcome, setFinanceOutcome] = useState<FinanceOutcome | null>(null);

  // Privacy rights output
  const [privacyOutcome, setPrivacyOutcome] = useState<PrivacyOutcome | null>(null);

  // Ops retention inputs
  const [rawMediaDays, setRawMediaDays] = useState(30);
  const [draftsDays, setDraftsDays] = useState(30);
  const [transcriptsDays, setTranscriptsDays] = useState(180);

  const t = useMemo(() => getMessages(locale), [locale]);

  const pilotTabs = useMemo<readonly ComplianceTabItem<TabKey>[]>(
    () => [
      { id: "labour", label: t.tabs.labour },
      { id: "finance", label: t.tabs.finance },
      { id: "privacy", label: t.tabs.privacy },
      { id: "ops", label: t.tabs.ops },
    ],
    [t]
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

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

  const safeWorkersCount = Number.isFinite(workersCount) && workersCount >= 1 ? workersCount : 1;
  const bothConsentsChecked = dpdpAck && labourAck;

  function requestBookCrew(crew: CrewProfile, triggerEl: HTMLElement | null) {
    if (!dpdpAck || !labourAck) {
      return;
    }
    setConsentErrors({});
    const perWorkerWage = formatInrFromPaise(crew.wage_paise, locale);
    const totalDailyWage = formatInrFromPaise(crew.wage_paise * safeWorkersCount, locale);
    setPendingConfirmation({
      title: t.labour.confirmBookingTitle,
      description: t.labour.confirmBookingDesc,
      details: [
        { label: t.labour.receiptLabels.crew, value: `${crew.crew_name} (${crew.region})` },
        {
          label: t.labour.receiptLabels.workersAndWage,
          value: t.labour.receiptLabels.workersAndWageValue(safeWorkersCount, perWorkerWage),
        },
        {
          label: t.labour.receiptLabels.estimatedTotal,
          value: totalDailyWage,
        },
        {
          label: t.labour.receiptLabels.privacy,
          value: t.labour.receiptLabels.privacyValue,
        },
      ],
      confirmLabel: t.labour.confirmBookingAction,
      variant: "primary",
      triggerEl,
      execute: () => handleBookCrew(crew),
    });
  }

  async function handleBookCrew(crew: CrewProfile) {
    if (isOffline) {
      setFarmOutcome({
        kind: "booking",
        status: "DRAFT_NOT_SENT",
        crewName: crew.crew_name,
        workersAllocated: safeWorkersCount,
        wagePaisePerWorker: crew.wage_paise,
        totalWagePaise: crew.wage_paise * safeWorkersCount,
        offlineDraft: true,
      });
      announceError(t.offline.draftNotSent);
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
        announceError(t.labour.consentFailed);
        return;
      }

      const dispatchRes = await requestJson<{
        detail?: string;
        status?: string;
        workers_allocated?: number;
        wage_paise_per_worker?: number;
        total_wage_paise?: number;
      }>("/api/v1/labour/dispatch", {
        farmer_id: PILOT_FARMER_ID,
        crew_id: crew.crew_id,
        region: crew.region,
        channel: "PWA",
        workers_requested: safeWorkersCount,
        consent_id: consentRes.data.consent_id,
        labour_disclaimer_acknowledged: labourAck,
        continuous_location_surveillance: false,
      });
      if (!dispatchRes.ok || !dispatchRes.data) {
        announceError(t.labour.bookingFailed);
        return;
      }
      const allocated = dispatchRes.data.workers_allocated ?? safeWorkersCount;
      const perWorkerPaise = dispatchRes.data.wage_paise_per_worker ?? crew.wage_paise;
      const totalPaise = dispatchRes.data.total_wage_paise ?? perWorkerPaise * allocated;

      setFarmOutcome({
        kind: "booking",
        status: dispatchRes.data.status ?? "AWAITING_PROVIDER_ACCEPTANCE",
        crewName: crew.crew_name,
        workersAllocated: allocated,
        wagePaisePerWorker: perWorkerPaise,
        totalWagePaise: totalPaise,
      });
      announceStatus(t.labour.bookingSentBanner(crew.crew_name));
      await loadAll();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  async function handleSubmitGrievance() {
    const summaryText = grievanceText.trim() || t.labour.grievanceDefaultSummary;
    if (isOffline) {
      setFarmOutcome({
        kind: "grievance",
        status: "DRAFT_NOT_SENT",
        summary: summaryText,
        antiRetaliationProtected: true,
        offlineDraft: true,
      });
      announceError(t.offline.draftNotSent);
      return;
    }
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        status?: string;
        grievance_id?: string;
        anti_retaliation_protected?: boolean;
        summary?: string;
      }>("/api/v1/labour/grievances", {
        reporter_id: PILOT_FARMER_ID,
        reporter_role: "FARMER",
        crew_id: crews[0]?.crew_id ?? null,
        summary: summaryText,
      });
      if (!ok || !data) {
        announceError(t.labour.grievanceFailed);
        return;
      }
      setGrievanceText("");
      setFarmOutcome({
        kind: "grievance",
        status: data.status ?? "OPEN_ANTI_RETALIATION",
        grievanceId: data.grievance_id,
        summary: data.summary ?? summaryText,
        antiRetaliationProtected: data.anti_retaliation_protected ?? true,
      });
      announceStatus(t.labour.grievanceSentBanner);
      await loadAll();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  async function handleHypotheticalCalc() {
    setFinanceOutcome(null);
    const declaredPaise = Math.max(0, Number.isFinite(declaredValueInr) ? declaredValueInr : 0) * 100;
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        commodity?: string;
        declared_value_paise?: number;
        indicative_principal_paise?: number;
        indicative_loan_paise?: number;
        indicative_interest_paise?: number;
        indicative_total_repayable_paise?: number;
        tenure_days?: number;
        is_live_offer?: boolean;
      }>("/api/v1/finance/hypothetical-estimate", {
        commodity,
        declared_value_paise: declaredPaise,
        indicative_ltv_percent: ltvPercent,
        indicative_annual_rate_bps: 950,
        tenure_days: 180,
      });
      if (!ok || !data) {
        announceError(t.finance.estimateFailed);
        return;
      }
      const principalPaise =
        data.indicative_principal_paise ??
        data.indicative_loan_paise ??
        Math.round((declaredPaise * ltvPercent) / 100);
      setFinanceOutcome({
        kind: "estimate",
        commodity: data.commodity ?? commodity,
        declaredValuePaise: data.declared_value_paise ?? declaredPaise,
        indicativePrincipalPaise: principalPaise,
        indicativeInterestPaise: data.indicative_interest_paise,
        indicativeTotalRepayablePaise: data.indicative_total_repayable_paise,
        tenureDays: data.tenure_days ?? 180,
        isLiveOffer: Boolean(data.is_live_offer),
      });
      announceStatus(t.finance.estimateSuccessBanner(data.commodity ?? commodity));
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
        subject_id: PILOT_FARMER_ID,
        warehouse_receipt_ref: receiptRef,
        commodity,
        notes: "Self-directed branch visit; no credentials shared.",
      });
      if (!ok || !data) {
        announceError(t.finance.handoffFailed);
        return;
      }
      setFinanceOutcome({
        kind: "handoff",
        status: data.submission_status ?? data.status ?? "NOT_SUBMITTED",
        handoffId: data.handoff_id ?? data.receipt_id,
        commodity: data.commodity ?? commodity,
        warehouseReceiptRef: data.warehouse_receipt_ref ?? receiptRef,
        outboundReferralSent: Boolean(data.outbound_referral_sent),
      });
      announceStatus(t.finance.handoffSuccessBanner);
      await loadAll();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  async function handleTestBlockedLiveReferral() {
    try {
      const { ok, status: httpStatus } = await requestJson<{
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
      setFinanceOutcome({
        kind: "loan_status",
        blocked: !ok || httpStatus === 403,
      });
      if (!ok) {
        announceError(t.finance.loanBlockedBanner);
      } else {
        announceStatus(t.finance.loanCheckedBanner);
      }
      await loadAll();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  async function handleWithdrawConsent(consent: ConsentRecord) {
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        consent?: { consent_id?: string; recipient?: string };
        future_sharing_blocked?: boolean;
        active_legal_holds?: unknown[];
      }>(`/api/v1/consents/${consent.consent_id}/withdraw`, {
        actor_id: PILOT_FARMER_ID,
        reason: "Farmer withdrew consent from PWA",
      });
      if (!ok || !data) {
        announceError(t.privacy.withdrawFailed);
        return;
      }
      setPrivacyOutcome({
        kind: "withdrawal",
        consentId: data.consent?.consent_id ?? consent.consent_id,
        recipient: data.consent?.recipient ?? consent.recipient,
        futureSharingBlocked: data.future_sharing_blocked ?? true,
        legalHoldsCount: data.active_legal_holds?.length ?? 0,
      });
      announceStatus(t.privacy.withdrawSuccessBanner);
      await loadAll();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  async function handleRequestDeletion() {
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        rights_case_id?: string;
        deletion_id?: string;
        purged_object_storage_ids?: unknown[];
        purged_search_index_ids?: unknown[];
        purged_cache_ids?: unknown[];
        preserved_under_legal_hold_ids?: unknown[];
      }>("/api/v1/privacy/deletions", {
        subject_id: PILOT_FARMER_ID,
        actor_id: PILOT_FARMER_ID,
        reason: "Delete eligible voice recordings and drafts",
      });
      if (!ok || !data) {
        announceError(t.privacy.deleteFailed);
        return;
      }
      const purgedTotal =
        (data.purged_object_storage_ids?.length ?? 0) +
        (data.purged_search_index_ids?.length ?? 0) +
        (data.purged_cache_ids?.length ?? 0);
      setPrivacyOutcome({
        kind: "deletion",
        rightsCaseId: data.rights_case_id ?? data.deletion_id,
        purgedCount: purgedTotal,
        preservedUnderLegalHoldCount: data.preserved_under_legal_hold_ids?.length ?? 0,
      });
      announceStatus(t.privacy.deleteSuccessBanner);
      await loadAll();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  function requestWithdrawConsent(
    consent: ConsentRecord,
    triggerEl: HTMLElement | null
  ) {
    setPendingConfirmation({
      title: t.privacy.confirmWithdrawTitle,
      description: t.privacy.confirmWithdrawDesc,
      details: [
        {
          label: t.privacy.detailPurpose,
          value: formatConsentPurpose(consent.purpose, locale),
        },
        { label: t.privacy.detailSharedWith, value: consent.recipient },
      ],
      confirmLabel: t.privacy.confirmWithdrawAction,
      variant: "danger",
      triggerEl,
      execute: () => handleWithdrawConsent(consent),
    });
  }

  function requestDeletion(triggerEl: HTMLElement | null) {
    const policy = snapshot?.retention_policy;
    setPendingConfirmation({
      title: t.privacy.confirmDeleteTitle,
      description: t.privacy.confirmDeleteDesc,
      details: [
        { label: t.privacy.detailScope, value: t.privacy.detailScopeValue },
        {
          label: t.privacy.detailRetention,
          value: t.privacy.retentionSummary(
            policy?.raw_media_days ?? 30,
            policy?.unverified_drafts_days ?? 30,
            policy?.transcripts_days ?? 180
          ),
        },
      ],
      confirmLabel: t.privacy.confirmDeleteAction,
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
        consents?: unknown[];
        artifacts?: unknown[];
        records?: number;
        active_legal_holds?: unknown[];
      }>("/api/v1/privacy/export", {
        subject_id: PILOT_FARMER_ID,
        actor_id: PILOT_FARMER_ID,
      });
      if (!ok || !data) {
        announceError(t.privacy.exportFailed);
        return;
      }
      setPrivacyOutcome({
        kind: "export",
        exportId: data.export_id,
        consentsCount: data.consents?.length ?? consents.length,
        artifactsCount: data.artifacts?.length ?? data.records ?? 0,
        legalHoldsCount: data.active_legal_holds?.length ?? 0,
      });
      announceStatus(t.privacy.exportSuccessBanner);
      await loadAll();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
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
      announceError(t.offline.connectionError);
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
      announceError(t.offline.connectionError);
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
      announceError(t.offline.connectionError);
    }
  }

  const tenant = snapshot?.tenant;
  const headerTitle =
    locale === "en-IN"
      ? tenant?.tenant_brand_name ?? t.header.defaultTitle
      : t.header.defaultTitle;

  const primaryCrew = crews[0];
  const labourCheckboxLabel = primaryCrew
    ? t.labour.labourCheckboxWithWage(formatInrFromPaise(primaryCrew.wage_paise, locale))
    : t.labour.labourCheckboxFallback;
  const quoteSummaryBody = primaryCrew
    ? t.labour.quoteSummaryBody(
        safeWorkersCount,
        formatInrFromPaise(primaryCrew.wage_paise * safeWorkersCount, locale)
      )
    : undefined;

  const crewTitleCounts = new Map<string, number>();
  for (const crew of crews) {
    crewTitleCounts.set(crew.crew_name, (crewTitleCounts.get(crew.crew_name) ?? 0) + 1);
  }

  const consentTitleCounts = new Map<string, number>();
  for (const consent of consents) {
    const title = `${formatConsentPurpose(consent.purpose, locale)} — ${consent.recipient}`;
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
            <h1 className="brand-title">{headerTitle}</h1>
            <div className="brand-meta">{t.header.subtitle}</div>
          </div>
          <LanguageToggle
            locale={locale}
            onChange={setLocale}
            ariaLabel={t.header.languageSwitcherLabel}
          />
        </div>
      }
      aboveMain={
        <ComplianceTabs
          tabs={pilotTabs}
          activeTab={tab}
          onChange={setTab}
          ariaLabel={t.tabs.ariaLabel}
        />
      }
    >
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div className="btn-row">
          <TrustBanner tone="warning" message={t.offline.banner} />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadAll()}
          >
            {t.offline.retryButton}
          </button>
        </div>
      )}

      {tab === "labour" && (
        <ComplianceTabPanel id="labour" className="grid">
          <div className="card">
            <h2>{t.labour.bookCardTitle}</h2>
            <ConsentGate
              dpdpAck={dpdpAck}
              labourAck={labourAck}
              errors={consentErrors}
              legend={t.labour.consentLegend}
              dpdpLabel={t.labour.dpdpCheckbox}
              labourLabel={labourCheckboxLabel}
              helperChecked={t.labour.consentHelperChecked}
              helperUnchecked={t.labour.consentHelperUnchecked}
              quoteSummaryTitle={t.labour.quoteSummaryTitle}
              quoteSummaryBody={quoteSummaryBody}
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
                {isOffline ? t.labour.noCrewsOffline : t.labour.noCrewsEmpty}
              </p>
            )}
            {crews.map((crew) => {
              const perWorker = formatInrFromPaise(crew.wage_paise, locale);
              const total = formatInrFromPaise(crew.wage_paise * safeWorkersCount, locale);
              return (
                <div key={crew.crew_id}>
                  <EntityActionCard
                    title={crew.crew_name}
                    headingLevel="h3"
                    disambiguator={
                      (crewTitleCounts.get(crew.crew_name) ?? 0) > 1
                        ? crew.crew_id
                        : undefined
                    }
                    metadata={
                      <span className="num-tabular">
                        {t.labour.crewMeta(crew.region, crew.capacity, perWorker, total)}
                      </span>
                    }
                    actions={[
                      {
                        label: t.labour.bookButton,
                        disabled: isOffline || !bothConsentsChecked,
                        onClick: (e) => requestBookCrew(crew, e.currentTarget),
                      },
                    ]}
                  />
                  {!bothConsentsChecked && (
                    <p className="crew-helper-text">{t.labour.checkBoxesHelper}</p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="card">
            <h2>{t.labour.grievanceCardTitle}</h2>
            <p className="muted">{t.labour.grievanceCardDesc}</p>
            <div className="field">
              <label htmlFor="grievanceText">{t.labour.grievanceLabel}</label>
              <textarea
                id="grievanceText"
                rows={3}
                placeholder={t.labour.grievancePlaceholder}
                value={grievanceText}
                onChange={(e) => setGrievanceText(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isOffline}
              onClick={handleSubmitGrievance}
            >
              {t.labour.grievanceSubmit}
            </button>
            {farmOutcome && (
              <div role="region" aria-labelledby="booking-result-heading">
                <h3 id="booking-result-heading">
                  {farmOutcome.kind === "booking"
                    ? t.labour.receiptSectionTitle
                    : t.labour.grievanceReceiptTitle}
                </h3>
                {farmOutcome.kind === "booking" ? (
                  <BookingReceiptCard data={farmOutcome} locale={locale} />
                ) : (
                  <GrievanceConfirmationCard data={farmOutcome} locale={locale} />
                )}
              </div>
            )}
          </div>
        </ComplianceTabPanel>
      )}

      {tab === "finance" && (
        <ComplianceTabPanel id="finance" className="grid">
          <div className="card">
            <h2>{t.finance.fallbackTitle}</h2>
            <div className="banner banner-danger">
              <strong>{t.finance.fallbackNoticeTitle}</strong> {t.finance.fallbackNoticeBody}
            </div>
            <h3>{t.finance.checklistHeading}</h3>
            <ul>
              {(checklist?.educational_checklist ?? []).map((item, idx) => (
                <li key={idx} className="muted">
                  {item}
                </li>
              ))}
            </ul>
            <h3>{t.finance.rightsHeading}</h3>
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
                className="btn btn-secondary"
                disabled={isOffline}
                onClick={handleTestBlockedLiveReferral}
              >
                {t.finance.checkLoanStatusButton}
              </button>
            </div>
          </div>

          <div className="card">
            <h2>{t.finance.estimateCardTitle}</h2>
            <div className="banner banner-warning">
              <strong>{t.finance.estimateNoticeTitle}</strong> {t.finance.estimateNoticeBody}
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
                <span className="num-tabular">{formatInr(declaredValueInr, locale)}</span>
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
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isOffline}
                onClick={handleHypotheticalCalc}
              >
                {t.finance.calculateButton}
              </button>
              <button
                type="button"
                className="btn"
                disabled={isOffline}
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
        </ComplianceTabPanel>
      )}

      {tab === "privacy" && (
        <ComplianceTabPanel id="privacy" className="grid">
          <div className="card">
            <h2>{t.privacy.cardTitle}</h2>
            <p className="muted">
              {t.privacy.retentionSummary(
                snapshot?.retention_policy.raw_media_days ?? 30,
                snapshot?.retention_policy.unverified_drafts_days ?? 30,
                snapshot?.retention_policy.transcripts_days ?? 180
              )}
            </p>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isOffline}
                onClick={handleExportData}
              >
                {t.privacy.exportButton}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={isOffline}
                onClick={(e) => requestDeletion(e.currentTarget)}
              >
                {t.privacy.deleteButton}
              </button>
            </div>
            <h3>{t.privacy.activePermissionsHeading}</h3>
            {consents.length === 0 && (
              <p className="muted">{t.privacy.noPermissionsYet}</p>
            )}
            {consents.map((c) => {
              const purposeLabel = formatConsentPurpose(c.purpose, locale);
              const consentTitle = `${purposeLabel} — ${c.recipient}`;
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
                      {t.privacy.statusLabel}:{" "}
                      <StatusBadge
                        status={c.status}
                        label={formatStatusLabel(c.status, locale)}
                      />
                    </>
                  }
                  actions={
                    c.status === "ACTIVE"
                      ? [
                          {
                            label: t.privacy.withdrawButton,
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
            <h2 id="privacy-output-heading">{t.privacy.outputHeading}</h2>
            <p className="muted">{t.privacy.outputDesc}</p>
            {privacyOutcome ? (
              <PrivacyOutcomeCard data={privacyOutcome} locale={locale} />
            ) : (
              <div className="receipt-card">
                <div className="summary-header">
                  <h3 className="summary-title">{t.privacy.emptyOutputTitle}</h3>
                  <StatusBadge
                    status="PENDING"
                    label={formatStatusLabel("PENDING", locale)}
                    tone="warn"
                  />
                </div>
                <p className="muted">{t.privacy.emptyOutputMessage}</p>
              </div>
            )}
          </div>
        </ComplianceTabPanel>
      )}

      {tab === "ops" && (
        <ComplianceTabPanel id="ops" className="grid">
          <div className="card">
            <h2>DPDP Retention Policy &amp; Legal Holds (No Redeploy)</h2>
            <div className="banner banner-ok">
              <strong>Pilot Tenant:</strong>{" "}
              {tenant?.allowed_domain ?? "pilot.khed-fpo.internal"} | Public Store Listing:{" "}
              {tenant?.public_store_listing_enabled
                ? "Enabled"
                : "Disabled (Pending Trademark Clearance)"}
            </div>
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
              <button
                type="button"
                className="btn"
                disabled={isOffline}
                onClick={handleUpdateRetention}
              >
                Save Retention Policy
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isOffline}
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
                <StatusBadge status={flag.enabled ? "ENABLED" : "HARD-CLOSED"} />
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

            {snapshot && (
              <details className="summary-details">
                <summary>Inspect Compliance Snapshot JSON (Ops Only)</summary>
                <pre className="mono">{JSON.stringify(snapshot, null, 2)}</pre>
              </details>
            )}
          </div>
        </ComplianceTabPanel>
      )}
      <ConfirmActionDialog
        open={pendingConfirmation !== null}
        title={pendingConfirmation?.title ?? ""}
        description={pendingConfirmation?.description ?? ""}
        details={pendingConfirmation?.details}
        confirmLabel={pendingConfirmation?.confirmLabel ?? t.labour.confirmBookingAction}
        cancelLabel={t.dialog.cancel}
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
