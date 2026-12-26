'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n/context';

interface ProviderResponseLabelProps {
  providerConfirmed: boolean;
  statusCode: string;
}

export function ProviderResponseLabel({
  providerConfirmed,
  statusCode,
}: ProviderResponseLabelProps) {
  const { t, statusLabel } = useI18n();

  return (
    <div
      className={providerConfirmed ? 'kr-tag' : 'kr-tag kr-tag-warn'}
      role="status"
      aria-live="polite"
    >
      <span>
        {providerConfirmed ? t('request.providerConfirmed') : t('request.awaitingProvider')}
      </span>
      <span className="sr-only"> ({statusLabel(statusCode)})</span>
    </div>
  );
}
