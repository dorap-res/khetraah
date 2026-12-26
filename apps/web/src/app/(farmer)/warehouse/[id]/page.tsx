"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { apiClient } from "@/lib/api/client";
import type { WarehouseIntake } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import {
  EvidenceCard,
  OfflineNotice,
  ReceiptCard,
  RiskBanner,
  StatusTimeline,
  SupportButton,
} from "@/components";

export default function FarmerWarehousePage() {
  const params = useParams<{ id: string }>();
  const warehouseId = params?.id ?? "wh_demo_001";
  const { t } = useI18n();
  const [intake, setIntake] = useState<WarehouseIntake | null>(null);

  useEffect(() => {
    void apiClient.getWarehouseIntake(warehouseId).then(setIntake);
  }, [warehouseId]);

  if (!intake) return <p className="card">{t("common.loading")}</p>;

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>Warehouse intake &amp; receipt</h1>
        <p className="muted">Intake appointment, official warehouse receipt, and finance referral are strictly separate.</p>
      </header>

      {intake.capacity_state === "STALE" && (
        <RiskBanner
          title="Capacity snapshot is stale"
          detail="Stale capacity permits inquiry only. The warehouse partner must confirm actual availability."
        />
      )}

      <EvidenceCard
        title={intake.facility_name}
        status={intake.intake_status}
        source="Warehouse capacity snapshot"
        observedAt={intake.observed_at}
        scope={`${intake.commodity} · ${intake.capacity_state}`}
        rows={[
          { label: "Declared quantity", value: `${intake.declared_value} ${intake.declared_unit}` },
          { label: "Normalized weight", value: `${intake.normalized_kg} kg` },
        ]}
      />

      <ReceiptCard
        reference={intake.official_receipt_ref}
        verified={intake.receipt_verified}
        status={intake.intake_status}
        commodity={intake.commodity}
        quantityLabel={`${intake.declared_value} ${intake.declared_unit} (${intake.normalized_kg} kg)`}
      />

      <section className="card">
        <h2>Storage workflow</h2>
        <StatusTimeline
          steps={[
            { key: "intake", label: "1. Intake inquiry", detail: "Warehouse confirms slot and weighment", state: "CURRENT" },
            { key: "receipt", label: "2. Official receipt", detail: "Verified only via authorized repository", state: "PENDING" },
            { key: "finance", label: "3. Regulated lender", detail: "Requires verified receipt and approved partner", state: "PENDING" },
          ]}
        />
        <Link href="/finance/fin_demo_001" className="btn btn-secondary btn-full">
          View finance referral status
        </Link>
      </section>

      <SupportButton />
    </>
  );
}
