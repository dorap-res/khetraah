'use client';

import React, { useEffect } from 'react';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';
import { AppNav, type WorkspaceRole } from './AppNav';
import { OfflineNotice } from './OfflineNotice';

export interface AppShellProps {
  role: WorkspaceRole;
  children: React.ReactNode;
}

export function AppShell({ role, children }: AppShellProps) {
  const { messages, readbackNotice } = useLocale();
  const { isOffline } = useFixture();

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Ignore service worker registration errors in headless test contexts.
      });
    }
  }, []);

  return (
    <div className="kr-shell">
      <a href="#main-content" className="kr-skip-link">
        {messages.skipToMain}
      </a>

      <AppNav role={role} />

      <main id="main-content" className="kr-main" tabIndex={-1}>
        {isOffline ? <OfflineNotice /> : null}
        {readbackNotice ? (
          <div role="status" aria-live="polite" className="kr-quiet">
            <span aria-hidden="true">🔊 </span>
            {readbackNotice}
          </div>
        ) : null}
        {children}
      </main>

      <footer className="kr-footer">
        <p>{messages.sampleDataNotice}</p>
        <p>{messages.authBoundaryNotice}</p>
      </footer>
    </div>
  );
}
