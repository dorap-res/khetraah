'use client';

import { formatPaiseToInr } from '@/domain/fixture';

export interface PlanSummaryProps {
  plotLabel: string;
  seasonLabel: string;
  forecastPaise: number;
  committedPaise: number;
  actualPaidPaise: number;
  budgetPaise: number;
}

/**
 * Enforces PRD Section 14.3:
 * Three distinct totals in plan: forecast (estimated), committed, and actual paid/settled.
 * Forecast is never presented as an amount due.
 */
export function PlanSummary({
  plotLabel,
  seasonLabel,
  forecastPaise,
  committedPaise,
  actualPaidPaise,
  budgetPaise,
}: PlanSummaryProps) {
  const pct = budgetPaise > 0 ? Math.min(100, Math.round((forecastPaise / budgetPaise) * 100)) : 0;
  const remainingPaise = Math.max(0, budgetPaise - forecastPaise);

  return (
    <section className="hero-summary" aria-label="Work plan financial summary" data-testid="plan-summary">
      <div>
        <p className="hero-sub">WORK PLAN · {plotLabel} · {seasonLabel}</p>
        <h2 className="money" data-testid="plan-forecast-total">
          {formatPaiseToInr(forecastPaise)} <span className="hero-sub">forecast (estimated)</span>
        </h2>
      </div>

      <div className="totals-grid">
        <div className="total-box">
          <span className="hero-sub">Forecast (estimate)</span>
          <strong className="money" data-testid="plan-forecast-box">
            {formatPaiseToInr(forecastPaise)}
          </strong>
        </div>
        <div className="total-box">
          <span className="hero-sub">Committed</span>
          <strong className="money" data-testid="plan-committed-box">
            {formatPaiseToInr(committedPaise)}
          </strong>
        </div>
        <div className="total-box">
          <span className="hero-sub">Actual paid / settled</span>
          <strong className="money" data-testid="plan-actual-paid-box">
            {formatPaiseToInr(actualPaidPaise)}
          </strong>
        </div>
      </div>

      <div className="budget-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Forecast versus budget">
        <span style={{ width: `${pct}%` }} />
      </div>

      <p className="hero-sub">
        Estimate is not an amount due. Budget: {formatPaiseToInr(budgetPaise)} · Remaining estimate: {formatPaiseToInr(remainingPaise)}.
      </p>
    </section>
  );
}
