'use client';

import React from 'react';

export interface StatusStep {
  id: string;
  title: string;
  detail: string;
  state: 'done' | 'current' | 'upcoming';
}

export interface StatusTimelineProps {
  heading: string;
  steps: StatusStep[];
}

export function StatusTimeline({ heading, steps }: StatusTimelineProps) {
  return (
    <section className="kr-card" aria-label={heading}>
      <h2>{heading}</h2>
      <ol className="kr-timeline">
        {steps.map((step) => {
          const stepCls =
            step.state === 'done'
              ? 'kr-step kr-step-done'
              : step.state === 'current'
                ? 'kr-step kr-step-current'
                : 'kr-step';

          return (
            <li
              key={step.id}
              className={stepCls}
              aria-current={step.state === 'current' ? 'step' : undefined}
            >
              <span className="kr-step-dot" aria-hidden="true" />
              <div>
                <strong>{step.title}</strong>
                <p className="kr-muted">{step.detail}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
