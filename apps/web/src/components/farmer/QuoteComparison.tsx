'use client';

import React from 'react';
import type { QuoteAlternative } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { formatPaise, formatPaiseDelta } from '@/lib/i18n/formatters';

interface QuoteComparisonProps {
  alternatives: QuoteAlternative[];
  selectedQuoteId: string;
}

export function QuoteComparison({ alternatives, selectedQuoteId }: QuoteComparisonProps) {
  const { locale, t } = useI18n();
  if (!alternatives.length) return null;

  return (
    <section className="kr-card" aria-label={t('quote.comparisonTitle')}>
      <h2 className="kr-h2">{t('quote.comparisonTitle')}</h2>
      {alternatives.map((alt) => (
        <div
          key={alt.quote_id}
          className="kr-quiet"
          style={{
            border:
              alt.quote_id === selectedQuoteId
                ? '2px solid var(--kr-green)'
                : '1px solid var(--kr-line)',
          }}
        >
          <div className="kr-card-head">
            <strong>{alt.provider_name}</strong>
            <span className={alt.feasible ? 'kr-tag' : 'kr-tag kr-tag-warn'}>
              {alt.feasible ? t('quote.fitsWindow') : t('quote.notFeasible')}
            </span>
          </div>
          <p>{alt.window_label}</p>
          <div className="kr-row">
            <span className="kr-row-label">{t('quote.estimatedTotal')}</span>
            <span className="kr-row-value kr-money">
              {formatPaise(alt.total_paise, locale)}
              {typeof alt.delta_paise === 'number'
                ? ` (${formatPaiseDelta(alt.delta_paise, locale)})`
                : ''}
            </span>
          </div>
          <p className="kr-small">{alt.reason}</p>
        </div>
      ))}
    </section>
  );
}
