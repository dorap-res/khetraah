"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import { formatPaise } from "@/lib/format/money";
import { OfflineNotice } from "@/components";

const LEDGER_ITEMS = [
  { id: "JRN-2026-001", ref: "br_demo_071", kind: "PSP_PENDING", debitPaise: 270000, creditPaise: 270000, status: "WAITING_PARTY" },
  { id: "JRN-2026-002", ref: "br_demo_052", kind: "CASH_ACK_REQUIRED", debitPaise: 224000, creditPaise: 224000, status: "CONFIRMED" },
];

export default function OpsReconciliationPage() {
  const { locale, t, statusLabel } = useI18n();

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.ops.reconciliation")}</h1>
        <p className="muted">Balanced double-entry paise journals; PSP callbacks and cash acknowledgements remain distinct.</p>
      </header>

      <section className="grid-cards" aria-label="Reconciliation journal cards">
        {LEDGER_ITEMS.map((item) => (
          <article key={item.id} className="card">
            <div className="card-header">
              <h3>{item.id}</h3>
              <span className="badge badge-info">{statusLabel(item.status)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Reference</span>
              <span className="kv-val">{item.ref}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Settlement channel</span>
              <span className="kv-val">{item.kind}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Debit / Credit</span>
              <span className="kv-val money">
                {formatPaise(item.debitPaise, locale)} / {formatPaise(item.creditPaise, locale)}
              </span>
            </div>
          </article>
        ))}
      </section>
    </>
  );
}
