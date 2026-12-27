"use client";

import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";
import { useCallback, useEffect, useState } from "react";
import { EntityActionCard } from "@/components/EntityActionCard";
import {
  ConfirmActionDialog,
  type ConfirmActionDetail,
} from "@/components/ConfirmActionDialog";
import {
  RecordSummaryCard,
  type RecordSummaryCardProps,
} from "@/components/RecordSummaryCard";
import { StatusBadge } from "@/components/StatusBadge";
import { TrustBanner } from "@/components/TrustBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import { useSession } from "@/components/SessionContext";
import {
  apiFetch,
  getErrorDetail,
  requestJson,
  type ConsentRecord,
  type RetentionPolicy,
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

export default function FarmerPrivacyPage() {
  const { session } = useSession();
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [retentionPolicy, setRetentionPolicy] =
    useState<RetentionPolicy | null>(null);
  const [privacyRecord, setPrivacyRecord] =
    useState<RecordSummaryCardProps | null>(null);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  const { status, error, announceStatus, announceError } =
    useFeedbackAnnouncer();
  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  const [loading, setLoading] = useState(true);
  const loadPrivacyState = useCallback(async () => {
    setLoading(true);
    try {
      const [consentRes, policyRes] = await Promise.all([
        apiFetch("/api/v1/consents"),
        apiFetch("/api/v1/privacy/retention-policy"),
      ]);
      if (consentRes.ok) {
        setConsents((await consentRes.json()) as ConsentRecord[]);
      }
      if (policyRes.ok) {
        setRetentionPolicy((await policyRes.json()) as RetentionPolicy);
      }
      reportApiSuccess();
    } catch {
      reportApiFailure();
    } finally {
      setLoading(false);
    }
  }, [reportApiSuccess, reportApiFailure]);

  useEffect(() => {
    void loadPrivacyState();
    const retry = () => void loadPrivacyState();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [loadPrivacyState]);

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
      }>("/api/v1/privacy/export", {});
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
            label: "Account",
            value: session?.display_name ?? String(data.subject_id ?? "—"),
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
      announceStatus(
        "Personal data export generated and displayed in the rights execution output."
      );
      await loadPrivacyState();
    } catch {
      reportApiFailure();
      announceError("Unable to reach pilot API while exporting personal data.");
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
      announceStatus(
        "Consent withdrawn — future partner sharing immediately blocked."
      );
      await loadPrivacyState();
    } catch {
      reportApiFailure();
      announceError("Unable to reach pilot API while withdrawing consent.");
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
        reason: "Delete eligible voice recordings and drafts",
      });
      if (!ok || !data) {
        announceError(
          getErrorDetail(data, "Failed to process data deletion request.")
        );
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
      announceStatus(
        "Deletion propagated across object storage, search index, and cache."
      );
      await loadPrivacyState();
    } catch {
      reportApiFailure();
      announceError(
        "Unable to reach pilot API while requesting data deletion."
      );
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
        {
          label: "Account",
          value: session?.display_name ?? consent.subject_id,
        },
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
    setPendingConfirmation({
      title: "Confirm Data Deletion Request",
      description:
        "This permanently purges eligible raw voice recordings and unverified drafts across object storage, search indexes, and caches while preserving disclosed statutory legal holds.",
      details: [
        { label: "Account", value: session?.display_name ?? "Your account" },
        {
          label: "Deletion scope",
          value: "Eligible raw media & unverified drafts",
        },
        {
          label: "Retention policy",
          value: `v${retentionPolicy?.policy_version ?? 1} (${retentionPolicy?.raw_media_days ?? 30}d media / ${retentionPolicy?.unverified_drafts_days ?? 30}d drafts)`,
        },
      ],
      confirmLabel: "Confirm Deletion",
      variant: "danger",
      triggerEl,
      execute: handleRequestDeletion,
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

  const consentTitleCounts = new Map<string, number>();
  for (const consent of consents) {
    const title = `${consent.purpose} → ${consent.recipient}`;
    consentTitleCounts.set(title, (consentTitleCounts.get(title) ?? 0) + 1);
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
            onClick={() => void loadPrivacyState()}
          >
            Retry connection
          </button>
        </div>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="privacy-rights-heading">
          <h2 id="privacy-rights-heading">
            Consent Withdrawal &amp; Data Rights (DPDP 2025)
          </h2>
          <p className="muted">
            Active Retention Policy v{retentionPolicy?.policy_version ?? 1}: Raw
            media <strong>{retentionPolicy?.raw_media_days ?? 30}d</strong>,
            Unverified drafts{" "}
            <strong>{retentionPolicy?.unverified_drafts_days ?? 30}d</strong>,
            Transcripts{" "}
            <strong>{retentionPolicy?.transcripts_days ?? 180}d</strong>.
          </p>
          <div className="btn-row">
            <button
              className="btn btn-secondary"
              disabled={isOffline}
              onClick={() => void handleExportData()}
            >
              Export My Data
            </button>
            <button
              className="btn btn-danger"
              disabled={isOffline}
              onClick={(e) => requestDeletion(e.currentTarget)}
            >
              Request Deletion (Purge Eligible Media &amp; Drafts)
            </button>
          </div>

          <h3>Your Recorded Consents</h3>
          {loading ? <ListSkeleton label="Loading consents" /> : consents.length === 0 && (
            <EmptyListState message="No recorded consents yet." onRetry={() => void loadPrivacyState()} />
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
                    Status: <StatusBadge status={c.status} /> | Policy:{" "}
                    {c.policy_version}
                  </>
                }
                actions={
                  c.status === "ACTIVE"
                    ? [
                        {
                          label: "Withdraw Consent Immediately",
                          variant: "danger",
                          disabled: isOffline,
                          onClick: (e) =>
                            requestWithdrawConsent(c, e.currentTarget),
                        },
                      ]
                    : []
                }
              />
            );
          })}
        </section>

        <section
          className="card"
          role="region"
          aria-labelledby="privacy-output-heading"
        >
          <h2 id="privacy-output-heading">
            Deterministic Rights Execution Output
          </h2>
          <p className="muted">
            Deletion propagates across object storage, search indexes, and
            caches while preserving disclosed statutory legal holds. External
            third-party erasure is never falsely promised.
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
