'use client';

import React from 'react';
import { formatDateTimeIST, formatPaiseToINR } from '@/i18n/format';
import { useLocale, useReadback } from '@/i18n/LocaleContext';
import type { QuoteFixture } from '@/fixtures/kr001';

export interface TermsReviewProps {
  quote: QuoteFixture;
  updatedForecastPaise: number;
}

export function TermsReview({ quote, updatedForecastPaise }: TermsReviewProps) {
  const { locale, messages } = useLocale();
  const { readCritical } = useReadback();

  const lineLabel = (kind: string) => {
    if (kind === 'EQUIPMENT') return messages.termsEquipment;
    if (kind === 'TRANSPORT') return messages.termsTransport;
    if (kind === 'SERVICE_FEE') return messages.termsServiceFee;
    return kind;
  };

  return (
    <section className="kr-card" aria-labelledby="kr-terms-heading">
      <div className="kr-card-header">
        <h2 id="kr-terms-heading">
          {messages.termsHeading} · rev {quote.revision}
        </h2>
        <button
          type="button"
          className="kr-btn kr-btn-secondary"
          onClick={() =>
            readCritical({
              label: quote.providerName,
              amountPaise: quote.totalPaise,
              isoDate: quote.startIso,
            })
          }
        >
          <span aria-hidden="true">🔊</span>
          <span>{messages.voiceReadbackButton}</span>
        </button>
      </div>

      <dl className="kr-kv-list">
        <div className="kr-kv-row">
          <dt>{messages.partnerSlotColumn}</dt>
          <dd>{formatDateTimeIST(quote.startIso, locale)}</dd>
        </div>
        {quote.lines.map((line, index) => (
          <div className="kr-kv-row" key={`${line.kind}_${index}`}>
            <dt>{lineLabel(line.kind)}</dt>
            <dd className="kr-money">{formatPaiseToINR(line.amountPaise, locale)}</dd>
          </div>
        ))}
        <div className="kr-kv-row">
          <dt>{messages.termsEstimatedTotal}</dt>
          <dd className="kr-money">{formatPaiseToINR(quote.totalPaise, locale)}</dd>
        </div>
        <div className="kr-kv-row">
          <dt>{messages.quoteNewForecast}</dt>
          <dd className="kr-money">{formatPaiseToINR(updatedForecastPaise, locale)}</dd>
        </div>
      </dl>

      <p className="kr-quiet">{messages.termsDisclaimer}</p>
    </section>
  );
}
