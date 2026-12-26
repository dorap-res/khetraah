import React from 'react';
import { FarmerShell } from '@/components/shared/FarmerShell';

export default function FarmerGroupLayout({ children }: { children: React.ReactNode }) {
  return <FarmerShell>{children}</FarmerShell>;
}
