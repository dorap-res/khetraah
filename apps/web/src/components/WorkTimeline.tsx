"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import { TaskRow } from "./TaskRow";
import type { PlanTask } from "@/lib/api/generated";

interface WorkTimelineProps {
  tasks: PlanTask[];
  onConfirmIndividual?: (taskId: string) => Promise<void> | void;
  disabled?: boolean;
}

export function WorkTimeline({ tasks, onConfirmIndividual, disabled }: WorkTimelineProps) {
  const { t } = useI18n();

  return (
    <section aria-label={t("plan.title")} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <p className="quiet-box">{t("plan.individualConfirmRule")}</p>
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          onConfirmIndividual={onConfirmIndividual}
          disabled={disabled}
        />
      ))}
    </section>
  );
}
