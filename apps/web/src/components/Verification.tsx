"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";

export interface VerificationItem {
  id: string;
  entity: string;
  category: string;
  status: string;
  scope: string;
  expiry: string;
}

export function Verification({ items }: { items: VerificationItem[] }) {
  const { t, statusLabel } = useI18n();

  return (
    <section aria-label={t("ops.verificationTitle")} className="grid-cards">
      {items.map((item) => {
        const isWarn = /UNAVAILABLE|EXPIRED|PENDING|NOT_CONNECTED/i.test(item.status);
        return (
          <article key={item.id} className="card">
            <div className="card-header">
              <h3>{item.entity}</h3>
              <span className={`badge ${isWarn ? "badge-warn" : ""}`}>
                {statusLabel(item.status)}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Category</span>
              <span className="kv-val">{item.category}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Scope</span>
              <span className="kv-val">{item.scope}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Expiry</span>
              <span className="kv-val">{item.expiry}</span>
            </div>
          </article>
        );
      })}
    </section>
  );
}
