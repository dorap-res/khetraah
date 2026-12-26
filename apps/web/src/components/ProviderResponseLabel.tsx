'use client';

import React from 'react';

export type BadgeTone = 'ok' | 'warn' | 'error' | 'info';

export interface ProviderResponseLabelProps {
  label: string;
  tone?: BadgeTone;
}

export function ProviderResponseLabel({ label, tone = 'ok' }: ProviderResponseLabelProps) {
  const cls =
    tone === 'warn'
      ? 'kr-badge kr-badge-warn'
      : tone === 'error'
        ? 'kr-badge kr-badge-error'
        : tone === 'info'
          ? 'kr-badge kr-badge-info'
          : 'kr-badge';

  return <span className={cls}>{label}</span>;
}
