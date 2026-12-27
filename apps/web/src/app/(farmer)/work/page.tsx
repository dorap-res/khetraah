"use client";

import { useSearchParams } from "next/navigation";
import { CrewDesk, useCrewDesk } from "@/components/CrewDesk";
import { CrewEstimate } from "@/components/CrewEstimate";
import { workDay, dateLabel, remaining } from "@/lib/crewPlan";
import { FieldError, getFieldErrorProps } from "@/components/FieldError";
import { generateIdempotencyKey } from "@/lib/apiClient";
import { usePilotMutation } from "@/hooks/usePilotMutation";

import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";
import { useCallback, useEffect, useRef, useState } from "react";
import { EntityActionCard } from "@/components/EntityActionCard";
import {
  ConfirmActionDialog,
  type ConfirmActionDetail,
} from "@/components/ConfirmActionDialog";
import { ConsentGate } from "@/components/ConsentGate";
import {
  BookingReceiptCard,
  GrievanceConfirmationCard,
  type BookingReceiptData,
  type GrievanceConfirmationData,
} from "@/components/FarmerResponseCards";
import { formatInrFromPaise } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import { apiFetch, type CrewProfile } from "@/lib/api";

interface PendingConfirmation {
  title: string;
  description: string;
  details: ConfirmActionDetail[];
  confirmLabel: string;
  variant: "danger" | "primary";
  triggerEl: HTMLElement | null;
  execute: () => Promise<void>;
}

