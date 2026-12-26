"use client";

import React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { formatPaise, formatSignedDeltaPaise } from "@/lib/format/money";
import type { PlanTask } from "@/lib/api/generated";

interface TaskRowProps {
  task: PlanTask;
  onConfirmIndividual?: (taskId: string) => Promise<void> | void;
  disabled?: boolean;
}

export function TaskRow({ task, onConfirmIndividual, disabled }: TaskRowProps) {
  const { locale, t, statusLabel, riskLabel } = useI18n();
  const isError = task.state === "CANCELLED";
  const isWarn = task.risk !== "NONE" || task.state === "AWAITING_PROVIDER" || task.state === "NEEDS_CORRECTION";

  return (
    <article className="card" aria-label={task.title}>
      <div className="card-header">
        <div>
          <h3>{task.title}</h3>
          <p className="muted">{task.window_label}</p>
        </div>
        <div className="btn-row">
          <span className={`badge ${isError ? "badge-error" : isWarn ? "badge-warn" : ""}`}>
            {statusLabel(task.state)}
          </span>
          {task.risk !== "NONE" && (
            <span className="badge badge-warn">{riskLabel(task.risk)}</span>
          )}
        </div>
      </div>

      <p>{task.detail}</p>

      <div className="kv-row">
        <span className="kv-key">{t("plan.estimated")}</span>
        <span className="kv-val money">
          {formatPaise(task.estimated_paise, locale)}
          {task.quote_delta_paise ? ` (${formatSignedDeltaPaise(task.quote_delta_paise, locale)})` : ""}
        </span>
      </div>

      <div className="btn-row">
        <Link href={task.href} className="btn btn-secondary">
          {t("common.openDetail")}
        </Link>

        {task.requires_individual_confirmation && onConfirmIndividual && (
          <button
            type="button"
            className="btn"
            disabled={disabled || task.confirmed_by_farmer}
            onClick={() => onConfirmIndividual(task.id)}
          >
            {task.confirmed_by_farmer ? t("plan.taskConfirmed") : t("plan.confirmThisTask")}
          </button>
        )}
      </div>
    </article>
  );
}
