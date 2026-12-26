'use client';

import React from 'react';
import { AppShell } from '@/components';

export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return <AppShell role="partner">{children}</AppShell>;
}
