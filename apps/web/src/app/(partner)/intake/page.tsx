"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { WarehouseIntake } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { EvidenceCard, OfflineNotice, ReceiptCard } from "@/components";

export default function PartnerIntakePage() {
  const { t } = useI18n();
  const [intake, setIntake] = useState<WarehouseIntake | null>(null);

  useEffect(() => {
    void apiClient.getWarehouseIntake("wh_demo_001").then(setIntake);
  }, []);

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.partner.intake")}</h1>
        <p className="muted">Warehouse intake appointments are separate from official verified repository receipts.</p>
      </header>

      {intake ? (
        <>
          <EvidenceCard
            title={intake.facility_name}
            status={intake.intake_status}
            source="Partner intake queue"
            observedAt={intake.observed_at}
            scope={`${intake.commodity} · ${intake.declared_value} ${intake.declared_unit}`}
            rows={[
              { label: "Normalized weight", value: `${intake.normalized_kg} kg` },
              { label: "Capacity state", value: intake.capacity_state },
            ]}
          />
          <ReceiptCard
            reference={intake.official_receipt_ref}
            verified={intake.receipt_verified}
            status={intake.intake_status}
            commodity={intake.commodity}
            quantityLabel={`${intake.declared_value} ${intake.declared_unit}`}
          />
        </>
      ) : (
        <p className="card">{t("common.loading")}</p>
      )}
    </>
  );
}
