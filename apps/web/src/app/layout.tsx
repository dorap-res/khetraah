import type { Metadata, Viewport } from 'next';
import React from 'react';
import { I18nProvider } from '@/lib/i18n/context';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: 'KhetRaah — Harvest Ledger',
  description: 'Farmer-first Harvest Ledger PWA for work planning, quotes, evidence, and offline recovery.',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#164c36',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
