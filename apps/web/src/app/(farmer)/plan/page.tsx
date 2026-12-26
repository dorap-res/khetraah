"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { WorkPlan } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { OfflineNotice, PlanSummary, RiskBanner, WorkTimeline } from "@/components";

export default function FarmerPlanPage() {
  const { t } = useI18n();
  const { isOffline } = useAppSession();
  const [plan, setPlan] = useState<WorkPlan | null>(null);
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    void apiClient.getPlan("plan_demo_001").then(setPlan);
  }, []);

  const handleConfirmIndividual = async (taskId: string) => {
    if (!plan) return;
    if (isOffline) {
      setFeedback(t("error.network"));
      return;
    }
    setBusyTask(taskId);
    setFeedback(null);
    try {
      const updated = await apiClient.confirmPlanTask(
        plan.plan_id,
        taskId,
        { expected_revision: plan.revision, acknowledged_impact: true },
        `plan-confirm-${plan.plan_id}-${taskId}-rev${plan.revision}`
      );
      setPlan(updated);
      setFeedback(`${t("plan.taskConfirmed")} (${taskId})`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : t("error.validation"));
    } finally {
      setBusyTask(null);
    }
  };

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("plan.title")}</h1>
        <p className="muted">{t("plan.subtitle")}</p>
      </header>

      {feedback && (
        <div className="banner banner-info" role="status">
          <strong>{feedback}</strong>
        </div>
      )}

      {plan ? (
        <>
          <PlanSummary plan={plan} />
          {plan.tasks.some((task) => task.risk !== "NONE") && (
            <RiskBanner
              title={t("risk.PREDECESSOR_RISK")}
              detail={t("plan.individualConfirmRule")}
            />
          )}
          <WorkTimeline
            tasks={plan.tasks}
            onConfirmIndividual={handleConfirmIndividual}
            disabled={busyTask !== null}
          />
        </>
      ) : (
        <p className="card">{t("common.loading")}</p>
      )}
    </>
  );
}
