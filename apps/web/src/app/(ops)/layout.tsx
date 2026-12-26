'use client';

import React from 'react';
import { AppShell } from '@/components';

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return <AppShell role="ops">{children}</AppShell>;
}
