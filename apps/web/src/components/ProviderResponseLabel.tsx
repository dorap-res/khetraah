"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";

interface ProviderResponseLabelProps {
  providerConfirmed: boolean;
  status: string;
}

export function ProviderResponseLabel({
  providerConfirmed,
  status,
}: ProviderResponseLabelProps) {
  const { t, statusLabel } = useI18n();

  return (
    <div className="card" role="status">
      <div className="card-header">
        <strong>
          {providerConfirmed ? t("provider.confirmedLabel") : t("provider.awaitingLabel")}
        </strong>
        <span className={`badge ${providerConfirmed ? "" : "badge-warn"}`}>
          {statusLabel(status)}
        </span>
      </div>
      {!providerConfirmed && <p className="muted">{t("provider.notConfirmedNote")}</p>}
    </div>
  );
}
