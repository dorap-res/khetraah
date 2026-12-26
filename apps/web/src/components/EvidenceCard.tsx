'use client';

import React from 'react';
import { formatDateIST } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { ProviderResponseLabel, type BadgeTone } from './ProviderResponseLabel';

export interface EvidenceField {
  label: string;
  value: string;
}

export interface EvidenceCardProps {
  title: string;
  statusLabel: string;
  statusTone?: BadgeTone;
  scope: string;
  source: string;
  recordedIso: string;
  fields: EvidenceField[];
  disclaimer?: string;
}

export function EvidenceCard({
  title,
  statusLabel,
  statusTone = 'warn',
  scope,
  source,
  recordedIso,
  fields,
  disclaimer,
}: EvidenceCardProps) {
  const { locale, messages } = useLocale();

  return (
    <section className="kr-card" aria-label={title}>
      <div className="kr-card-header">
        <h2>{title}</h2>
        <ProviderResponseLabel label={statusLabel} tone={statusTone} />
      </div>

      <dl className="kr-kv-list">
        <div className="kr-kv-row">
          <dt>{messages.evidenceScopeLabel}</dt>
          <dd>{scope}</dd>
        </div>
        <div className="kr-kv-row">
          <dt>{messages.evidenceSourceLabel}</dt>
          <dd>{source}</dd>
        </div>
        <div className="kr-kv-row">
          <dt>{messages.evidenceDateLabel}</dt>
          <dd>{formatDateIST(recordedIso, locale)}</dd>
        </div>
        {fields.map((field) => (
          <div className="kr-kv-row" key={field.label}>
            <dt>{field.label}</dt>
            <dd>{field.value}</dd>
          </div>
        ))}
      </dl>

      {disclaimer ? <p className="kr-quiet">{disclaimer}</p> : null}
    </section>
  );
}
