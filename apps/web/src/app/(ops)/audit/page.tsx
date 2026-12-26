'use client';

import React from 'react';
import { Audit } from '@/components';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function OpsAuditPage() {
  const { messages } = useLocale();
  const { auditEvents } = useFixture();

  return (
    <>
      <h1>{messages.opsAuditHeading}</h1>
      <Audit events={auditEvents} />
    </>
  );
}
