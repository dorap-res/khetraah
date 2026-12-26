import type { Metadata, Viewport } from 'next';
import '@/styles/globals.css';
import { LocaleProvider } from '@/i18n/LocaleContext';
import { FixtureProvider } from '@/state/FixtureContext';

export const metadata: Metadata = {
  title: 'KhetRaah · Harvest Ledger',
  description: 'Accessible farmer, partner, and operations field work network.',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#164C36',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <LocaleProvider>
          <FixtureProvider>{children}</FixtureProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
