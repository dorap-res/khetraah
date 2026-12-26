import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'KhetRaah · Harvest Ledger Web',
  description:
    'Typed, CI-tested UI guardrail components and staged non-lending compliance pilot enforcing KhetRaah PRD v2.0 Section 14.3 and Buildbook Section 7.',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#164C36',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
