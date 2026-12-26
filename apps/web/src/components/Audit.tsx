"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import { formatIstDateTime } from "@/lib/format/money";
import type { AuditEntry } from "@/lib/api/generated";

export function Audit({ entries }: { entries: AuditEntry[] }) {
  const { locale, t } = useI18n();

  return (
    <section aria-label={t("ops.auditTitle")} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {entries.map((entry) => (
        <article key={entry.event_id} className="card">
          <div className="card-header">
            <strong>{entry.action}</strong>
            <span className="badge badge-info">{formatIstDateTime(entry.occurred_at, locale)}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Actor</span>
            <span className="kv-val">{entry.actor_label}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Target</span>
            <span className="kv-val">{entry.target_ref}</span>
          </div>
          <p className="muted">{entry.reason}</p>
        </article>
      ))}
    </section>
  );
}
