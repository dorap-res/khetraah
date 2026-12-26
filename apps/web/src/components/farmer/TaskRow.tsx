'use client';

import React from 'react';
import Link from 'next/link';
import type { PlanTaskSummary } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { formatPaiseDelta } from '@/lib/i18n/formatters';

interface TaskRowProps {
  task: PlanTaskSummary;
}

export function TaskRow({ task }: TaskRowProps) {
  const { locale, statusLabel } = useI18n();
  const isRisk = task.risk !== 'NONE';
  const tagClass =
    task.state === 'CANCELLED'
      ? 'kr-tag kr-tag-error'
      : isRisk || task.state === 'AWAITING_PROVIDER' || task.state === 'NEEDS_CORRECTION'
        ? 'kr-tag kr-tag-warn'
        : 'kr-tag';

  return (
    <article className="kr-card" aria-label={task.title}>
      <div className="kr-card-head">
        <h3 className="kr-h3">{task.title}</h3>
        <span className={tagClass}>{statusLabel(task.state)}</span>
      </div>
      <p>
        <strong>{task.window_label}</strong>
      </p>
      <p className="kr-muted">{task.detail}</p>
      {typeof task.quote_delta_paise === 'number' && task.quote_delta_paise !== 0 ? (
        <span className="kr-tag kr-tag-warn kr-money">
          {formatPaiseDelta(task.quote_delta_paise, locale)}
        </span>
      ) : null}
      <Link href={task.action_href} className="kr-btn kr-btn-link">
        {task.action_label}
      </Link>
    </article>
  );
}
