'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

export interface AppShellProps {
  activeSurface: 'home' | 'farmer' | 'help' | 'provider' | 'ops';
  isOffline: boolean;
  onToggleOffline: () => void;
  children: ReactNode;
}

export function AppShell({
  activeSurface,
  isOffline,
  onToggleOffline,
  children,
}: AppShellProps) {
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true">K</span>
            <span>KhetRaah</span>
          </Link>

          <nav className="nav-links" aria-label="Primary surfaces">
            <Link
              href="/farmer"
              className="nav-link"
              aria-current={activeSurface === 'farmer' ? 'page' : undefined}
            >
              Farmer
            </Link>
            <Link
              href="/farmer/help"
              className="nav-link"
              aria-current={activeSurface === 'help' ? 'page' : undefined}
            >
              Help
            </Link>
            <Link
              href="/provider"
              className="nav-link"
              aria-current={activeSurface === 'provider' ? 'page' : undefined}
            >
              Provider
            </Link>
            <Link
              href="/ops"
              className="nav-link"
              aria-current={activeSurface === 'ops' ? 'page' : undefined}
            >
              Operations
            </Link>
            <button
              type="button"
              className={`btn ${isOffline ? 'btn-danger' : 'btn-secondary'}`}
              onClick={onToggleOffline}
              data-testid="toggle-offline-btn"
            >
              {isOffline ? 'Go online' : 'Simulate offline'}
            </button>
          </nav>
        </div>
      </header>

      <main className="shell">
        <div className="quiet-box small" data-testid="server-auth-notice">
          <strong>Route-group boundary:</strong> UI route groups isolate Farmer, Provider, and
          Operations surfaces, but never substitute for server authorization—Rust backend services
          enforce every object-level permission check.
        </div>
        {children}
      </main>
    </>
  );
}
