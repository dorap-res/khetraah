"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import { formatIstDateTime, formatPaise, formatSignedDeltaPaise } from "@/lib/format/money";
import type { QuoteSnapshot } from "@/lib/api/generated";

export function TermsReview({ quote }: { quote: QuoteSnapshot }) {
  const { locale, t } = useI18n();
  const delta = quote.total_paise - quote.previous_total_paise;

  return (
    <section className="card" aria-label={t("terms.title")}>
      <div className="card-header">
        <h3>{t("terms.title")}</h3>
        <span className="badge badge-info">
          rev {quote.revision} · {quote.price_type}
        </span>
      </div>

      {/* Critical date, money, and unit readback */}
      <div className="quiet-box" aria-label={t("common.readbackTitle")}>
        <strong>{t("common.readbackTitle")}</strong>
        <p>{t("common.readbackNote")}</p>
      </div>

      <div className="kv-row">
        <span className="kv-key">Window (IST)</span>
        <span className="kv-val">
          {formatIstDateTime(quote.window_start, locale)} – {formatIstDateTime(quote.window_end, locale)}
        </span>
      </div>
      <div className="kv-row">
        <span className="kv-key">Quantity &amp; unit</span>
        <span className="kv-val">
          {quote.quantity_value} {quote.quantity_unit}
        </span>
      </div>

      {quote.lines.map((line) => (
        <div key={line.label} className="kv-row">
          <span className="kv-key">{line.label}</span>
          <span className="kv-val money">{formatPaise(line.amount_paise, locale)}</span>
        </div>
      ))}

      <div className="kv-row">
        <span className="kv-key">{t("quote.totalLabel")}</span>
        <span className="kv-val money" style={{ fontSize: "1.15rem", color: "var(--green)" }}>
          {formatPaise(quote.total_paise, locale)}
        </span>
      </div>
      <div className="kv-row">
        <span className="kv-key">{t("quote.deltaLabel")}</span>
        <span className="kv-val money">{formatSignedDeltaPaise(delta, locale)}</span>
      </div>
      <div className="kv-row">
        <span className="kv-key">{t("quote.expiresLabel")}</span>
        <span className="kv-val">{formatIstDateTime(quote.expires_at, locale)}</span>
      </div>
      <div className="kv-row">
        <span className="kv-key">{t("terms.versionLabel")}</span>
        <span className="kv-val">
          {quote.terms_version} ({quote.terms_hash})
        </span>
      </div>

      <p className="quiet-box">
        {quote.price_type === "ESTIMATE"
          ? t("quote.priceEstimateNote")
          : t("quote.priceFixedNote")}
      </p>
    </section>
  );
}
