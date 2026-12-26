'use client';

import React from 'react';
import type { AvailabilitySlotFixture } from '@/fixtures/kr001';
import { useLocale } from '@/i18n/LocaleContext';
import { ProviderResponseLabel } from './ProviderResponseLabel';

export interface PartnerAvailabilityProps {
  slots: AvailabilitySlotFixture[];
}

export function PartnerAvailability({ slots }: PartnerAvailabilityProps) {
  const { messages } = useLocale();

  return (
    <section className="kr-card" aria-labelledby="kr-partner-avail-heading">
      <h2 id="kr-partner-avail-heading">{messages.partnerAvailabilityHeading}</h2>
      <table className="kr-table">
        <thead>
          <tr>
            <th scope="col">{messages.partnerSlotColumn}</th>
            <th scope="col">{messages.partnerAssetColumn}</th>
            <th scope="col">{messages.partnerStatusColumn}</th>
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => (
            <tr key={slot.id}>
              <td data-label={messages.partnerSlotColumn}>
                <strong>{slot.windowLabel}</strong>
              </td>
              <td data-label={messages.partnerAssetColumn}>{slot.assetName}</td>
              <td data-label={messages.partnerStatusColumn}>
                <ProviderResponseLabel label={slot.status} tone={slot.tone} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
