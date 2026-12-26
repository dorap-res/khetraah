'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n/context';

const NAV_ITEMS = [
  { href: '/home', labelKey: 'nav.home', symbol: '⌂' },
  { href: '/plan', labelKey: 'nav.plan', symbol: '▤' },
  { href: '/assistant', labelKey: 'nav.assistant', symbol: '●' },
  { href: '/support', labelKey: 'nav.support', symbol: '?' },
] as const;

export function AppNav() {
  const pathname = usePathname();
  const { t } = useI18n();

  return (
    <nav className="kr-appnav" aria-label="Farmer navigation">
      {NAV_ITEMS.map((item) => {
        const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className="kr-appnav-link"
            aria-current={isActive ? 'page' : undefined}
          >
            <span aria-hidden="true">{item.symbol}</span>
            <span>{t(item.labelKey)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
