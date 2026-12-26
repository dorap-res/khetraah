'use client';

import React from 'react';
import type { PlanCostEnvelope, PlotSummary } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { formatPaise, formatQuantityWithApprox } from '@/lib/i18n/formatters';

interface PlanSummaryProps {
  plot: PlotSummary;
  cost: PlanCostEnvelope;
}

export function PlanSummary({ plot, cost }: PlanSummaryProps) {
  const { locale, t } = useI18n();
  const remaining = Math.max(0, cost.budget_paise - cost.forecast_paise);
  const pct = cost.budget_paise > 0 ? Math.min(100, Math.round((cost.forecast_paise / cost.budget_paise) * 100)) : 0;
  const areaLabel = formatQuantityWithApprox(
    plot.area_original.value,
    plot.area_original.unit,
    plot.area_original.approx_metric,
  );

  return (
    <section className="kr-hero" aria-label={t('plan.title')}>
      <div className="kr-hero-sub">
        {plot.label.toUpperCase()} · {areaLabel}
      </div>
      <div className="kr-hero-total kr-money">
        {formatPaise(cost.forecast_paise, locale)}{' '}
        <span className="kr-hero-sub">{t('plan.estimated')}</span>
      </div>
      <div className="kr-hero-metrics">
        <div className="kr-hero-metric">
          <small>{t('plan.committed')}</small>
          <strong className="kr-money">{formatPaise(cost.committed_paise, locale)}</strong>
        </div>
        <div className="kr-hero-metric">
          <small>{t('plan.actualPaid')}</small>
          <strong className="kr-money">{formatPaise(cost.actual_paid_paise, locale)}</strong>
        </div>
        <div className="kr-hero-metric">
          <small>{t('plan.budget')}</small>
          <strong className="kr-money">{formatPaise(cost.budget_paise, locale)}</strong>
        </div>
      </div>
      <div
        className="kr-budget-bar"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={t('plan.budget')}
      >
        <span className="kr-budget-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="kr-hero-sub">
        {t('plan.remainingEstimate', { amount: formatPaise(remaining, locale) })}
      </p>
    </section>
  );
}
