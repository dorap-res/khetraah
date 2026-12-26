'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n/context';

interface OfflineNoticeProps {
  isOffline: boolean;
  customMessage?: string;
}

export function OfflineNotice({ isOffline, customMessage }: OfflineNoticeProps) {
  const { t } = useI18n();
  if (!isOffline) return null;

  return (
    <div className="kr-banner kr-banner-warn" role="status" aria-live="polite" data-testid="offline-notice">
      <div className="kr-card-head">
        <strong>{t('offline.bannerTitle')}</strong>
        <span className="kr-tag kr-tag-warn">{t('offline.notSentBadge')}</span>
      </div>
      <p>{customMessage ?? t('offline.bannerBody')}</p>
    </div>
  );
}
