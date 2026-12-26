import React from 'react';
import { FarmerShell } from '@/components/shared/FarmerShell';
import { RoleDeferredNotice } from '@/components/shared/RoleDeferredNotice';

export default function OpsDeferredPage() {
  return (
    <FarmerShell>
      <RoleDeferredNotice roleName="FPO / Operations" />
    </FarmerShell>
  );
}
