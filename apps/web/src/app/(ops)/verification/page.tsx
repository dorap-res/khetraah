"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import { OfflineNotice, Verification } from "@/components";

const VERIFICATION_ITEMS = [
  {
    id: "ver_prov_b",
    entity: "Provider B · Sample CHC",
    category: "MACHINERY",
    status: "APPROVED",
    scope: "Khed zone · Rotavator (asset_b)",
    expiry: "2027-06-30",
  },
  {
    id: "ver_seed_reg",
    entity: "Authorized Seed Registry (SATHI)",
    category: "SOURCE_ADAPTER",
    status: "SOURCE_UNAVAILABLE",
    scope: "Read-only lot lookup · not connected",
    expiry: "Pending approval",
  },
  {
    id: "ver_lender",
    entity: "Regulated Lender Connector",
    category: "FINANCE_RE",
    status: "NO_OUTBOUND_REFERRAL",
    scope: "RBI Digital Lending gate closed in sandbox",
    expiry: "Pending legal signoff",
  },
];

export default function OpsVerificationPage() {
  const { t } = useI18n();

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("ops.verificationTitle")}</h1>
        <p className="muted">Dual-control partner and source verification status with explicit expiry.</p>
      </header>
      <Verification items={VERIFICATION_ITEMS} />
    </>
  );
}
