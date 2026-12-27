"use client";

import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";
import { useCallback, useEffect, useState } from "react";
import { EntityActionCard } from "@/components/EntityActionCard";
import {
  ConfirmActionDialog,
  type ConfirmActionDetail,
} from "@/components/ConfirmActionDialog";
import { ConsentGate } from "@/components/ConsentGate";
import { BookingReceiptCard, GrievanceConfirmationCard, type BookingReceiptData, type GrievanceConfirmationData } from "@/components/FarmerResponseCards";
import { formatInrFromPaise } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { TrustBanner } from "@/components/TrustBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import {
  apiFetch,
  requestJson,
  type CrewProfile,
} from "@/lib/api";

interface PendingConfirmation {
  title: string;
  description: string;
  details: ConfirmActionDetail[];
  confirmLabel: string;
  variant: "danger" | "primary";
  triggerEl: HTMLElement | null;
  execute: () => Promise<void>;
}

export default function FarmerHomePage() {
  const { locale, t } = useLocale();
  const [crews, setCrews] = useState<CrewProfile[]>([]);
  const { status, error, announceStatus, announceError } =
    useFeedbackAnnouncer();
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  // Consent checkboxes default to unchecked per PRD §14.2
  const [dpdpAck, setDpdpAck] = useState(false);
  const [labourAck, setLabourAck] = useState(false);
  const [consentErrors, setConsentErrors] = useState<{
    dpdp?: string;
    labour?: string;
  }>({});
  const [workersCount, setWorkersCount] = useState(4);
  const [grievanceText, setGrievanceText] = useState("");
  const [grievanceOutcome, setGrievanceOutcome] = useState<GrievanceConfirmationData | null>(null);
  const [dispatchOutcome, setDispatchOutcome] = useState<BookingReceiptData | null>(null);

  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  const [loading, setLoading] = useState(true);
  const loadCrews = useCallback(async () => {
    setLoading(true);
    try {
      const crewRes = await apiFetch("/api/v1/labour/crews");
      if (crewRes.ok) {
        setCrews((await crewRes.json()) as CrewProfile[]);
      }
      reportApiSuccess();
    } catch {
      reportApiFailure();
    } finally {
      setLoading(false);
    }
  }, [reportApiSuccess, reportApiFailure]);

  useEffect(() => {
    void loadCrews();
    const retry = () => void loadCrews();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [loadCrews]);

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
    setDispatchOutcome(null);
    if (isOffline) {
      setDispatchOutcome({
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

      setDispatchOutcome({
        kind: "booking",
        status: dispatchRes.data.status ?? "AWAITING_PROVIDER_ACCEPTANCE",
        crewName: crew.crew_name,
        workersAllocated: allocated,
        wagePaisePerWorker: perWorkerPaise,
        totalWagePaise: totalPaise,
      });
      announceStatus(t.labour.bookingSentBanner(crew.crew_name));
      await loadCrews();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  async function handleSubmitGrievance() {
    const summaryText = grievanceText.trim() || t.labour.grievanceDefaultSummary;
    setGrievanceOutcome(null);
    if (isOffline) {
      setGrievanceOutcome({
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
        reporter_role: "FARMER",
        crew_id: crews[0]?.crew_id ?? null,
        summary: summaryText,
      });
      if (!ok || !data) {
        announceError(t.labour.grievanceFailed);
        return;
      }
      setGrievanceText("");
      setGrievanceOutcome({
        kind: "grievance",
        status: data.status ?? "OPEN_ANTI_RETALIATION",
        grievanceId: data.grievance_id,
        summary: data.summary ?? summaryText,
        antiRetaliationProtected: data.anti_retaliation_protected ?? true,
      });
      announceStatus(t.labour.grievanceSentBanner);
      await loadCrews();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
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

  return (
    <>
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div className="btn-row">
          <TrustBanner tone="warning" message={t.offline.banner} />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadCrews()}
          >
            {t.offline.retryButton}
          </button>
        </div>
      )}
      <div className="grid">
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
          {loading ? <ListSkeleton label={t.labour.bookCardTitle} /> : crews.length === 0 && (
            <EmptyListState message={isOffline ? t.labour.noCrewsOffline : t.labour.noCrewsEmpty}
              retryLabel={t.offline.retryButton} onRetry={() => void loadCrews()} />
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
          {dispatchOutcome && (
            <div role="region" aria-labelledby="booking-result-heading">
              <h3 id="booking-result-heading">{t.labour.receiptSectionTitle}</h3>
              <BookingReceiptCard data={dispatchOutcome} locale={locale} />
            </div>
          )}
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
          {grievanceOutcome && (
            <div role="region" aria-labelledby="grievance-result-heading">
              <h3 id="grievance-result-heading">{t.labour.grievanceReceiptTitle}</h3>
              <GrievanceConfirmationCard data={grievanceOutcome} locale={locale} />
            </div>
          )}
        </div>
      </div>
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
    </>
  );
}
