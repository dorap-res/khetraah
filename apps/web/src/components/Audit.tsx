'use client';

import React from 'react';
import type { AuditEventFixture } from '@/fixtures/kr001';
import { formatDateTimeIST } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';

export interface AuditProps {
  events: AuditEventFixture[];
}

export function Audit({ events }: AuditProps) {
  const { locale, messages } = useLocale();

  return (
    <section className="kr-card" aria-labelledby="kr-audit-heading">
      <h2 id="kr-audit-heading">{messages.opsAuditHeading}</h2>
      <table className="kr-table">
        <thead>
          <tr>
            <th scope="col">{messages.opsAuditTimeColumn}</th>
            <th scope="col">{messages.opsAuditActorColumn}</th>
            <th scope="col">{messages.opsAuditEventColumn}</th>
          </tr>
        </thead>
        <tbody>
          {events.map((event) => (
            <tr key={event.id}>
              <td data-label={messages.opsAuditTimeColumn}>
                {formatDateTimeIST(event.timestampIso, locale)}
              </td>
              <td data-label={messages.opsAuditActorColumn}>
                <strong>{event.actor}</strong>
              </td>
              <td data-label={messages.opsAuditEventColumn}>{event.summary}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
