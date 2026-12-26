'use client';

import React from 'react';
import Link from 'next/link';
import { ProviderResponseLabel, type BadgeTone } from './ProviderResponseLabel';

export interface TaskRowProps {
  icon: string;
  title: string;
  statusLabel: string;
  statusTone?: BadgeTone;
  windowLabel: string;
  detail: string;
  actionLabel: string;
  actionHref: string;
}

export function TaskRow({
  icon,
  title,
  statusLabel,
  statusTone = 'ok',
  windowLabel,
  detail,
  actionLabel,
  actionHref,
}: TaskRowProps) {
  return (
    <article className="kr-card">
      <div className="kr-card-header">
        <h3>
          <span aria-hidden="true">{icon} </span>
          {title}
        </h3>
        <ProviderResponseLabel label={statusLabel} tone={statusTone} />
      </div>
      <p>
        <strong>{windowLabel}</strong>
      </p>
      <p className="kr-muted">{detail}</p>
      <Link href={actionHref} className="kr-btn kr-btn-secondary kr-btn-full">
        {actionLabel}
      </Link>
    </article>
  );
}
