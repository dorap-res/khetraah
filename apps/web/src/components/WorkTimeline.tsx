'use client';

import React from 'react';
import { TaskRow, type TaskRowProps } from './TaskRow';

export interface WorkTimelineProps {
  heading: string;
  tasks: Array<TaskRowProps & { id: string }>;
}

export function WorkTimeline({ heading, tasks }: WorkTimelineProps) {
  return (
    <section aria-labelledby="kr-work-timeline-heading">
      <div className="kr-card-header">
        <h2 id="kr-work-timeline-heading">{heading}</h2>
        <span className="kr-muted">{tasks.length}</span>
      </div>
      <ol className="kr-timeline">
        {tasks.map((task) => (
          <li key={task.id}>
            <TaskRow {...task} />
          </li>
        ))}
      </ol>
    </section>
  );
}
