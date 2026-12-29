"use client";

import { usePilotMutation } from "@/hooks/usePilotMutation";

import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";
import { useCallback, useEffect, useState } from "react";
import { EntityActionCard } from "@/components/EntityActionCard";
import {
  ConfirmActionDialog,
  type ConfirmActionDetail,
} from "@/components/ConfirmActionDialog";
import {
  PrivacyOutcomeCard,
  type PrivacyOutcome,
} from "@/components/FarmerResponseCards";
import { formatConsentPurpose, formatStatusLabel } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { StatusBadge } from "@/components/StatusBadge";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import { apiFetch, type ConsentRecord, type RetentionPolicy } from "@/lib/api";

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
  const { requestJson, busy } = usePilotMutation();
  const { locale, t } = useLocale();
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [retentionPolicy, setRetentionPolicy] =
    useState<RetentionPolicy | null>(null);
  const [privacyOutcome, setPrivacyOutcome] = useState<PrivacyOutcome | null>(
    null,
  );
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
      if (!consentRes.ok || !policyRes.ok) throw new Error();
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

  async function handleWithdrawConsent(consent: ConsentRecord) {
    try {
      const { ok, data } = await requestJson<{
        detail?: string;
        consent?: { consent_id?: string; recipient?: string };
        future_sharing_blocked?: boolean;
        active_legal_holds?: unknown[];
      }>(`/api/v1/consents/${consent.consent_id}/withdraw`, {
        reason: t.privacy.confirmWithdrawAction,
      });
      if (!ok || data?.future_sharing_blocked == null) {
        announceError(t.privacy.withdrawFailed);
        return;
      }
      setPrivacyOutcome({
        kind: "withdrawal",
        consentId: data.consent?.consent_id ?? consent.consent_id,
        recipient: data.consent?.recipient ?? consent.recipient,
        futureSharingBlocked: data.future_sharing_blocked,
        legalHoldsCount: data.active_legal_holds?.length ?? 0,
      });
      announceStatus(t.privacy.withdrawSuccessBanner);
      await loadPrivacyState();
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
        reason: t.privacy.confirmDeleteAction,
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
        preservedUnderLegalHoldCount:
          data.preserved_under_legal_hold_ids?.length ?? 0,
      });
      announceStatus(t.privacy.deleteSuccessBanner);
      await loadPrivacyState();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    }
  }

  function purposeName(record: ConsentRecord) {
    return formatConsentPurpose(
      record.purpose === "ASSISTANT" && record.field_scope?.includes("images")
        ? "ASSISTANT_IMAGES"
        : record.purpose,
      t,
    );
  }

  function requestWithdrawConsent(
    consent: ConsentRecord,
    triggerEl: HTMLElement | null,
  ) {
    setPendingConfirmation({
      title: t.privacy.confirmWithdrawTitle,
      description: t.privacy.confirmWithdrawDesc,
      details: [
        {
          label: t.privacy.detailPurpose,
          value: purposeName(consent),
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
    const policy = retentionPolicy;
    if (!policy) return;
    setPendingConfirmation({
      title: t.privacy.confirmDeleteTitle,
      description: t.privacy.confirmDeleteDesc,
      details: [
        { label: t.privacy.detailScope, value: t.privacy.detailScopeValue },
        {
          label: t.privacy.detailRetention,
          value: t.privacy.retentionSummary(
            policy.raw_media_days,
            policy.unverified_drafts_days,
            policy.transcripts_days,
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
      }>("/api/v1/privacy/export", {});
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
      await loadPrivacyState();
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

  const consentTitleCounts = new Map<string, number>();
  for (const consent of consents) {
    const title = `${purposeName(consent)} — ${consent.recipient}`;
    consentTitleCounts.set(title, (consentTitleCounts.get(title) ?? 0) + 1);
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
            onClick={() => void loadPrivacyState()}
          >
            {t.offline.retryButton}
          </button>
        </div>
      )}
      <div className="grid">
        <div className="card">
          <h2>{t.privacy.cardTitle}</h2>
          <p className="muted">
            {retentionPolicy &&
              t.privacy.retentionSummary(
                retentionPolicy.raw_media_days,
                retentionPolicy.unverified_drafts_days,
                retentionPolicy.transcripts_days,
              )}
          </p>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isOffline || busy}
              onClick={handleExportData}
            >
              {t.privacy.exportButton}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={!retentionPolicy || isOffline || busy}
              onClick={(e) => requestDeletion(e.currentTarget)}
            >
              {t.privacy.deleteButton}
            </button>
          </div>
          <h3>{t.privacy.activePermissionsHeading}</h3>
          {loading ? (
            <ListSkeleton label={t.privacy.activePermissionsHeading} />
          ) : (
            consents.length === 0 && (
              <EmptyListState
                message={t.privacy.noPermissionsYet}
                onRetry={() => void loadPrivacyState()}
                retryLabel={t.offline.retryButton}
              />
            )
          )}
          {consents.map((c) => {
            const purposeLabel = purposeName(c);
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
                    {c.granted_at && (
                      <p>{new Date(c.granted_at).toLocaleString(locale)}</p>
                    )}
                    {t.privacy.statusLabel}:{" "}
                    <StatusBadge
                      status={c.status}
                      label={formatStatusLabel(c.status, t)}
                    />
                  </>
                }
                actions={
                  c.status === "ACTIVE"
                    ? [
                        {
                          label: t.privacy.withdrawButton,
                          variant: "danger",
                          disabled: busy || isOffline,
                          onClick: (e) =>
                            requestWithdrawConsent(c, e.currentTarget),
                        },
                      ]
                    : []
                }
              />
            );
          })}
        </div>

        <div
          className="card"
          role="region"
          aria-labelledby="privacy-output-heading"
        >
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
                  label={formatStatusLabel("PENDING", t)}
                  tone="warn"
                />
              </div>
              <p className="muted">{t.privacy.emptyOutputMessage}</p>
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
