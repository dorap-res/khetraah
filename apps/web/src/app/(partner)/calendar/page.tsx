'use client';

import React from 'react';
import { PartnerAvailability } from '@/components';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function PartnerCalendarPage() {
  const { messages } = useLocale();
  const { scenario, machineState } = useFixture();

  const slots = [
    {
      id: 'slot_a',
      windowLabel: 'Fri 9:00–11:00 am (IST)',
      assetName: 'Provider A · Rotavator',
      status: scenario === 'initial' ? messages.statusConfirmed : messages.statusCancelledBreakdown,
      tone: (scenario === 'initial' ? 'ok' : 'warn') as 'ok' | 'warn',
    },
    {
      id: 'slot_b',
      windowLabel: 'Fri 1:00–3:00 pm (IST)',
      assetName: 'Provider B · Rotavator',
      status:
        machineState === 'AWAITING_PROVIDER'
          ? messages.statusAwaitingProvider
          : scenario === 'replacement_accepted' || machineState === 'COMPLETED'
            ? messages.statusConfirmed
            : 'Proposed replacement',
      tone: (machineState === 'AWAITING_PROVIDER' ? 'warn' : 'info') as 'warn' | 'info',
    },
    {
      id: 'slot_crew',
      windowLabel: 'Sat 8:00 am–4:00 pm (IST)',
      assetName: 'Crew A · 4 / 6 workers',
      status: messages.statusConfirmed,
      tone: 'ok' as const,
    },
  ];

  return (
    <>
      <h1>{messages.partnerAvailabilityHeading}</h1>
      <PartnerAvailability slots={slots} />
    </>
  );
}
