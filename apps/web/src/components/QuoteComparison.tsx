'use client';

import React from 'react';
import { formatDateTimeIST, formatPaiseToINR } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import type { QuoteFixture } from '@/fixtures/kr001';
import { ProviderResponseLabel } from './ProviderResponseLabel';

export interface QuoteComparisonProps {
  quotes: QuoteFixture[];
  selectedQuoteId: string;
  onSelectQuote: (quoteId: string) => void;
}

export function QuoteComparison({ quotes, selectedQuoteId, onSelectQuote }: QuoteComparisonProps) {
  const { locale, messages } = useLocale();

  return (
    <section aria-labelledby="kr-quote-compare-heading">
      <h2 id="kr-quote-compare-heading">{messages.quoteCompareHeading}</h2>
      <div className="kr-grid-2">
        {quotes.map((quote) => {
          const isSelected = quote.id === selectedQuoteId;
          return (
            <article className="kr-card" key={quote.id}>
              <div className="kr-card-header">
                <h3>{quote.providerName}</h3>
                <ProviderResponseLabel
                  label={quote.feasible ? messages.quoteFeasibleLabel : messages.quoteInfeasibleLabel}
                  tone={quote.feasible ? 'ok' : 'warn'}
                />
              </div>

              <p className="kr-muted">{quote.reason}</p>

              <dl className="kr-kv-list">
                <div className="kr-kv-row">
                  <dt>{messages.quotePriorEstimate}</dt>
                  <dd className="kr-money">{formatPaiseToINR(quote.priorEstimatePaise, locale)}</dd>
                </div>
                <div className="kr-kv-row">
                  <dt>{messages.quoteNewEstimate}</dt>
                  <dd className="kr-money">{formatPaiseToINR(quote.totalPaise, locale)}</dd>
                </div>
                <div className="kr-kv-row">
                  <dt>{messages.quoteDelta}</dt>
                  <dd className="kr-money">+{formatPaiseToINR(quote.deltaPaise, locale)}</dd>
                </div>
                <div className="kr-kv-row">
                  <dt>{messages.quoteExpiryLabel}</dt>
                  <dd>{formatDateTimeIST(quote.expiryIso, locale)}</dd>
                </div>
              </dl>

              {quote.feasible ? (
                <button
                  type="button"
                  className={isSelected ? 'kr-btn kr-btn-primary kr-btn-full' : 'kr-btn kr-btn-secondary kr-btn-full'}
                  aria-pressed={isSelected}
                  onClick={() => onSelectQuote(quote.id)}
                >
                  {messages.quoteSelectAction}
                </button>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
