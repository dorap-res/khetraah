import React from 'react';
import { FarmerShell } from '@/components/shared/FarmerShell';
import { RoleDeferredNotice } from '@/components/shared/RoleDeferredNotice';

export default function PartnerDeferredPage() {
  return (
    <FarmerShell>
      <RoleDeferredNotice roleName="Partner" />
    </FarmerShell>
  );
}
