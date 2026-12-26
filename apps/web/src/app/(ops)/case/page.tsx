"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api/client";
import type { OpsQueueSnapshot } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { EvidenceCard, OfflineNotice } from "@/components";

export default function OpsCasePage() {
  const { t } = useI18n();
  const [queue, setQueue] = useState<OpsQueueSnapshot | null>(null);

  useEffect(() => {
    void apiClient.getOpsQueues().then(setQueue);
  }, []);

  const primaryCase = queue?.items[0];

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.ops.case")}</h1>
        <p className="muted">Scoped evidence inspection with strict role and purpose authorization.</p>
      </header>

      {primaryCase ? (
        <>
          <EvidenceCard
            title={`${primaryCase.case_id} · ${primaryCase.title}`}
            status={primaryCase.status}
            source={primaryCase.source_label}
            observedAt={primaryCase.observed_at}
            scope={`${primaryCase.category} · SLA ${primaryCase.sla_label}`}
            rows={[{ label: "Severity", value: primaryCase.severity }]}
            note={primaryCase.evidence_summary}
          />
          <Link href={`/review?caseId=${encodeURIComponent(primaryCase.case_id)}`} className="btn btn-full">
            {t("ops.reviewFormTitle")}
          </Link>
        </>
      ) : (
        <p className="card">{t("common.loading")}</p>
      )}
    </>
  );
}
