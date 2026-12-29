"use client";
import type { ReactNode } from "react";
import {
  CheckCircle,
  Info,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";

export interface NoticeAction {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  primary?: boolean;
}

const ICONS = {
  error: WarningCircle,
  warn: Warning,
  info: Info,
  ok: CheckCircle,
};

// A message with its next steps. The element carrying the live role also holds the text,
// so the whole notice is announced and found as one region. Only one error notice should
// be on screen at a time; in-card errors use role="status" instead.
export function Notice({
  tone,
  children,
  actions = [],
  onDismiss,
  live,
}: {
  tone: "error" | "warn" | "info" | "ok";
  children: ReactNode;
  actions?: NoticeAction[];
  onDismiss?: () => void;
  live?: "alert" | "status" | "off";
}) {
  const { ui } = useLocale();
  const role = live ?? (tone === "error" ? "alert" : "status");
  const Icon = ICONS[tone];
  // The primary step comes first. Array.sort is stable, so the rest keep their order.
  const steps = [...actions].sort(
    (a, b) => Number(!!b.primary) - Number(!!a.primary),
  );
  const classes = ["notice", `notice-${tone}`];
  if (tone === "error") classes.push("field-error");
  if (steps.length) classes.push("notice-has-actions");
  if (onDismiss) classes.push("notice-dismissible");
  return (
    <div
      role={role === "off" ? undefined : role}
      className={classes.join(" ")}
    >
      <Icon className="notice-icon" weight="fill" aria-hidden="true" />
      <div className="notice-text">{children}</div>
      {steps.length > 0 && (
        <div className="notice-actions">
          {steps.map((step, index) => (
            <button
              key={`${index}:${step.label}`}
              type="button"
              className={step.primary ? "btn" : "btn btn-secondary"}
              onClick={step.onClick}
            >
              {step.icon}
              {step.label}
            </button>
          ))}
        </div>
      )}
      {onDismiss && (
        <button
          type="button"
          className="notice-dismiss"
          aria-label={ui.dismiss}
          title={ui.dismiss}
          onClick={onDismiss}
        >
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
