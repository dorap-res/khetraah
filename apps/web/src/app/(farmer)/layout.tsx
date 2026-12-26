'use client';

import React from 'react';
import { AppShell } from '@/components';

export default function FarmerLayout({ children }: { children: React.ReactNode }) {
  return <AppShell role="farmer">{children}</AppShell>;
}
