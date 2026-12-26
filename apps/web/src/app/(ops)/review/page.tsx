"use client";

import React, { Suspense, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api/client";
import type { AuditEntry, OpsCaseItem, OpsDecisionRequest } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { EvidenceCard, OfflineNotice } from "@/components";

// Lazy-load ReviewForm to keep initial shell bundle compact
const ReviewForm = dynamic(
  () => import("@/components/ReviewForm").then((m) => m.ReviewForm),
  { ssr: false, loading: () => <div className="card">Loading review form…</div> }
);

function OpsReviewContent() {
  const searchParams = useSearchParams();
  const requestedCaseId = searchParams.get("caseId") ?? "KR-1043";
  const { t } = useI18n();
  const { isOffline } = useAppSession();

  const [caseItem, setCaseItem] = useState<OpsCaseItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recorded, setRecorded] = useState<AuditEntry | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    void apiClient.getOpsQueues().then((q) => {
      const found = q.items.find((i) => i.case_id === requestedCaseId) ?? q.items[0] ?? null;
      setCaseItem(found);
    });
  }, [requestedCaseId]);

  const handleDecision = async (req: OpsDecisionRequest) => {
    if (isOffline) {
      setErrorMsg(t("error.network"));
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const entry = await apiClient.submitOpsDecision(req, `ops-dec-${req.case_id}-${Date.now()}`);
      setRecorded(entry);
      const q = await apiClient.getOpsQueues();
      const updated = q.items.find((i) => i.case_id === req.case_id) ?? null;
      if (updated) setCaseItem(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("error.validation"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.ops.review")}</h1>
        <p className="muted">Qualified reviewers verify provenance and record reasoned, immutable audit decisions.</p>
      </header>

      {caseItem ? (
        <>
          <EvidenceCard
            title={`${caseItem.case_id} · ${caseItem.title}`}
            status={caseItem.status}
            source={caseItem.source_label}
            observedAt={caseItem.observed_at}
            scope={`${caseItem.category} · SLA ${caseItem.sla_label}`}
            rows={[{ label: "Severity", value: caseItem.severity }]}
            note={caseItem.evidence_summary}
          />
          <ReviewForm
            caseId={caseItem.case_id}
            onSubmitDecision={handleDecision}
            submitting={submitting}
          />
        </>
      ) : (
        <p className="card">{t("common.loading")}</p>
      )}

      {errorMsg && (
        <div className="banner banner-error" role="alert">
          <strong>{errorMsg}</strong>
        </div>
      )}

      {recorded && (
        <div className="banner banner-info" role="status">
          <strong>
            Audited decision recorded: {recorded.action} ({recorded.event_id})
          </strong>
          <p>{recorded.reason}</p>
        </div>
      )}
    </>
  );
}

export default function OpsReviewPage() {
  return (
    <Suspense fallback={<p className="card">Loading review workspace…</p>}>
      <OpsReviewContent />
    </Suspense>
  );
}
