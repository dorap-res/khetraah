'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n/context';
import { formatPaise } from '@/lib/i18n/formatters';

interface ReceiptCardProps {
  title: string;
  referenceId: string;
  verified: boolean;
  verifiedLabel: string;
  amountPaise?: number;
  actualPaidPaise?: number;
  note?: string;
}

export function ReceiptCard({
  title,
  referenceId,
  verified,
  verifiedLabel,
  amountPaise,
  actualPaidPaise,
  note,
}: ReceiptCardProps) {
  const { locale, t } = useI18n();

  return (
    <section className="kr-card" aria-label={title}>
      <div className="kr-card-head">
        <h2 className="kr-h2">{title}</h2>
        <span className={verified ? 'kr-tag' : 'kr-tag kr-tag-warn'}>{verifiedLabel}</span>
      </div>
      <div className="kr-row">
        <span className="kr-row-label">{t('common.receiptTitle')}</span>
        <span className="kr-row-value">{referenceId}</span>
      </div>
      {typeof amountPaise === 'number' ? (
        <div className="kr-row">
          <span className="kr-row-label">{t('plan.committed')}</span>
          <span className="kr-row-value kr-money">{formatPaise(amountPaise, locale)}</span>
        </div>
      ) : null}
      {typeof actualPaidPaise === 'number' ? (
        <div className="kr-row">
          <span className="kr-row-label">{t('plan.actualPaid')}</span>
          <span className="kr-row-value kr-money">{formatPaise(actualPaidPaise, locale)}</span>
        </div>
      ) : null}
      {note ? <p className="kr-small">{note}</p> : null}
    </section>
  );
}
