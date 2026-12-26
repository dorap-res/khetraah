'use client';

import React from 'react';
import type { VerificationRecordFixture } from '@/fixtures/kr001';
import { formatDateIST } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { ProviderResponseLabel } from './ProviderResponseLabel';

export interface VerificationProps {
  records: VerificationRecordFixture[];
}

export function Verification({ records }: VerificationProps) {
  const { locale, messages } = useLocale();

  return (
    <section aria-labelledby="kr-verification-heading">
      <h2 id="kr-verification-heading">{messages.opsVerificationHeading}</h2>
      <div className="kr-grid-2">
        {records.map((record) => (
          <article className="kr-card" key={record.id}>
            <div className="kr-card-header">
              <h3>{record.subject}</h3>
              <ProviderResponseLabel label={record.statusLabel} tone={record.tone} />
            </div>
            <p>
              <strong>{record.scope}</strong>
            </p>
            <p className="kr-muted">{record.detail}</p>
            {record.expiryIso ? (
              <p className="kr-muted">
                {messages.quoteExpiryLabel}: {formatDateIST(record.expiryIso, locale)}
              </p>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
