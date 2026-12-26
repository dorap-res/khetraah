"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import { formatIstDateTime } from "@/lib/format/money";

interface EvidenceCardProps {
  title: string;
  status: string;
  source: string;
  observedAt: string;
  scope: string;
  rows: Array<{ label: string; value: string }>;
  note?: string;
}

export function EvidenceCard({
  title,
  status,
  source,
  observedAt,
  scope,
  rows,
  note,
}: EvidenceCardProps) {
  const { locale, t, statusLabel } = useI18n();
  const isWarn = /NEEDS|UNAVAILABLE|PENDING|STALE|UNCLEAR/i.test(status);

  return (
    <article className="card" aria-label={title}>
      <div className="card-header">
        <h3>{title}</h3>
        <span className={`badge ${isWarn ? "badge-warn" : ""}`}>{statusLabel(status)}</span>
      </div>

      <div className="kv-row">
        <span className="kv-key">{t("evidence.sourceLabel")}</span>
        <span className="kv-val">{source}</span>
      </div>
      <div className="kv-row">
        <span className="kv-key">{t("evidence.observedLabel")}</span>
        <span className="kv-val">{formatIstDateTime(observedAt, locale)}</span>
      </div>
      <div className="kv-row">
        <span className="kv-key">{t("evidence.scopeLabel")}</span>
        <span className="kv-val">{scope}</span>
      </div>

      {rows.map((r) => (
        <div key={r.label} className="kv-row">
          <span className="kv-key">{r.label}</span>
          <span className="kv-val">{r.value}</span>
        </div>
      ))}

      {note && <p className="quiet-box">{note}</p>}
    </article>
  );
}
