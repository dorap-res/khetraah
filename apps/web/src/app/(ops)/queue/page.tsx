"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { OpsQueueSnapshot } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { CaseQueue, OfflineNotice } from "@/components";

export default function OpsQueuePage() {
  const { t } = useI18n();
  const [queue, setQueue] = useState<OpsQueueSnapshot | null>(null);

  useEffect(() => {
    void apiClient.getOpsQueues().then(setQueue);
  }, []);

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("ops.queueTitle")}</h1>
        <p className="muted">Inspect pending soil reports, seed checks, partner verifications, and payment disputes.</p>
      </header>

      {queue ? (
        <>
          <section className="grid-metrics" aria-label="Operations metrics">
            <div className="metric-box">
              <strong>{queue.dependency_risks}</strong>
              <span className="muted">{t("risk.PREDECESSOR_RISK")}</span>
            </div>
            <div className="metric-box">
              <strong>{queue.evidence_cases}</strong>
              <span className="muted">Evidence cases</span>
            </div>
            <div className="metric-box">
              <strong>{queue.open_disputes}</strong>
              <span className="muted">{t("nav.ops.disputes")}</span>
            </div>
          </section>
          <CaseQueue items={queue.items} />
        </>
      ) : (
        <p className="card">{t("common.loading")}</p>
      )}
    </>
  );
}
