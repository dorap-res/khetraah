'use client';

import React from 'react';
import type { PlanTaskSummary } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { TaskRow } from './TaskRow';

interface WorkTimelineProps {
  tasks: PlanTaskSummary[];
}

export function WorkTimeline({ tasks }: WorkTimelineProps) {
  const { t } = useI18n();

  return (
    <section aria-label={t('plan.timelineTitle')}>
      <div className="kr-card-head" style={{ marginBottom: '8px' }}>
        <h2 className="kr-h2">{t('plan.timelineTitle')}</h2>
        <span className="kr-small">{t('plan.taskCount', { count: tasks.length })}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} />
        ))}
      </div>
    </section>
  );
}
