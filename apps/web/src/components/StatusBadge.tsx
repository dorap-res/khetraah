"use client";

import {
  statusPillClass,
  statusSymbol,
  statusTone,
  type StatusTone,
} from "../lib/statusTone";

export interface StatusBadgeProps {
  status: string;
  label?: string;
  tone?: StatusTone;
  className?: string;
}

export function StatusBadge({
  status,
  label,
  tone,
  className,
}: StatusBadgeProps) {
  const resolvedTone = tone ?? statusTone(status);
  const displayLabel = (label ?? status).trim() || "UNKNOWN";
  const classes = ["pill", statusPillClass(resolvedTone), className]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={classes} data-status-tone={resolvedTone}>
      <span className="pill-icon" aria-hidden="true">
        {statusSymbol(resolvedTone)}
      </span>
      <span>{displayLabel}</span>
    </span>
  );
}
