"use client";

import React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { formatIstDateTime, formatPaise, formatSignedDeltaPaise } from "@/lib/format/money";
import type { QuoteSnapshot } from "@/lib/api/generated";

export function QuoteComparison({ quotes }: { quotes: QuoteSnapshot[] }) {
  const { locale, t, statusLabel } = useI18n();

  return (
    <section aria-label={t("quote.compareTitle")} className="grid-cards">
      {quotes.map((q) => {
        const delta = q.total_paise - q.previous_total_paise;
        return (
          <article key={q.quote_id} className="card">
            <div className="card-header">
              <h3>{q.provider_name}</h3>
              <span className={`badge ${q.feasible ? "" : "badge-error"}`}>
                {q.feasible ? statusLabel(q.state) : statusLabel("INFEASIBLE")}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Window</span>
              <span className="kv-val">{formatIstDateTime(q.window_start, locale)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">{t("quote.totalLabel")}</span>
              <span className="kv-val money">{formatPaise(q.total_paise, locale)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">{t("quote.deltaLabel")}</span>
              <span className="kv-val money">{formatSignedDeltaPaise(delta, locale)}</span>
            </div>
            {!q.feasible && q.infeasible_reason && (
              <p className="quiet-box">{q.infeasible_reason}</p>
            )}
            {q.feasible && (
              <Link href={`/quotes/${q.quote_id}`} className="btn btn-full">
                {t("quote.title")}
              </Link>
            )}
          </article>
        );
      })}
    </section>
  );
}
