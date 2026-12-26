'use client';

import React from 'react';
import { ReceiptCard } from '@/components';
import { formatPaiseToINR } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function PartnerRecordsPage() {
  const { locale, messages } = useLocale();
  const { scenario, machineState, actualPaidPaise } = useFixture();

  return (
    <>
      <h1>{messages.navPartnerRecords}</h1>

      <ReceiptCard
        repositoryNamespace="khetraah.sandbox.ledger"
        receiptRef="KR-LEDGER-001"
        statusLabel={machineState === 'COMPLETED' ? messages.statusCompleted : messages.statusConfirmed}
        statusTone={machineState === 'COMPLETED' ? 'ok' : 'info'}
        verified={machineState === 'COMPLETED'}
        details={[
          {
            label: messages.estimatedLabel,
            value: formatPaiseToINR(scenario === 'initial' ? 240000 : 270000, locale),
          },
          {
            label: messages.actualPaidLabel,
            value: formatPaiseToINR(actualPaidPaise, locale),
          },
        ]}
      />
    </>
  );
}
