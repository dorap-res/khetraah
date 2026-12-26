'use client';

import React from 'react';
import Link from 'next/link';
import { useLocale } from '@/i18n/LocaleContext';
import { ProviderResponseLabel, type BadgeTone } from './ProviderResponseLabel';

export interface OpsCaseItem {
  id: string;
  title: string;
  riskLabel: string;
  riskTone: BadgeTone;
  impact: string;
  actionLabel: string;
  actionHref: string;
}

export interface CaseQueueProps {
  cases: OpsCaseItem[];
}

export function CaseQueue({ cases }: CaseQueueProps) {
  const { messages } = useLocale();

  return (
    <section className="kr-card" aria-labelledby="kr-case-queue-heading">
      <h2 id="kr-case-queue-heading">{messages.opsQueueHeading}</h2>
      <table className="kr-table">
        <thead>
          <tr>
            <th scope="col">{messages.opsCaseColumn}</th>
            <th scope="col">{messages.opsRiskColumn}</th>
            <th scope="col">{messages.opsImpactColumn}</th>
            <th scope="col">{messages.opsActionColumn}</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((item) => (
            <tr key={item.id}>
              <td data-label={messages.opsCaseColumn}>
                <strong>{item.title}</strong>
              </td>
              <td data-label={messages.opsRiskColumn}>
                <ProviderResponseLabel label={item.riskLabel} tone={item.riskTone} />
              </td>
              <td data-label={messages.opsImpactColumn}>{item.impact}</td>
              <td data-label={messages.opsActionColumn}>
                <Link href={item.actionHref} className="kr-btn kr-btn-secondary">
                  {item.actionLabel}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
