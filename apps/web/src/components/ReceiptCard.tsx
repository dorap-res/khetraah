'use client';

import React from 'react';
import { useLocale } from '@/i18n/LocaleContext';
import { ProviderResponseLabel, type BadgeTone } from './ProviderResponseLabel';

export interface ReceiptCardProps {
  repositoryNamespace: string;
  receiptRef: string;
  statusLabel: string;
  statusTone?: BadgeTone;
  verified: boolean;
  details: Array<{ label: string; value: string }>;
}

export function ReceiptCard({
  repositoryNamespace,
  receiptRef,
  statusLabel,
  statusTone = 'warn',
  verified,
  details,
}: ReceiptCardProps) {
  const { messages } = useLocale();

  return (
    <section className="kr-card" aria-labelledby="kr-receipt-heading">
      <div className="kr-card-header">
        <h2 id="kr-receipt-heading">{messages.receiptHeading}</h2>
        <ProviderResponseLabel label={statusLabel} tone={statusTone} />
      </div>

      <dl className="kr-kv-list">
        <div className="kr-kv-row">
          <dt>{messages.receiptRepositoryLabel}</dt>
          <dd>{repositoryNamespace}</dd>
        </div>
        <div className="kr-kv-row">
          <dt>{messages.receiptReferenceLabel}</dt>
          <dd>{receiptRef}</dd>
        </div>
        {details.map((item) => (
          <div className="kr-kv-row" key={item.label}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>

      {!verified ? <p className="kr-quiet">{messages.receiptUnverifiedDisclaimer}</p> : null}
    </section>
  );
}
