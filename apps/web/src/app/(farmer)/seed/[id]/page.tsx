'use client';

import React from 'react';
import { EvidenceCard, SupportButton } from '@/components';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function SeedEvidencePage() {
  const { messages } = useLocale();
  const { isOffline, seedState, requestManualSeedCheck } = useFixture();

  return (
    <>
      <h1>{messages.serviceSeed}</h1>

      <EvidenceCard
        title={messages.evidenceHeading}
        statusLabel={
          seedState === 'MANUAL_PENDING'
            ? messages.statusManualPending
            : messages.statusSourceUnavailable
        }
        statusTone="warn"
        scope="Pack label · Pusa Basmati 1121"
        source="Authorized seed registry not connected"
        recordedIso="2026-12-26T06:00:00Z"
        fields={[
          { label: 'Lot', value: 'SB-4421' },
          { label: 'Germination (label only)', value: '92%' },
          { label: 'Physical authenticity', value: 'Not established' },
        ]}
        disclaimer={messages.seedDisclaimer}
      />

      <button
        type="button"
        className="kr-btn kr-btn-primary kr-btn-full"
        disabled={isOffline || seedState === 'MANUAL_PENDING'}
        onClick={requestManualSeedCheck}
      >
        {messages.seedRequestManualCta}
      </button>

      <SupportButton />
    </>
  );
}