export default function FarmWorkPage() {
  const { requestJson, busy } = usePilotMutation();
  const { locale, t, settings, ui } = useLocale();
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
  // A dispatch retry must reuse the original consent as well as the dispatch.
  const bookingAttempt = useRef<{
    signature: string;
    consent: string;
    dispatch: string;
  } | null>(null);
  const [workersError, setWorkersError] = useState<string | null>(null);
  const [grievanceError, setGrievanceError] = useState<string | null>(null);
  const params = useSearchParams();
  const suggested = Number(params.get("workers"));
  const [workersCount, setWorkersCount] = useState(
    Number.isInteger(suggested) && suggested > 0 && suggested <= 999
      ? suggested
      : 1,
  );
  const [day, setDay] = useState(() =>
    params.get("day") === workDay() ? workDay() : workDay(1),
  );
  const desk = useCrewDesk();
  const dateValid = day >= workDay() && day <= workDay(29);
  const dayInput = useRef<HTMLInputElement>(null);
  function changeDay(next: string) {
    setDispatchOutcome(null);
    setDay(next);
    setDpdpAck(false);
    setLabourAck(false);
    setWorkersError(null);
  }
  function changeCount(count: number) {
    setDispatchOutcome(null);
    setWorkersCount(count);
    setWorkersError(null);
  }
  const [selected, select] = useState("");
  const [grievanceText, setGrievanceText] = useState("");
  const [grievanceOutcome, setGrievanceOutcome] =
    useState<GrievanceConfirmationData | null>(null);
  const [lastDispatch, setLastDispatch] = useState<string>();
  const [dispatchOutcome, setDispatchOutcome] =
    useState<BookingReceiptData | null>(null);

  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  const [loading, setLoading] = useState(true);
  const loadCrews = useCallback(async () => {
    setLoading(true);
    try {
      const crewRes = await apiFetch("/api/v1/labour/crews");
      if (!crewRes.ok) throw new Error();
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

  const safeWorkersCount =
    Number.isFinite(workersCount) && workersCount >= 1 ? workersCount : 1;
  const bothConsentsChecked = dpdpAck && labourAck;

  function requestBookCrew(crew: CrewProfile, triggerEl: HTMLElement | null) {
    if (!dpdpAck || !labourAck || !dateValid) {
      return;
    }
    if (
      !Number.isInteger(workersCount) ||
      workersCount < 1 ||
      workersCount > remaining(crew, day)
    ) {
      const message = remaining(crew, day)
        ? t.labour.workerLimit(remaining(crew, day))
        : ui.tooFew;
      setWorkersError(message);
      announceError(message);
      return;
    }
    setWorkersError(null);
    setConsentErrors({});
    const perWorkerWage = formatInrFromPaise(crew.wage_paise, locale);
    const totalDailyWage = formatInrFromPaise(
      crew.wage_paise * safeWorkersCount,
      locale,
    );
    setPendingConfirmation({
      title: t.labour.confirmBookingTitle,
      description: t.labour.confirmBookingDesc,
      details: [
        { label: ui.workDate, value: dateLabel(day, locale) },
        {
          label: t.labour.receiptLabels.crew,
          value: `${crew.crew_name} (${crew.region})`,
        },
        {
          label: t.labour.receiptLabels.workersAndWage,
          value: t.labour.receiptLabels.workersAndWageValue(
            safeWorkersCount,
            perWorkerWage,
          ),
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
      const signature = JSON.stringify([
        crew.crew_id,
        day,
        crew.wage_paise,
        safeWorkersCount,
        locale,
      ]);
      if (bookingAttempt.current?.signature !== signature) {
        bookingAttempt.current = {
          signature,
          consent: generateIdempotencyKey(),
          dispatch: generateIdempotencyKey(),
        };
      }
      const attempt = bookingAttempt.current;
      const consentRes = await requestJson<{
        consent_id?: string;
        detail?: string;
      }>(
        "/api/v1/consents",
        {
          ...settings.booking_consent,
          recipient: crew.crew_name,
          locale,
        },
        { retryKey: attempt.consent },
      );
      if (!consentRes.ok || !consentRes.data?.consent_id) {
        if (consentRes.status < 500) bookingAttempt.current = null;
        announceError(t.labour.consentFailed);
        return;
      }

      const dispatchRes = await requestJson<{
        detail?: string;
        status?: string;
        dispatch_id?: string;
        workers_allocated?: number;
        wage_paise_per_worker?: number;
        total_wage_paise?: number;
      }>(
        "/api/v1/labour/dispatch",
        {
          crew_id: crew.crew_id,
          work_date: day,
          quoted_wage_paise: crew.wage_paise,
          region: crew.region,
          channel: "PWA",
          workers_requested: safeWorkersCount,
          consent_id: consentRes.data.consent_id,
          labour_disclaimer_acknowledged: labourAck,
          continuous_location_surveillance: false,
        },
        { retryKey: attempt.dispatch },
      );
      if (dispatchRes.status < 500) bookingAttempt.current = null;
      if (
        !dispatchRes.ok ||
        !dispatchRes.data?.status ||
        dispatchRes.data.workers_allocated == null ||
        dispatchRes.data.wage_paise_per_worker == null ||
        dispatchRes.data.total_wage_paise == null
      ) {
        announceError(t.labour.bookingFailed);
        void desk.refresh();
        void loadCrews();
        return;
      }
      setLastDispatch(dispatchRes.data.dispatch_id);
      setDispatchOutcome({
        kind: "booking",
        status: dispatchRes.data.status,
        crewName: crew.crew_name,
        workersAllocated: dispatchRes.data.workers_allocated,
        wagePaisePerWorker: dispatchRes.data.wage_paise_per_worker,
        totalWagePaise: dispatchRes.data.total_wage_paise,
      });
      announceStatus(t.labour.bookingSentBanner(crew.crew_name));
      setDpdpAck(false);
      setLabourAck(false);
      void desk.refresh();
      await loadCrews();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  async function handleSubmitGrievance() {
    const summaryText = grievanceText.trim();
    if (!summaryText) {
      setGrievanceError(t.labour.grievanceRequired);
      announceError(t.labour.grievanceRequired);
      return;
    }
    setGrievanceError(null);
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
        crew_id: primaryCrew?.crew_id ?? null,
        summary: summaryText,
      });
      if (!ok || !data?.status || data.anti_retaliation_protected == null) {
        announceError(t.labour.grievanceFailed);
        return;
      }
      setGrievanceText("");
      setGrievanceOutcome({
        kind: "grievance",
        status: data.status,
        grievanceId: data.grievance_id,
        summary: data.summary ?? summaryText,
        antiRetaliationProtected: data.anti_retaliation_protected,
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

  const primaryCrew = crews.find((c) => c.crew_id === selected) ?? crews[0];
  const updated = desk.tickets.find(
    (ticket) => ticket.dispatch_id === lastDispatch,
  );
  const hasRequest = desk.tickets.some(
    (ticket) =>
      ticket.work_date === day &&
      ticket.crew_id === primaryCrew?.crew_id &&
      ["AWAITING_PROVIDER_ACCEPTANCE", "ACCEPTED"].includes(ticket.status),
  );
  const labourCheckboxLabel = primaryCrew
    ? t.labour.labourCheckboxWithWage(
        formatInrFromPaise(primaryCrew.wage_paise, locale),
      )
    : t.labour.labourCheckboxFallback;
  const quoteSummaryBody = primaryCrew
    ? t.labour.quoteSummaryBody(
        safeWorkersCount,
        formatInrFromPaise(primaryCrew.wage_paise * safeWorkersCount, locale),
      )
    : undefined;

  const crewTitleCounts = new Map<string, number>();
  for (const crew of crews) {
    crewTitleCounts.set(
      crew.crew_name,
      (crewTitleCounts.get(crew.crew_name) ?? 0) + 1,
    );
  }

  return (
    <>
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div
          className="offline-alert-banner"
          role="alert"
          data-testid="offline-alert-banner"
        >
          <p className="offline-alert-text">{t.offline.banner}</p>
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
          <div className="plan-fields">
            <label className="field">
              {ui.workDate}
              <input
                ref={dayInput}
                type="date"
                min={workDay()}
                max={workDay(29)}
                required
                value={day}
                onChange={(e) => changeDay(e.target.value)}
              />
            </label>
            <div className="field">
              <label htmlFor="workersCount">{t.labour.workersLabel}</label>
              <input
                id="workersCount"
                {...getFieldErrorProps("workersCount-error", workersError)}
                className="num-tabular"
                type="number"
                min={1}
                max={primaryCrew ? remaining(primaryCrew, day) : undefined}
                value={workersCount || ""}
                onChange={(e) => {
                  changeCount(Number(e.target.value));
                }}
              />
              <FieldError id="workersCount-error" message={workersError} />
            </div>
          </div>
          {!dateValid && (
            <p role="alert" className="field-error">
              {ui.crewDateError}
            </p>
          )}
          {crews.length > 1 && (
            <label className="field">
              {ui.crew}
              <select
                value={primaryCrew.crew_id}
                onChange={(e) => {
                  setDispatchOutcome(null);
                  select(e.target.value);
                  setDpdpAck(false);
                  setLabourAck(false);
                }}
              >
                {crews.map((c) => (
                  <option key={c.crew_id} value={c.crew_id}>
                    {c.crew_name} · {c.region} ·{" "}
                    {formatInrFromPaise(
                      c.wage_paise * safeWorkersCount,
                      locale,
                    )}{" "}
                    · {ui.capacity}: {remaining(c, day)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {primaryCrew &&
            dateValid &&
            workersCount > 0 &&
            Number.isInteger(workersCount) && (
              <CrewEstimate
                crew={primaryCrew}
                day={day}
                count={workersCount}
                onDay={changeDay}
                onCount={changeCount}
              />
            )}
          {hasRequest && <p className="banner">{ui.existing}</p>}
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
              if (checked)
                setConsentErrors((prev) => ({ ...prev, dpdp: undefined }));
            }}
            onLabourChange={(checked) => {
              setLabourAck(checked);
              if (checked)
                setConsentErrors((prev) => ({ ...prev, labour: undefined }));
            }}
          />
          {isOffline ? (
            <div className="recovery-card" data-testid="crews-recovery-card">
              <p className="recovery-card-desc">{t.labour.noCrewsOffline}</p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void loadCrews()}
              >
                {t.labour.reloadCrews}
              </button>
            </div>
          ) : loading ? (
            <ListSkeleton label={t.labour.bookCardTitle} />
          ) : (
            crews.length === 0 && (
              <EmptyListState
                message={t.labour.noCrewsEmpty}
                retryLabel={t.offline.retryButton}
                onRetry={() => void loadCrews()}
              />
            )
          )}
          {crews
            .filter((c) => c === primaryCrew)
            .map((crew) => {
              const perWorker = formatInrFromPaise(crew.wage_paise, locale);
              const total = formatInrFromPaise(
                crew.wage_paise * safeWorkersCount,
                locale,
              );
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
                        {t.labour.crewMeta(
                          crew.region,
                          crew.capacity,
                          perWorker,
                          total,
                        )}
                      </span>
                    }
                    actions={[
                      {
                        label: t.labour.bookButton,
                        disabled:
                          busy ||
                          isOffline ||
                          !dateValid ||
                          hasRequest ||
                          loading ||
                          !settings.booking_consent.policy_version ||
                          !bothConsentsChecked,
                        onClick: (e) => requestBookCrew(crew, e.currentTarget),
                      },
                    ]}
                  />
                  {!bothConsentsChecked && (
                    <p className="crew-helper-text">
                      {t.labour.checkBoxesHelper}
                    </p>
                  )}
                </div>
              );
            })}
          {dispatchOutcome &&
            (!updated || updated.status === dispatchOutcome.status) && (
              <div role="region" aria-labelledby="booking-result-heading">
                <h3 id="booking-result-heading">
                  {t.labour.receiptSectionTitle}
                </h3>
                <BookingReceiptCard data={dispatchOutcome} locale={locale} />
              </div>
            )}
        </div>

        <div className="card">
          <CrewDesk
            desk={desk}
            onRefresh={() => {
              setDispatchOutcome(null);
              void loadCrews();
            }}
            onReplan={(ticket) => {
              changeDay(
                ticket.work_date >= workDay() ? ticket.work_date : workDay(1),
              );
              changeCount(ticket.workers_allocated);
              select(ticket.crew_id);
              setDispatchOutcome(null);
              dayInput.current?.focus();
            }}
          />
          <h2>{t.labour.grievanceCardTitle}</h2>
          <p className="muted">{t.labour.grievanceCardDesc}</p>
          <div className="field">
            <label htmlFor="grievanceText">{t.labour.grievanceLabel}</label>
            <textarea
              id="grievanceText"
              {...getFieldErrorProps("grievanceText-error", grievanceError)}
              rows={3}
              placeholder={t.labour.grievancePlaceholder}
              value={grievanceText}
              onChange={(e) => {
                setGrievanceText(e.target.value);
                setGrievanceError(null);
              }}
            />
            <FieldError id="grievanceText-error" message={grievanceError} />
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isOffline || busy}
            onClick={handleSubmitGrievance}
          >
            {t.labour.grievanceSubmit}
          </button>
          {isOffline && (
            <p className="offline-inline-notice">{t.labour.offlineIssue}</p>
          )}
          {grievanceOutcome && (
            <div role="region" aria-labelledby="grievance-result-heading">
              <h3 id="grievance-result-heading">
                {t.labour.grievanceReceiptTitle}
              </h3>
              <GrievanceConfirmationCard
                data={grievanceOutcome}
                locale={locale}
              />
            </div>
          )}
        </div>
      </div>
      <ConfirmActionDialog
        open={pendingConfirmation !== null}
        title={pendingConfirmation?.title ?? ""}
        description={pendingConfirmation?.description ?? ""}
        details={pendingConfirmation?.details}
        confirmLabel={
          pendingConfirmation?.confirmLabel ?? t.labour.confirmBookingAction
        }
        cancelLabel={t.dialog.cancel}
        variant={pendingConfirmation?.variant ?? "danger"}
        pending={isConfirming}
        disabled={isOffline || busy}
        returnFocusTo={pendingConfirmation?.triggerEl ?? null}
        onConfirm={handleConfirmPendingAction}
        onCancel={handleCancelPendingAction}
      />
    </>
  );
}
