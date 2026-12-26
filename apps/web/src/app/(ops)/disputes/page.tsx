"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { OpsCaseItem } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { CaseQueue, MeterReview, OfflineNotice } from "@/components";

export default function OpsDisputesPage() {
  const { t } = useI18n();
  const [disputes, setDisputes] = useState<OpsCaseItem[]>([]);

  useEffect(() => {
    void apiClient.getOpsQueues().then((q) => {
      setDisputes(q.items.filter((i) => i.category === "DISPUTE"));
    });
  }, []);

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.ops.disputes")}</h1>
        <p className="muted">Payment, attendance, and meter variance disputes preserving prior factual evidence.</p>
      </header>
      <CaseQueue items={disputes} />
      <MeterReview
        estimatedLabel="2.0 hours (₹2,700 cap)"
        actualLabel="2.5 hours (+0.5h variance disputed)"
        varianceNote="Variance is never auto-charged; requires explicit two-party or ops resolution."
      />
    </>
  );
}
