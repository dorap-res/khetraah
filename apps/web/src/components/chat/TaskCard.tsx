"use client";
import { useSyncExternalStore, type ReactNode } from "react";

// One local action in the conversation: a draft being filled, or a receipt to act on.
// "closed" is neutral: a request the farmer cancelled is neither done nor failed.
export type StepState = "done" | "current" | "todo" | "failed" | "closed";
export interface TaskStep {
  label: string;
  state: StepState;
}
export type TaskTone = "ok" | "warn" | "closed" | "info";
export interface TaskCardProps {
  className?: string;
  icon?: ReactNode;
  title: string;
  status?: { label: string; tone: TaskTone };
  steps?: TaskStep[];
  aside?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  // "off" for a draft the farmer edits inside the conversation log, which would otherwise
  // read the whole card, then every changed amount, aloud. Its own status lines still speak.
  live?: "off";
}

export function TaskCard({
  className = "",
  icon,
  title,
  status,
  steps,
  aside,
  children,
  footer,
  live,
}: TaskCardProps) {
  return (
    <section
      aria-label={title}
      aria-live={live}
      className={`task-card ${className}`.trim()}
    >
      <div className="task-head">
        {icon && (
          <span className="task-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <div className="task-heading">
          <h3 className="task-title">{title}</h3>
          {status && (
            <span className="pill task-pill" data-tone={status.tone}>
              {status.label}
            </span>
          )}
        </div>
        {aside && <div className="task-aside">{aside}</div>}
      </div>
      {steps && steps.length > 0 && (
        // Completed steps get a neutral marker. Only the status pill can read as success.
        <ol className="task-steps">
          {steps.map((step, index) => (
            <li
              key={`${index}-${step.label}`}
              data-state={step.state}
              aria-current={step.state === "current" ? "step" : undefined}
            >
              <span className="task-mark" aria-hidden="true" />
              {step.label}
            </li>
          ))}
        </ol>
      )}
      {children}
      {footer && <div className="task-foot">{footer}</div>}
    </section>
  );
}

// A submit outlives the card that started it: another chat, another language or a trip to
// /work remounts the card while the request is still out. Its retry key stays busy until the
// answer arrives, so the new card waits instead of sending the same request alongside it.
const flying = new Set<string>();
const watchers = new Set<() => void>();
function watch(onChange: () => void) {
  watchers.add(onChange);
  return () => {
    watchers.delete(onChange);
  };
}
function mark(key: string, on: boolean) {
  if (on) flying.add(key);
  else flying.delete(key);
  watchers.forEach((onChange) => onChange());
}
// One request per retry key at a time. A key that is already out resolves to undefined.
export async function inFlight<T>(
  key: string,
  run: () => Promise<T>,
): Promise<T | undefined> {
  if (flying.has(key)) return undefined;
  mark(key, true);
  try {
    return await run();
  } finally {
    mark(key, false);
  }
}
export function useInFlight(key: string | undefined) {
  return useSyncExternalStore(
    watch,
    () => key !== undefined && flying.has(key),
    () => false,
  );
}
