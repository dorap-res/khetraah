"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { apiClient } from "@/lib/api/client";
import type { FinanceCase } from "@/lib/api/generated";
import { isApprovedExternalUrl } from "@/lib/security/deeplink";
import { useI18n } from "@/lib/i18n";
import { OfflineNotice, ReceiptCard, RiskBanner, SupportButton } from "@/components";

export default function FarmerFinancePage() {
  const params = useParams<{ id: string }>();
  const financeId = params?.id ?? "fin_demo_001";
  const { t, statusLabel } = useI18n();
  const [fin, setFin] = useState<FinanceCase | null>(null);

  useEffect(() => {
    void apiClient.getFinanceCase(financeId).then(setFin);
  }, [financeId]);

  if (!fin) return <p className="card">{t("common.loading")}</p>;

  const safeLenderUrl = isApprovedExternalUrl(fin.approved_lender_url, "LENDER");

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>Finance referral &amp; KFS</h1>
        <p className="muted">{t("receipt.noPlatformFunds")}</p>
      </header>

      <RiskBanner
        title={statusLabel(fin.referral_status)}
        detail="No outbound lender referral is allowed until an official warehouse receipt is verified and a regulated entity is approved."
      />

      <ReceiptCard
        reference={fin.verified_receipt ? "VERIFIED_OFFICIAL_RECEIPT" : "NO_VERIFIED_RECEIPT"}
        verified={fin.verified_receipt}
        status={fin.referral_status}
      />

      <section className="card">
        <h2>Regulated partner gate</h2>
        <div className="kv-row">
          <span className="kv-key">Regulated partner approved</span>
          <span className="kv-val">{fin.regulated_partner_approved ? "Yes" : "No (gate closed)"}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Platform handles lender funds</span>
          <span className="kv-val">{fin.funds_handled_by_platform ? "Yes" : "No"}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Actual offers available</span>
          <span className="kv-val">{fin.offers.length}</span>
        </div>
        {safeLenderUrl && (
          <a
            href={fin.approved_lender_url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-full"
          >
            Official lender KFS information (allowlisted URL)
          </a>
        )}
      </section>

      <SupportButton />
    </>
  );
}
