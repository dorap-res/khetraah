'use client';

import React, { useState } from 'react';
import { ConsentPanel, QuoteComparison, RiskBanner, TermsReview } from '@/components';
import { KR001_QUOTES } from '@/fixtures/kr001';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function QuoteDetailPage() {
  const { messages } = useLocale();
  const { isOffline, requestReplacementB, machineState } = useFixture();
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>('quote_machine_b');
  const [confirmedMsg, setConfirmedMsg] = useState<string | null>(null);

  const selectedQuote =
    KR001_QUOTES.find((q) => q.id === selectedQuoteId) ?? KR001_QUOTES[0];

  const handleConfirm = () => {
    const ok = requestReplacementB();
    if (ok) {
      setConfirmedMsg(messages.riskAwaitingProviderBody);
    }
  };

  return (
    <>
      <h1>{messages.quoteCompareHeading}</h1>

      {machineState === 'CANCELLED' ? (
        <RiskBanner
          title={messages.riskMachineCancelledTitle}
          body={messages.riskMachineCancelledBody}
          severity="warn"
        />
      ) : null}

      <QuoteComparison
        quotes={KR001_QUOTES}
        selectedQuoteId={selectedQuote.id}
        onSelectQuote={setSelectedQuoteId}
      />

      <TermsReview quote={selectedQuote} updatedForecastPaise={494000} />

      <ConsentPanel
        id="kr-quote-consent"
        checkboxLabel={messages.consentCheckboxQuote}
        confirmLabel={messages.consentConfirmCta}
        cancelHref="/plan"
        isOffline={isOffline}
        onConfirm={handleConfirm}
        confirmedNotice={confirmedMsg}
      />
    </>
  );
}
