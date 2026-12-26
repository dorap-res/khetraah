'use client';

import React from 'react';
import { CaseQueue } from '@/components';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function OpsQueuePage() {
  const { messages } = useLocale();
  const { scenario, soilState, seedState } = useFixture();

  const cases = [
    {
      id: 'KR-1041',
      title: 'KR-1041 · East field machine dependency',
      riskLabel:
        scenario === 'breakdown' || scenario === 'replacement_requested'
          ? messages.statusCancelledBreakdown
          : messages.statusConfirmed,
      riskTone: (scenario === 'breakdown' || scenario === 'replacement_requested' ? 'warn' : 'ok') as
        | 'warn'
        | 'ok',
      impact: 'Saturday manual cleanup depends on Friday rotavator completion.',
      actionLabel: messages.quoteSelectAction,
      actionHref: '/quotes/quote_machine_b',
    },
    {
      id: 'KR-1043',
      title: 'KR-1043 · Soil phosphorus unit unclear',
      riskLabel:
        soilState === 'APPROVED'
          ? messages.statusApproved
          : soilState === 'REVIEW_PENDING'
            ? messages.statusReviewPending
            : messages.statusNeedsCorrection,
      riskTone: (soilState === 'APPROVED' ? 'ok' : 'warn') as 'ok' | 'warn',
      impact: 'No automated dosage allowed until qualified adviser review.',
      actionLabel: messages.navOpsReview,
      actionHref: '/review',
    },
    {
      id: 'KR-1044',
      title: 'KR-1044 · Seed lot SB-4421 lookup',
      riskLabel:
        seedState === 'MANUAL_PENDING'
          ? messages.statusManualPending
          : messages.statusSourceUnavailable,
      riskTone: 'warn' as const,
      impact: 'Registry unavailable; physical authenticity not established.',
      actionLabel: messages.navOpsVerification,
      actionHref: '/verification',
    },
  ];

  return (
    <>
      <h1>{messages.opsQueueHeading}</h1>
      <CaseQueue cases={cases} />
    </>
  );
}
