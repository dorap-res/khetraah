"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { apiClient } from "@/lib/api/client";
import type { QuoteSnapshot, WorkRequest } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import {
  AttendanceReview,
  OfflineNotice,
  QuoteComparison,
  StatusTimeline,
  SupportButton,
} from "@/components";

export default function FarmerRequestDetailPage() {
  const params = useParams<{ id: string }>();
  const requestId = params?.id ?? "req_machine_001";
  const { t, statusLabel } = useI18n();
  const [reqData, setReqData] = useState<WorkRequest | null>(null);
  const [quotes, setQuotes] = useState<QuoteSnapshot[]>([]);

  useEffect(() => {
    void apiClient.getRequest(requestId).then(async (r) => {
      setReqData(r);
      const loaded = await Promise.all(
        r.quote_ids.map((qid) => apiClient.getQuote(qid).catch(() => null))
      );
      setQuotes(loaded.filter((q): q is QuoteSnapshot => q !== null));
    });
  }, [requestId]);

  if (!reqData) {
    return <p className="card">{t("common.loading")}</p>;
  }

  return (
    <>
      <OfflineNotice />
      <header className="card">
        <div className="card-header">
          <div>
            <h1>{reqData.title}</h1>
            <p className="muted">
              {reqData.plot_label} · {reqData.window_label}
            </p>
          </div>
          <span className="badge badge-warn">{statusLabel(reqData.status)}</span>
        </div>
        <StatusTimeline steps={reqData.steps} />
      </header>

      {quotes.length > 0 && <QuoteComparison quotes={quotes} />}

      {reqData.skill === "LABOUR" && (
        <AttendanceReview
          estimatedLabel="4 workers · 8 hours (₹2,240 fixed)"
          actualLabel="Pending two-party arrival & attendance check"
        />
      )}

      <SupportButton />
    </>
  );
}
