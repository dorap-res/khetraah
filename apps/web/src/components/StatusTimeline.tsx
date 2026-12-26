"use client";

import React from "react";
import type { StatusStep } from "@/lib/api/generated";

export function StatusTimeline({ steps }: { steps: StatusStep[] }) {
  return (
    <ol className="timeline" aria-label="Status timeline">
      {steps.map((step) => {
        const dotClass =
          step.state === "DONE"
            ? "done"
            : step.state === "CURRENT"
              ? "current"
              : step.state === "BLOCKED"
                ? "blocked"
                : "";
        return (
          <li key={step.key} className="timeline-item">
            <span className={`timeline-dot ${dotClass}`} aria-hidden="true" />
            <div>
              <strong>{step.label}</strong>
              <p className="muted">{step.detail}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
