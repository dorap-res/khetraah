"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiProblemError, apiClient } from "@/lib/api/client";
import type { ConfirmQuoteResponse, QuoteSnapshot } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import {
  evaluateQuoteDraftFreshness,
  markDraftStatus,
  removeDraft,
  saveOfflineDraft,
  type OutboxDraft,
} from "@/lib/offline/outbox";
import {
  ConsentPanel,
  MeterReview,
  OfflineNotice,
  ProviderResponseLabel,
  RiskBanner,
  TermsReview,
} from "@/components";

export default function FarmerQuoteDetailPage() {
  const params = useParams<{ id: string }>();
  const quoteId = params?.id ?? "quote_machine_b";
  const { t } = useI18n();
  const { isOffline, refreshDrafts } = useAppSession();

  const [quote, setQuote] = useState<QuoteSnapshot | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<ConfirmQuoteResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [staleBanner, setStaleBanner] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(`farmer-confirm-${quoteId}-rev2`);

  const loadQuote = useCallback(async () => {
    try {
      const q = await apiClient.getQuote(quoteId);
      setQuote(q);
      setIdempotencyKey(`farmer-confirm-${q.quote_id}-rev${q.revision}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("error.network"));
    }
  }, [quoteId, t]);

  useEffect(() => {
    void loadQuote();
  }, [loadQuote]);

  const handleConfirm = async () => {
    if (!quote) return;
    if (!consentChecked) {
      setErrorMsg(t("consent.requiredError"));
      return;
    }
    setErrorMsg(null);
    setStaleBanner(null);

    if (isOffline) {
      await saveOfflineDraft({
        id: `quote-draft-${quote.quote_id}`,
        kind: "QUOTE_CONFIRM_DRAFT",
        targetPath: `/quotes/${quote.quote_id}`,
        idempotencyKey,
        quoteRevision: quote.revision,
        quoteExpiresAtIso: quote.expires_at,
        termsHash: quote.terms_hash,
        payload: {
          quote_id: quote.quote_id,
          expected_revision: quote.revision,
          acknowledged_total_paise: quote.total_paise,
        },
      });
      await refreshDrafts();
      setErrorMsg(t("error.network"));
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.confirmQuote(
        quote.quote_id,
        {
          expected_revision: quote.revision,
          terms_hash: quote.terms_hash,
          acknowledged_total_paise: quote.total_paise,
          plan_revision: 3,
          confirm_scope: quote.operation,
          consent_id: `consent_${quote.quote_id}`,
        },
        idempotencyKey
      );
      setConfirmation(res);
      await removeDraft(`quote-draft-${quote.quote_id}`).catch(() => {});
      await refreshDrafts();
    } catch (err) {
      if (err instanceof ApiProblemError && err.problem.status === 409) {
        setStaleBanner(err.problem.detail || t("error.staleQuote"));
      } else {
        setErrorMsg(err instanceof Error ? err.message : t("error.network"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryDraft = async (draft: OutboxDraft) => {
    if (!quote || draft.kind !== "QUOTE_CONFIRM_DRAFT") return;
    const latest = await apiClient.getQuote(quote.quote_id);
    setQuote(latest);

    const freshness = evaluateQuoteDraftFreshness(draft, latest);
    if (!freshness.canExecute) {
      await markDraftStatus(draft.id, "STALE_REQUIRES_REVIEW", t("quote.staleWarningBody"));
      await refreshDrafts();
      setStaleBanner(t("quote.staleWarningBody"));
      return;
    }

    const res = await apiClient.confirmQuote(
      latest.quote_id,
      {
        expected_revision: latest.revision,
        terms_hash: latest.terms_hash,
        acknowledged_total_paise: latest.total_paise,
        plan_revision: 3,
        confirm_scope: latest.operation,
        consent_id: `consent_${latest.quote_id}`,
      },
      draft.idempotencyKey
    );
    setConfirmation(res);
    await removeDraft(draft.id);
    await refreshDrafts();
  };

  if (!quote) {
    return <p className="card">{t("common.loading")}</p>;
  }

  return (
    <>
      <OfflineNotice onRetryDraft={handleRetryDraft} />

      <header>
        <h1>
          {t("quote.title")} · {quote.provider_name}
        </h1>
        <p className="muted">
          {quote.operation} · {quote.quantity_value} {quote.quantity_unit}
        </p>
      </header>

      {staleBanner && (
        <RiskBanner
          title={t("quote.staleWarningTitle")}
          detail={staleBanner}
          severity="error"
        />
      )}

      {confirmation && (
        <ProviderResponseLabel
          providerConfirmed={confirmation.provider_confirmed}
          status={confirmation.status}
        />
      )}

      <TermsReview quote={quote} />

      {!confirmation && quote.feasible && (
        <ConsentPanel
          checked={consentChecked}
          onChange={setConsentChecked}
          onSubmit={handleConfirm}
          submitLabel={isOffline ? t("quote.saveOfflineDraft") : t("quote.confirmButton")}
          disabled={submitting}
          error={errorMsg}
        />
      )}

      <MeterReview
        estimatedLabel={`${quote.quantity_value} ${quote.quantity_unit}`}
        actualLabel="Measured at completion; variance requires two-party acknowledgement"
      />
    </>
  );
}
