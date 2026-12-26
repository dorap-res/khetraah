'use client';

import React from 'react';
import Link from 'next/link';

export interface RiskBannerProps {
  title: string;
  body: string;
  severity?: 'warn' | 'error' | 'info';
  actionLabel?: string;
  actionHref?: string;
}

export function RiskBanner({
  title,
  body,
  severity = 'warn',
  actionLabel,
  actionHref,
}: RiskBannerProps) {
  const toneClass =
    severity === 'error'
      ? 'kr-alert kr-alert-error'
      : severity === 'info'
        ? 'kr-alert kr-alert-info'
        : 'kr-alert';

  return (
    <div role="alert" className={toneClass}>
      <strong>{title}</strong>
      <p>{body}</p>
      {actionLabel && actionHref ? (
        <Link href={actionHref} className="kr-btn kr-btn-primary kr-btn-full">
          {actionLabel}
        </Link>
      ) : null}
    </div>
  );
}
