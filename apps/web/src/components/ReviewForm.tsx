"use client";

import React, { useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { OpsDecisionRequest } from "@/lib/api/generated";

interface ReviewFormProps {
  caseId: string;
  onSubmitDecision: (req: OpsDecisionRequest) => Promise<void> | void;
  submitting?: boolean;
}

export function ReviewForm({ caseId, onSubmitDecision, submitting }: ReviewFormProps) {
  const { t } = useI18n();
  const [decision, setDecision] = useState<OpsDecisionRequest["decision"]>("NEEDS_MORE_EVIDENCE");
  const [reason, setReason] = useState("");
  const [reviewerRole, setReviewerRole] = useState("QUALIFIED_AGRONOMIST");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError(t("error.validation"));
      return;
    }
    setError(null);
    await onSubmitDecision({
      case_id: caseId,
      decision,
      reason: reason.trim(),
      reviewer_role: reviewerRole,
    });
    setReason("");
  };

  return (
    <form className="card" onSubmit={handleSubmit} aria-label={t("ops.reviewFormTitle")}>
      <h3>
        {t("ops.reviewFormTitle")} · {caseId}
      </h3>
      <div className="field">
        <label htmlFor="ops-decision-select">{t("ops.decisionLabel")}</label>
        <select
          id="ops-decision-select"
          value={decision}
          onChange={(e) => setDecision(e.target.value as OpsDecisionRequest["decision"])}
        >
          <option value="APPROVED">APPROVED</option>
          <option value="NEEDS_MORE_EVIDENCE">NEEDS_MORE_EVIDENCE</option>
          <option value="REJECTED">REJECTED</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="ops-role-select">Reviewer credential scope</label>
        <select
          id="ops-role-select"
          value={reviewerRole}
          onChange={(e) => setReviewerRole(e.target.value)}
        >
          <option value="QUALIFIED_AGRONOMIST">QUALIFIED_AGRONOMIST</option>
          <option value="FPO_OPERATIONS_LEAD">FPO_OPERATIONS_LEAD</option>
          <option value="COMPLIANCE_REVIEWER">COMPLIANCE_REVIEWER</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="ops-reason-input">{t("ops.reasonLabel")}</label>
        <textarea
          id="ops-reason-input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Cite evidence ID, policy version, and basis for this audited decision"
          required
        />
      </div>
      {error && (
        <p role="alert" style={{ color: "var(--red)" }}>
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-full" disabled={submitting}>
        {t("ops.recordDecision")}
      </button>
    </form>
  );
}
