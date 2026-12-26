'use client';

import React from 'react';
import Link from 'next/link';

interface RiskBannerProps {
  title: string;
  body: string;
  severity?: 'warn' | 'error' | 'info';
  actionHref?: string;
  actionLabel?: string;
}

export function RiskBanner({
  title,
  body,
  severity = 'warn',
  actionHref,
  actionLabel,
}: RiskBannerProps) {
  const cls =
    severity === 'error'
      ? 'kr-banner kr-banner-error'
      : severity === 'info'
        ? 'kr-banner kr-banner-info'
        : 'kr-banner kr-banner-warn';

  return (
    <div className={cls} role="alert">
      <strong>{title}</strong>
      <p>{body}</p>
      {actionHref && actionLabel ? (
        <Link href={actionHref} className="kr-btn kr-btn-primary kr-btn-full">
          {actionLabel}
        </Link>
      ) : null}
    </div>
  );
}
