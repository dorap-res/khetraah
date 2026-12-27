"use client";

import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";
import { useCallback, useEffect, useState } from "react";
import { EntityActionCard } from "@/components/EntityActionCard";
import {
  ConfirmActionDialog,
  type ConfirmActionDetail,
} from "@/components/ConfirmActionDialog";
import { ConsentGate } from "@/components/ConsentGate";
import {
  RecordSummaryCard,
  type RecordSummaryCardProps,
} from "@/components/RecordSummaryCard";
import { TrustBanner } from "@/components/TrustBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import {
  apiFetch,
  formatInrFromPaise,
  getErrorDetail,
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
  const [grievanceRecord, setGrievanceRecord] =
    useState<RecordSummaryCardProps | null>(null);
  const [dispatchRecord, setDispatchRecord] =
    useState<RecordSummaryCardProps | null>(null);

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
    setDispatchRecord(null);
    if (isOffline) {
      setDispatchRecord({
        title: "Crew Booking Receipt",
        badgeStatus: "DRAFT_NOT_SENT",
        badgeLabel: "PENDING — DRAFT NOT SENT",
        badgeTone: "warn",
        subtitle: "Reconnect and review the booking again before submitting.",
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
      const consentRes = await requestJson<{
        consent_id?: string;
        detail?: string;
      }>("/api/v1/consents", {
        purpose: "LABOUR_BOOKING",
        recipient: crew.crew_name,
        field_scope: ["coarse_village", "work_window"],
        policy_version: "COUNSEL-DPDP-2026-01",
        locale: "mr-IN",
        ttl_days: 30,
      });
      if (!consentRes.ok || !consentRes.data?.consent_id) {
        announceError(
          getErrorDetail(consentRes.data, "Consent capture failed.")
        );
        return;
      }

      const dispatchRes = await requestJson<{
        detail?: string;
        status?: string;
        workers_allocated?: number;
        total_wage_paise?: number;
        surveillance_policy?: string;
      }>("/api/v1/labour/dispatch", {
        crew_id: crew.crew_id,
        region: crew.region,
        channel: "PWA",
        workers_requested: workersCount,
        consent_id: consentRes.data.consent_id,
        labour_disclaimer_acknowledged: labourAck,
        continuous_location_surveillance: false,
      });
      if (!dispatchRes.ok || !dispatchRes.data) {
        announceError(
          getErrorDetail(
            dispatchRes.data,
            "Dispatch blocked by compliance gate."
          )
        );
        return;
      }
      setDispatchRecord({
        title: "Crew Booking Receipt",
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
      announceStatus(
        "Crew booking dispatched under verified labour & DPDP controls."
      );
      await loadCrews();
    } catch {
      reportApiFailure();
      announceError("Unable to reach pilot API while booking crew.");
    }
  }

  async function handleSubmitGrievance() {
    setGrievanceRecord(null);
    if (isOffline) {
      setGrievanceRecord({
        title: "Protected Grievance Receipt",
        badgeStatus: "DRAFT_NOT_SENT",
        badgeLabel: "PENDING — DRAFT NOT SENT",
        badgeTone: "warn",
        subtitle:
          "Offline — grievance draft stays on this device until connection returns.",
        rows: [
          {
            label: "Record Type",
            value: "Protected Worker / Service Grievance",
          },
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
        reporter_role: "FARMER",
        crew_id: crews[0]?.crew_id ?? null,
        summary:
          grievanceText ||
          "Requesting safety shade and wage receipt verification",
      });
      if (!ok || !data) {
        announceError(getErrorDetail(data, "Failed to submit grievance."));
        return;
      }
      setGrievanceText("");
      setGrievanceRecord({
        title: "Protected Grievance Receipt",
        badgeStatus: String(data.status ?? "OPEN_ANTI_RETALIATION"),
        badgeLabel: String(data.status ?? "OPEN_ANTI_RETALIATION"),
        subtitle:
          data.retaliation_shield_notice ??
          "Logged with non-retaliation protection.",
        rows: [
          {
            label: "Record Type",
            value: "Protected Worker / Service Grievance",
          },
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
      announceStatus(
        "Non-retaliatory grievance logged with anti-retaliation shield."
      );
    } catch {
      reportApiFailure();
      announceError("Unable to reach pilot API while submitting grievance.");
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

  const crewTitleCounts = new Map<string, number>();
  for (const crew of crews) {
    crewTitleCounts.set(
      crew.crew_name,
      (crewTitleCounts.get(crew.crew_name) ?? 0) + 1
    );
  }

  return (
    <>
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div className="btn-row">
          <TrustBanner
            tone="warning"
            message="Offline — submissions paused. Reconnect and retry before submitting."
          />
          <button
            className="btn btn-secondary"
            onClick={() => void loadCrews()}
          >
            Retry connection
          </button>
        </div>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="book-crew-heading">
          <h2 id="book-crew-heading">Book Verified Mazdoor Crew</h2>
          <div className="banner banner-ok">
            <strong>Active Pilot Signoffs:</strong> DPDP Notices
            (COUNSEL-DPDP-2026-01), Labour Terms (COUNSEL-LAB-2026-01), Sarvam
            AI &amp; India Cloud DPAs archived.
          </div>
          <ConsentGate
            dpdpAck={dpdpAck}
            labourAck={labourAck}
            errors={consentErrors}
            onDpdpChange={(checked) => {
              setDpdpAck(checked);
              if (checked) {
                setConsentErrors((prev) => ({ ...prev, dpdp: undefined }));
              }
            }}
            onLabourChange={(checked) => {
              setLabourAck(checked);
              if (checked) {
                setConsentErrors((prev) => ({ ...prev, labour: undefined }));
              }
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
          {loading ? <ListSkeleton label="Loading verified crews" /> : crews.length === 0 && (
            <EmptyListState message="No verified crews are currently available."
              guidance="Try again or contact your FPO coordinator." retryLabel="Retry loading crews"
              onRetry={() => void loadCrews()} />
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
                  label: "Grant Consent & Book Crew",
                  disabled: isOffline,
                  onClick: (e) => requestBookCrew(crew, e.currentTarget),
                },
              ]}
            />
          ))}
          {dispatchRecord && (
            <div role="region" aria-labelledby="booking-result-heading">
              <h3 id="booking-result-heading">Verified Booking Receipt</h3>
              <RecordSummaryCard {...dispatchRecord} />
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="support-heading">
          <h2 id="support-heading">Worker &amp; Service Support</h2>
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
          <button
            className="btn btn-secondary"
            disabled={isOffline}
            onClick={() => void handleSubmitGrievance()}
          >
            Submit Protected Grievance
          </button>
          {grievanceRecord && (
            <div role="region" aria-labelledby="grievance-result-heading">
              <h3 id="grievance-result-heading">Protected Grievance Receipt</h3>
              <RecordSummaryCard {...grievanceRecord} />
            </div>
          )}
        </section>
      </div>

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
    </>
  );
}
