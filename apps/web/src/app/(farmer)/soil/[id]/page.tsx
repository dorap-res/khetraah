'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { EvidenceCard, RiskBanner, SupportButton } from '@/components';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

const LazyMediaUpload = dynamic(
  () => import('@/components/MediaUpload').then((mod) => mod.MediaUpload),
  { ssr: false },
);

export default function SoilEvidencePage() {
  const { messages } = useLocale();
  const { isOffline, soilState, submitSoilForReview } = useFixture();
  const [selectedPlot, setSelectedPlot] = useState<'east' | 'west'>('east');

  const isMismatch = selectedPlot === 'west';

  const statusLabel =
    soilState === 'APPROVED'
      ? messages.statusApproved
      : soilState === 'REVIEW_PENDING'
        ? messages.statusReviewPending
        : messages.statusNeedsCorrection;

  return (
    <>
      <h1>{messages.serviceSoil}</h1>

      <EvidenceCard
        title={messages.evidenceHeading}
        statusLabel={statusLabel}
        statusTone={soilState === 'APPROVED' ? 'ok' : 'warn'}
        scope="East field · Wheat (declared)"
        source="Sample Soil Health Card OCR (fixture)"
        recordedIso="2026-12-15T06:00:00Z"
        fields={[
          { label: 'Nitrogen', value: 'Low on label' },
          { label: 'Phosphorus', value: '18 · unit unclear' },
        ]}
        disclaimer={messages.soilUnclearUnitAlert}
      />

      {isMismatch ? (
        <RiskBanner
          title={messages.soilMismatchAlertTitle}
          body={messages.soilMismatchAlertBody}
          severity="error"
        />
      ) : null}

      <section className="kr-card">
        <div className="kr-field">
          <label htmlFor="kr-soil-plot-confirm">{messages.soilConfirmPlotLabel}</label>
          <select
            id="kr-soil-plot-confirm"
            className="kr-select"
            value={selectedPlot}
            onChange={(e) => setSelectedPlot(e.target.value as 'east' | 'west')}
          >
            <option value="east">East field (matches card)</option>
            <option value="west">West field (mismatch)</option>
          </select>
        </div>

        <button
          type="button"
          className="kr-btn kr-btn-primary kr-btn-full"
          disabled={isMismatch || isOffline || soilState !== 'NEEDS_CORRECTION'}
          onClick={submitSoilForReview}
        >
          {messages.soilRequestReviewCta}
        </button>
      </section>

      <LazyMediaUpload id="kr-soil-media" isOffline={isOffline} />
      <SupportButton />
    </>
  );
}
