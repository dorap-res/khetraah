"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";

interface ReceiptCardProps {
  reference: string;
  verified: boolean;
  status: string;
  commodity?: string;
  quantityLabel?: string;
}

export function ReceiptCard({
  reference,
  verified,
  status,
  commodity,
  quantityLabel,
}: ReceiptCardProps) {
  const { t, statusLabel } = useI18n();

  return (
    <section className="card" aria-label={t("receipt.title")}>
      <div className="card-header">
        <h3>{t("receipt.title")}</h3>
        <span className={`badge ${verified ? "" : "badge-warn"}`}>
          {statusLabel(status)}
        </span>
      </div>
      <div className="kv-row">
        <span className="kv-key">{t("receipt.referenceLabel")}</span>
        <span className="kv-val">{reference}</span>
      </div>
      {commodity && (
        <div className="kv-row">
          <span className="kv-key">Commodity</span>
          <span className="kv-val">{commodity}</span>
        </div>
      )}
      {quantityLabel && (
        <div className="kv-row">
          <span className="kv-key">Quantity</span>
          <span className="kv-val">{quantityLabel}</span>
        </div>
      )}
      {!verified && <p className="quiet-box">{t("receipt.notIssuedNote")}</p>}
      <p className="muted">{t("receipt.noPlatformFunds")}</p>
    </section>
  );
}
