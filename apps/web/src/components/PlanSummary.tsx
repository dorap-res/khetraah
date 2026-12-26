'use client';

import React from 'react';
import { formatPaiseToINR } from '@/i18n/format';
import { useLocale, useReadback } from '@/i18n/LocaleContext';

export interface PlanSummaryProps {
  plotLabel: string;
  forecastPaise: number;
  committedPaise: number;
  actualPaidPaise: number;
  budgetPaise: number;
}

export function PlanSummary({
  plotLabel,
  forecastPaise,
  committedPaise,
  actualPaidPaise,
  budgetPaise,
}: PlanSummaryProps) {
  const { locale, messages } = useLocale();
  const { readCritical } = useReadback();

  const percentUsed = Math.min(100, Math.round((forecastPaise / Math.max(1, budgetPaise)) * 100));
  const remainingPaise = Math.max(0, budgetPaise - forecastPaise);

  return (
    <section className="kr-hero" aria-labelledby="kr-plan-summary-heading">
      <div className="kr-card-header">
        <div>
          <p className="kr-hero-muted">
            {messages.planSummaryTitle} · {plotLabel}
          </p>
          <h2 id="kr-plan-summary-heading" className="kr-money">
            {formatPaiseToINR(forecastPaise, locale)}{' '}
            <span className="kr-hero-muted">{messages.estimatedLabel}</span>
          </h2>
        </div>
        <button
          type="button"
          className="kr-btn kr-btn-secondary"
          onClick={() =>
            readCritical({
              label: `${messages.planSummaryTitle}, ${plotLabel}`,
              amountPaise: forecastPaise,
            })
          }
        >
          <span aria-hidden="true">🔊</span>
          <span>{messages.voiceReadbackButton}</span>
        </button>
      </div>

      <div className="kr-hero-metrics">
        <div className="kr-hero-metric">
          <span className="kr-hero-muted">{messages.committedLabel}</span>
          <strong className="kr-money">{formatPaiseToINR(committedPaise, locale)}</strong>
        </div>
        <div className="kr-hero-metric">
          <span className="kr-hero-muted">{messages.actualPaidLabel}</span>
          <strong className="kr-money">{formatPaiseToINR(actualPaidPaise, locale)}</strong>
        </div>
        <div className="kr-hero-metric">
          <span className="kr-hero-muted">{messages.budgetLabel}</span>
          <strong className="kr-money">{formatPaiseToINR(budgetPaise, locale)}</strong>
        </div>
      </div>

      <div
        className="kr-progress-track"
        role="progressbar"
        aria-label={messages.budgetProgressLabel}
        aria-valuemin={0}
        aria-valuemax={budgetPaise}
        aria-valuenow={forecastPaise}
        aria-valuetext={`${formatPaiseToINR(forecastPaise, locale)} / ${formatPaiseToINR(budgetPaise, locale)} (${percentUsed}%)`}
      >
        <div className="kr-progress-fill" style={{ width: `${percentUsed}%` }} />
      </div>

      <p className="kr-hero-muted">
        {messages.estimateNotPayable} · {messages.remainingEstimate}:{' '}
        <strong className="kr-money">{formatPaiseToINR(remainingPaise, locale)}</strong>
      </p>
    </section>
  );
}
