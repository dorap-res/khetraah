'use client';

import React from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n/context';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';
import { AppNav, OfflineNotice } from '@/components/farmer';

export function FarmerShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { isOffline } = useNetworkStatus();

  return (
    <div className="kr-shell">
      <a href="#main-content" className="skip-link">
        {t('app.skipToMain')}
      </a>
      <header className="kr-header">
        <Link href="/home" className="kr-brand">
          <span className="kr-mark" aria-hidden="true">
            K
          </span>
          <span>
            <span className="kr-brand-title" style={{ display: 'block' }}>
              {t('app.name')}
            </span>
            <span className="kr-brand-sub">{t('app.tagline')}</span>
          </span>
        </Link>
        <div className="kr-header-actions">
          <Link href="/profile" className="kr-btn kr-btn-secondary">
            {t('nav.profile')}
          </Link>
        </div>
      </header>

      <main id="main-content" className="kr-main" tabIndex={-1}>
        <OfflineNotice isOffline={isOffline} />
        {children}
      </main>

      <footer className="kr-footer-note">{t('app.sandboxNotice')}</footer>
      <AppNav />
    </div>
  );
}
