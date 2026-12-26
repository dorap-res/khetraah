'use client';

import React from 'react';
import type { QuoteSnapshot } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { formatIstDateTime, formatIstWindow, formatPaise, formatPaiseDelta } from '@/lib/i18n/formatters';

interface TermsReviewProps {
  quote: QuoteSnapshot;
}

export function TermsReview({ quote }: TermsReviewProps) {
  const { locale, t, statusLabel } = useI18n();
  const windowText = formatIstWindow(quote.window_start, quote.window_end, locale);
  const qtyText = `${quote.quantity.value} ${quote.quantity.unit}`;

  return (
    <section className="kr-card" aria-label={t('quote.termsTitle')}>
      <div className="kr-card-head">
        <h2 className="kr-h2">{quote.provider_name}</h2>
        <span className="kr-tag kr-tag-warn">{statusLabel(quote.price_type)}</span>
      </div>

      <div className="kr-small">
        <div>{t('quote.expiresAt', { date: formatIstDateTime(quote.expires_at, locale) })}</div>
        <div>{t('quote.observedAt', { date: formatIstDateTime(quote.observed_at, locale) })}</div>
      </div>

      <div>
        <div className="kr-row">
          <span className="kr-row-label">{t('quote.workWindow')}</span>
          <span className="kr-row-value">{windowText}</span>
        </div>
        <div className="kr-row">
          <span className="kr-row-label">{t('quote.quantity')}</span>
          <span className="kr-row-value">{qtyText}</span>
        </div>
        {quote.lines.map((line) => (
          <div className="kr-row" key={line.label}>
            <span className="kr-row-label">{line.label}</span>
            <span className="kr-row-value kr-money">{formatPaise(line.amount_paise, locale)}</span>
          </div>
        ))}
        <div className="kr-row">
          <span className="kr-row-label">{t('quote.estimatedTotal')}</span>
          <span className="kr-row-value kr-money">{formatPaise(quote.total_paise, locale)}</span>
        </div>
        {typeof quote.delta_paise === 'number' ? (
          <div className="kr-row">
            <span className="kr-row-label">{t('quote.priceDelta')}</span>
            <span className="kr-row-value kr-money">
              {formatPaiseDelta(quote.delta_paise, locale)}
            </span>
          </div>
        ) : null}
        <div className="kr-row">
          <span className="kr-row-label">{t('quote.newPlanForecast')}</span>
          <span className="kr-row-value kr-money">
            {formatPaise(quote.plan_forecast_paise, locale)}
          </span>
        </div>
      </div>

      {/* Critical value readback block (date, money, unit) */}
      <div className="kr-banner kr-banner-info" aria-label={t('quote.readbackTitle')}>
        <strong>{t('quote.readbackTitle')}</strong>
        <p>
          {t('quote.readbackBody', {
            amount: formatPaise(quote.total_paise, locale),
            priceType: statusLabel(quote.price_type),
            quantity: qtyText,
            window: windowText,
          })}
        </p>
      </div>

      <ul style={{ paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {quote.terms_summary.map((item) => (
          <li key={item} className="kr-small">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
