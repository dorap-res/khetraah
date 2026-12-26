'use client';

import React from 'react';
import { EvidenceCard, ReviewForm } from '@/components';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function OpsReviewPage() {
  const { messages } = useLocale();
  const { isOffline, soilState, approveSoilReview } = useFixture();

  return (
    <>
      <h1>{messages.opsReviewHeading}</h1>

      <EvidenceCard
        title="KR-1043 · Mitti soil report"
        statusLabel={
          soilState === 'APPROVED'
            ? messages.statusApproved
            : soilState === 'REVIEW_PENDING'
              ? messages.statusReviewPending
              : messages.statusNeedsCorrection
        }
        statusTone={soilState === 'APPROVED' ? 'ok' : 'warn'}
        scope="East field · Wheat"
        source="Sample Soil Health Card OCR"
        recordedIso="2026-12-15T06:00:00Z"
        fields={[
          { label: 'Nitrogen', value: 'Low on label' },
          { label: 'Phosphorus', value: '18 · unit unclear' },
        ]}
        disclaimer={messages.soilUnclearUnitAlert}
      />

      <ReviewForm
        isOffline={isOffline}
        disabled={soilState === 'APPROVED'}
        onSubmitReview={approveSoilReview}
      />
    </>
  );
}
