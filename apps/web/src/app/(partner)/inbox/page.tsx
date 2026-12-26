'use client';

import React from 'react';
import { MeterAttendanceReview, ProviderResponseLabel } from '@/components';
import { formatPaiseToINR } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function PartnerInboxPage() {
  const { locale, messages } = useLocale();
  const {
    isOffline,
    scenario,
    machineState,
    labourState,
    simulateBreakdown,
    acceptReplacementB,
    completeMachineWork,
  } = useFixture();

  const machineStatus =
    machineState === 'CANCELLED'
      ? messages.statusCancelledBreakdown
      : machineState === 'AWAITING_PROVIDER'
        ? messages.statusAwaitingProvider
        : machineState === 'COMPLETED'
          ? messages.statusCompleted
          : messages.statusConfirmed;

  return (
    <>
      <h1>{messages.partnerInboxHeading}</h1>

      <article className="kr-card">
        <div className="kr-card-header">
          <h2>{scenario === 'initial' ? 'Provider A · Rotavator' : 'Provider B · Rotavator'}</h2>
          <ProviderResponseLabel
            label={machineStatus}
            tone={machineState === 'CONFIRMED' || machineState === 'COMPLETED' ? 'ok' : 'warn'}
          />
        </div>
        <p className="kr-muted">
          {scenario === 'initial'
            ? `Fri 9:00–11:00 am · East field · ${formatPaiseToINR(240000, locale)}`
            : `Fri 1:00–3:00 pm · Revised estimate ${formatPaiseToINR(270000, locale)}`}
        </p>

        <div className="kr-actions">
          {machineState === 'AWAITING_PROVIDER' ? (
            <button
              type="button"
              className="kr-btn kr-btn-primary"
              disabled={isOffline}
              onClick={acceptReplacementB}
            >
              {messages.partnerAcceptJobCta}
            </button>
          ) : null}

          {scenario === 'initial' && machineState === 'CONFIRMED' ? (
            <button
              type="button"
              className="kr-btn kr-btn-danger"
              disabled={isOffline}
              onClick={simulateBreakdown}
            >
              {messages.simulateBreakdown}
            </button>
          ) : null}
        </div>
      </article>

      <MeterAttendanceReview
        quotedSummary="Rotavator 2 hours · Crew A 4 workers"
        actualSummary={machineState === 'COMPLETED' ? '2 hours acknowledged' : `Crew A: ${labourState}`}
        isOffline={isOffline}
        canAcknowledge={machineState === 'CONFIRMED' && scenario === 'replacement_accepted'}
        onAcknowledge={completeMachineWork}
      />
    </>
  );
}
