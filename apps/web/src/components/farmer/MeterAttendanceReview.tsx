'use client';

import React, { useState } from 'react';
import type { MeterAttendanceSummary } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';

interface MeterAttendanceReviewProps {
  summary: MeterAttendanceSummary;
  isOffline: boolean;
  onAcknowledge: (actualQty: string, accepted: boolean) => Promise<void>;
}

export function MeterAttendanceReview({
  summary,
  isOffline,
  onAcknowledge,
}: MeterAttendanceReviewProps) {
  const { t } = useI18n();
  const [actualQty, setActualQty] = useState(summary.actual_quantity);
  const [busy, setBusy] = useState(false);

  const handleAction = async (accepted: boolean) => {
    setBusy(true);
    try {
      await onAcknowledge(actualQty, accepted);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="kr-card" aria-label={t('request.meterTitle')}>
      <h2 className="kr-h2">{t('request.meterTitle')}</h2>
      <p className="kr-small">{t('request.twoPartyRule')}</p>
      <div className="kr-row">
        <span className="kr-row-label">{t('request.agreedQty')}</span>
        <span className="kr-row-value">
          {summary.agreed_quantity} {summary.agreed_unit}
        </span>
      </div>
      <div className="kr-field">
        <label htmlFor="actual-qty-input">{t('request.actualQty')}</label>
        <input
          id="actual-qty-input"
          className="kr-input"
          value={actualQty}
          onChange={(e) => setActualQty(e.target.value)}
        />
      </div>
      {summary.farmer_acknowledged ? (
        <p className="kr-quiet" role="status">
          {t('request.acknowledgedDone')}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button
            type="button"
            className="kr-btn kr-btn-primary kr-btn-full"
            disabled={busy || isOffline}
            onClick={() => handleAction(true)}
          >
            {t('request.acknowledgeButton')}
          </button>
          <button
            type="button"
            className="kr-btn kr-btn-danger kr-btn-full"
            disabled={busy || isOffline}
            onClick={() => handleAction(false)}
          >
            {t('request.disputeButton')}
          </button>
        </div>
      )}
    </section>
  );
}
