"use client";

import { type MouseEventHandler, type ReactNode, useId } from "react";

export type EntityActionVariant = "primary" | "secondary" | "danger";

export interface EntityAction {
  id?: string;
  label: string;
  onClick: MouseEventHandler<HTMLButtonElement>;
  variant?: EntityActionVariant;
  disabled?: boolean;
}

export type StatusPillTone = "ok" | "closed" | "warn" | "invite";

export interface EntityStatusPill {
  label: string;
  tone: StatusPillTone;
}

export interface EntityActionCardProps {
  title: string;
  headingLevel: "h3" | "h4";
  disambiguator?: string;
  statusPill?: EntityStatusPill;
  metadata?: ReactNode;
  actions?: EntityAction[];
}

const ACTION_VARIANT_CLASS: Record<EntityActionVariant, string> = {
  primary: "btn",
  secondary: "btn btn-secondary",
  danger: "btn btn-danger",
};

const PILL_TONE_CLASS: Record<StatusPillTone, string> = {
  ok: "pill pill-ok",
  closed: "pill pill-closed",
  warn: "pill pill-warn",
  invite: "pill pill-invite",
};

export function EntityActionCard({
  title,
  headingLevel,
  disambiguator,
  statusPill,
  metadata,
  actions = [],
}: EntityActionCardProps) {
  const baseId = useId();
  const headingId = `${baseId}-heading`;
  const HeadingTag = headingLevel;
  const trimmedDisambiguator = disambiguator?.trim();

  return (
    <article className="list-item" aria-labelledby={headingId}>
      <div className="entity-card-header">
        <HeadingTag id={headingId} className="entity-card-title">
          {title}
          {trimmedDisambiguator ? (
            <span className="sr-only"> ({trimmedDisambiguator})</span>
          ) : null}
        </HeadingTag>
        {statusPill ? (
          <span className={PILL_TONE_CLASS[statusPill.tone]}>
            {statusPill.label}
          </span>
        ) : null}
      </div>
      {metadata ? <div className="muted">{metadata}</div> : null}
      {actions.length > 0 ? (
        <div className="btn-row">
          {actions.map((action, index) => {
            const labelId = `${baseId}-action-${index}`;
            const variant = action.variant ?? "primary";
            return (
              <button
                key={action.id ?? `${action.label}-${index}`}
                type="button"
                className={ACTION_VARIANT_CLASS[variant]}
                aria-labelledby={`${labelId} ${headingId}`}
                onClick={action.onClick}
                disabled={action.disabled}
              >
                <span id={labelId}>{action.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </article>
  );
}
