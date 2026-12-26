'use client';

import React from 'react';
import type { EvidenceField } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { formatIstDateTime } from '@/lib/i18n/formatters';

interface EvidenceCardProps {
  title: string;
  statusCode: string;
  sourceScope: string;
  observedAt: string;
  fields: EvidenceField[];
  notice?: string;
  isError?: boolean;
}

export function EvidenceCard({
  title,
  statusCode,
  sourceScope,
  observedAt,
  fields,
  notice,
  isError = false,
}: EvidenceCardProps) {
  const { locale, t, statusLabel } = useI18n();
  const badgeClass = isError
    ? 'kr-tag kr-tag-error'
    : statusCode === 'APPROVED' || statusCode === 'MATCH_FOUND'
      ? 'kr-tag'
      : 'kr-tag kr-tag-warn';

  return (
    <section className="kr-card" aria-label={title}>
      <div className="kr-card-head">
        <h2 className="kr-h2">{title}</h2>
        <span className={badgeClass}>{statusLabel(statusCode)}</span>
      </div>
      <div className="kr-quiet">
        <div>
          <strong>{t('common.scopeLabel')}:</strong> {sourceScope}
        </div>
        <div>
          <strong>{t('common.observedLabel')}:</strong> {formatIstDateTime(observedAt, locale)}
        </div>
      </div>
      <div>
        {fields.map((field) => (
          <div className="kr-row" key={field.key}>
            <span className="kr-row-label">
              {field.label} ({field.provenance})
            </span>
            <span className="kr-row-value">
              {field.literal}
              {field.unit ? ` · ${field.unit}` : ''}
            </span>
          </div>
        ))}
      </div>
      {notice ? <p className="kr-small">{notice}</p> : null}
    </section>
  );
}
