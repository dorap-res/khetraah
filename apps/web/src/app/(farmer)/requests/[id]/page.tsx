'use client';

import React from 'react';
import { MeterAttendanceReview, ReceiptCard, StatusTimeline, SupportButton } from '@/components';
import { formatPaiseToINR } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function RequestDetailPage() {
  const { locale, messages } = useLocale();
  const { isOffline, machineState, actualPaidPaise, completeMachineWork } = useFixture();

  return (
    <>
      <h1>{messages.serviceMachine}</h1>

      <StatusTimeline
        heading={messages.workTimelineHeading}
        steps={[
          {
            id: 's1',
            title: messages.termsHeading,
            detail: messages.consentHeading,
            state: 'done',
          },
          {
            id: 's2',
            title:
              machineState === 'AWAITING_PROVIDER'
                ? messages.statusAwaitingProvider
                : messages.statusConfirmed,
            detail: messages.termsDisclaimer,
            state: machineState === 'COMPLETED' ? 'done' : 'current',
          },
          {
            id: 's3',
            title: messages.meterHeading,
            detail: messages.meterVarianceWarning,
            state: machineState === 'COMPLETED' ? 'done' : 'upcoming',
          },
        ]}
      />

      <MeterAttendanceReview
        quotedSummary="2 hours · Rotavator + operator"
        actualSummary={machineState === 'COMPLETED' ? '2 hours acknowledged' : 'Pending completion'}
        hasVariance={false}
        isOffline={isOffline}
        canAcknowledge={machineState === 'CONFIRMED'}
        onAcknowledge={completeMachineWork}
      />

      <ReceiptCard
        repositoryNamespace="khetraah.sandbox.jobs"
        receiptRef="KR-JOB-001"
        statusLabel={machineState === 'COMPLETED' ? messages.statusCompleted : messages.statusConfirmed}
        statusTone={machineState === 'COMPLETED' ? 'ok' : 'info'}
        verified={machineState === 'COMPLETED'}
        details={[
          { label: messages.actualPaidLabel, value: formatPaiseToINR(actualPaidPaise, locale) },
        ]}
      />

      <SupportButton />
    </>
  );
}
