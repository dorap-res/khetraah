'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  apiClient,
  ApiError,
  type ConfirmQuoteResponse,
  type QuoteSnapshot,
} from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { formatPaise } from '@/lib/i18n/formatters';
import { createIdempotencyKey } from '@/lib/offline/outbox';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';
import {
  ConsentPanel,
  ProviderResponseLabel,
  QuoteComparison,
  RiskBanner,
  SupportButton,
  TermsReview,
} from '@/components/farmer';

export default function FarmerQuoteDetailPage() {
  const params = useParams<{ id: string }>();
  const { locale, t } = useI18n();
  const { isOffline } = useNetworkStatus();
  const [quote, setQuote] = useState<QuoteSnapshot | null>(null);
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<ConfirmQuoteResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isStale, setIsStale] = useState(false);

  // Stable idempotency key per quote revision so retries never create duplicate bookings
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey('confirm-quote'));

  const loadQuote = useCallback(async () => {
    setErrorMsg(null);
    setIsStale(false);
    const data = await apiClient.getQuote(params?.id ?? 'q_machine_2');
    setQuote(data);
    idempotencyKeyRef.current = createIdempotencyKey(`confirm-${data.quote_id}-r${data.revision}`);
  }, [params]);

  useEffect(() => {
    loadQuote();
  }, [loadQuote]);

  const handleConfirm = async () => {
    if (!quote || !consented) return;
    setErrorMsg(null);

    // CH-04: Reject offline execution of quotes/prices
    if (isOffline) {
      setErrorMsg(t('quote.offlineBlocked'));
      return;
    }

    setBusy(true);
    try {
      const res = await apiClient.confirmQuote(
        quote.quote_id,
        {
          expected_revision: quote.revision,
          terms_hash: quote.terms_hash,
          acknowledged_total_paise: quote.total_paise,
          plan_revision: quote.plan_revision,
          confirm_scope: 'MACHINE_JOB',
          consent_id: 'consent_demo_confirm',
        },
        { idempotencyKey: idempotencyKeyRef.current },
      );
      setConfirmation(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setIsStale(true);
        setErrorMsg(t('quote.staleBlocked'));
      } else {
        setErrorMsg(err instanceof ApiError ? err.problem.detail : t('quote.offlineBlocked'));
      }
    } finally {
      setBusy(false);
    }
  };

  if (!quote) return <p>{t('common.loading')}</p>;

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('quote.title')}</h1>
        <p className="kr-muted">{t('quote.subtitle')}</p>
      </div>

      {quote.affected_task_notice ? (
        <RiskBanner
          title={t('plan.riskBreakdownTitle')}
          body={quote.affected_task_notice}
          severity="info"
        />
      ) : null}

      <QuoteComparison alternatives={quote.alternatives ?? []} selectedQuoteId={quote.quote_id} />

      <TermsReview quote={quote} />

      {errorMsg ? (
        <div className="kr-banner kr-banner-error" role="alert" data-testid="quote-error">
          <strong>{errorMsg}</strong>
          {isStale ? (
            <button
              type="button"
              className="kr-btn kr-btn-secondary"
              onClick={loadQuote}
            >
              {t('quote.refreshQuote')}
            </button>
          ) : null}
        </div>
      ) : null}

      {confirmation ? (
        <section className="kr-card" role="status" aria-live="polite" data-testid="quote-confirmed">
          <ProviderResponseLabel
            providerConfirmed={confirmation.provider_confirmed}
            statusCode={confirmation.status}
          />
          <p>{confirmation.replayed ? t('quote.replayedNotice') : t('quote.confirmedNotice')}</p>
          <Link
            href={`/requests/${confirmation.booking_id}`}
            className="kr-btn kr-btn-primary kr-btn-full"
          >
            {t('request.title')}
          </Link>
        </section>
      ) : (
        <ConsentPanel
          title={t('quote.consentTitle')}
          checkboxLabel={t('quote.consentCheckbox', {
            amount: formatPaise(quote.total_paise, locale),
            termsVersion: quote.terms_version,
          })}
          checked={consented}
          onCheckedChange={setConsented}
          submitLabel={t('quote.confirmButton')}
          onSubmit={handleConfirm}
          disabled={busy || isOffline}
          helperText={isOffline ? t('quote.offlineBlocked') : undefined}
        />
      )}

      <Link href="/plan" className="kr-btn kr-btn-secondary kr-btn-full">
        {t('nav.backToPlan')}
      </Link>
      <SupportButton />
    </>
  );
}
