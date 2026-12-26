'use client';

import React from 'react';
import { useLocale } from '@/i18n/LocaleContext';

export function OfflineNotice() {
  const { messages } = useLocale();

  return (
    <div role="alert" className="kr-alert kr-alert-error" data-testid="offline-notice">
      <strong>{messages.offlineBannerTitle}</strong>
      <p>{messages.offlineBannerBody}</p>
    </div>
  );
}
