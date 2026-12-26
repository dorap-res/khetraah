'use client';

import React from 'react';
import { useLocale } from '@/i18n/LocaleContext';

export interface MeterAttendanceReviewProps {
  quotedSummary: string;
  actualSummary: string;
  hasVariance?: boolean;
  isOffline: boolean;
  canAcknowledge: boolean;
  onAcknowledge?: () => void;
}

export function MeterAttendanceReview({
  quotedSummary,
  actualSummary,
  hasVariance = false,
  isOffline,
  canAcknowledge,
  onAcknowledge,
}: MeterAttendanceReviewProps) {
  const { messages } = useLocale();

  return (
    <section className="kr-card" aria-labelledby="kr-meter-heading">
      <h2 id="kr-meter-heading">{messages.meterHeading}</h2>

      <dl className="kr-kv-list">
        <div className="kr-kv-row">
          <dt>{messages.meterDeclaredLabel}</dt>
          <dd>{quotedSummary}</dd>
        </div>
        <div className="kr-kv-row">
          <dt>{messages.meterActualLabel}</dt>
          <dd>{actualSummary}</dd>
        </div>
      </dl>

      <div role={hasVariance ? 'alert' : 'note'} className={hasVariance ? 'kr-alert' : 'kr-quiet'}>
        {messages.meterVarianceWarning}
      </div>

      {canAcknowledge && onAcknowledge ? (
        <button
          type="button"
          className="kr-btn kr-btn-primary kr-btn-full"
          disabled={isOffline}
          onClick={onAcknowledge}
        >
          {messages.meterAcknowledgeCta}
        </button>
      ) : null}
    </section>
  );
}
