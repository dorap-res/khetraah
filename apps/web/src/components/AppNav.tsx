'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale } from '@/i18n/LocaleContext';
import type { Locale } from '@/i18n/types';
import { useFixture } from '@/state/FixtureContext';

export type WorkspaceRole = 'farmer' | 'partner' | 'ops';

const LOCALE_OPTIONS: Array<{ code: Locale; nativeLabel: string }> = [
  { code: 'mr', nativeLabel: 'मराठी' },
  { code: 'hi', nativeLabel: 'हिन्दी' },
  { code: 'en', nativeLabel: 'English' },
];

export interface AppNavProps {
  role: WorkspaceRole;
}

export function AppNav({ role }: AppNavProps) {
  const pathname = usePathname();
  const { locale, messages, setLocale } = useLocale();
  const { isOffline, setIsOffline, scenario, simulateBreakdown, resetAll } = useFixture();

  const links =
    role === 'farmer'
      ? [
          { href: '/start', label: messages.navStart, icon: '◎' },
          { href: '/home', label: messages.navHome, icon: '⌂' },
          { href: '/plan', label: messages.navPlan, icon: '▤' },
          { href: '/assistant', label: messages.navAssistant, icon: '●' },
          { href: '/support', label: messages.navSupport, icon: '?' },
        ]
      : role === 'partner'
        ? [
            { href: '/inbox', label: messages.navPartnerInbox, icon: '▤' },
            { href: '/calendar', label: messages.navPartnerCalendar, icon: '▦' },
            { href: '/intake', label: messages.navPartnerIntake, icon: '▥' },
            { href: '/records', label: messages.navPartnerRecords, icon: '▧' },
          ]
        : [
            { href: '/queue', label: messages.navOpsQueue, icon: '!' },
            { href: '/review', label: messages.navOpsReview, icon: '▧' },
            { href: '/verification', label: messages.navOpsVerification, icon: '✓' },
            { href: '/audit', label: messages.navOpsAudit, icon: '▤' },
          ];

  return (
    <header className="kr-header">
      <div className="kr-header-top">
        <Link href="/home" className="kr-brand">
          <span className="kr-brand-mark" aria-hidden="true">
            K
          </span>
          <span>{messages.appName}</span>
        </Link>

        <div className="kr-toggle-group" role="group" aria-label={messages.languageLabel}>
          {LOCALE_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              className="kr-toggle-btn"
              lang={opt.code}
              aria-pressed={locale === opt.code}
              onClick={() => setLocale(opt.code)}
            >
              {opt.nativeLabel}
            </button>
          ))}
        </div>
      </div>

      <nav className="kr-nav-row" aria-label={messages.roleLabel}>
        <Link
          href="/home"
          className="kr-nav-link"
          aria-current={role === 'farmer' ? 'page' : undefined}
        >
          {messages.roleFarmer}
        </Link>
        <Link
          href="/inbox"
          className="kr-nav-link"
          aria-current={role === 'partner' ? 'page' : undefined}
        >
          {messages.rolePartner}
        </Link>
        <Link
          href="/queue"
          className="kr-nav-link"
          aria-current={role === 'ops' ? 'page' : undefined}
        >
          {messages.roleOps}
        </Link>
      </nav>

      <nav className="kr-nav-row" aria-label={`${role} navigation`}>
        {links.map((item) => {
          const isCurrent = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className="kr-nav-link"
              aria-current={isCurrent ? 'page' : undefined}
            >
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="kr-toggle-group" aria-label="KR-001 fixture controls">
        <button
          type="button"
          className="kr-toggle-btn"
          aria-pressed={isOffline}
          onClick={() => setIsOffline(!isOffline)}
        >
          {isOffline ? messages.toggleOnline : messages.toggleOffline}
        </button>
        {scenario === 'initial' ? (
          <button type="button" className="kr-toggle-btn" onClick={simulateBreakdown}>
            {messages.simulateBreakdown}
          </button>
        ) : (
          <button type="button" className="kr-toggle-btn" onClick={resetAll}>
            {messages.resetScenario}
          </button>
        )}
      </div>
    </header>
  );
}
