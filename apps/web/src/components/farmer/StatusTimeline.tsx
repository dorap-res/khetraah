'use client';

import React from 'react';
import type { TimelineStep } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { formatIstDateTime } from '@/lib/i18n/formatters';

interface StatusTimelineProps {
  title: string;
  steps: TimelineStep[];
}

export function StatusTimeline({ title, steps }: StatusTimelineProps) {
  const { locale } = useI18n();

  return (
    <section className="kr-card" aria-label={title}>
      <h2 className="kr-h2">{title}</h2>
      <ol className="kr-timeline">
        {steps.map((step) => {
          const dotClass =
            step.state === 'DONE'
              ? 'kr-timeline-dot kr-timeline-dot-done'
              : step.state === 'CURRENT'
                ? 'kr-timeline-dot kr-timeline-dot-current'
                : step.state === 'RISK'
                  ? 'kr-timeline-dot kr-timeline-dot-risk'
                  : 'kr-timeline-dot';

          return (
            <li className="kr-timeline-item" key={step.label}>
              <span className={dotClass} aria-hidden="true" />
              <div style={{ minWidth: 0 }}>
                <strong>{step.label}</strong>
                <p className="kr-small">{step.detail}</p>
                {step.timestamp ? (
                  <p className="kr-small">{formatIstDateTime(step.timestamp, locale)}</p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
