"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import { formatPaise } from "@/lib/format/money";
import type { WorkPlan } from "@/lib/api/generated";

export function PlanSummary({ plan }: { plan: WorkPlan }) {
  const { locale, t } = useI18n();
  const pct = plan.budget_paise > 0
    ? Math.min(100, Math.round((plan.forecast_paise / plan.budget_paise) * 100))
    : 0;

  return (
    <section className="hero" aria-label={t("plan.title")}>
      <div className="hero-muted">
        {t("plan.title")} · rev {plan.revision}
      </div>
      <h2 className="money">
        {formatPaise(plan.forecast_paise, locale)}{" "}
        <span className="hero-muted" style={{ fontWeight: 500 }}>
          ({t("plan.estimated")})
        </span>
      </h2>
      <div className="hero-grid">
        <div className="hero-metric">
          <span className="hero-muted">{t("plan.committed")}</span>
          <strong>{formatPaise(plan.committed_paise, locale)}</strong>
        </div>
        <div className="hero-metric">
          <span className="hero-muted">{t("plan.actualPaid")}</span>
          <strong>{formatPaise(plan.actual_paid_paise, locale)}</strong>
        </div>
        <div className="hero-metric">
          <span className="hero-muted">{t("plan.budget")}</span>
          <strong>{formatPaise(plan.budget_paise, locale)}</strong>
        </div>
      </div>
      <div
        className="budget-bar"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={t("plan.budget")}
      >
        <div className="budget-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="hero-muted">{t("plan.estimateDisclaimer")}</p>
    </section>
  );
}
