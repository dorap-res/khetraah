'use client';

import type { SeedEvidenceStatus, SoilEvidenceStatus } from '@/domain/statuses';
import { StatusBadge } from './StatusBadge';

export type EvidenceTrustAxis =
  | 'OFFICIAL_SOURCE'
  | 'QUALIFIED_REVIEWER'
  | 'USER_CONFIRMED'
  | 'TENTATIVE_OCR';

const TRUST_AXIS_LABELS: Record<EvidenceTrustAxis, string> = {
  OFFICIAL_SOURCE: 'Official authorized source',
  QUALIFIED_REVIEWER: 'Qualified human reviewer',
  USER_CONFIRMED: 'User-confirmed label (not official verification)',
  TENTATIVE_OCR: 'Tentative OCR extraction (unverified)',
};

export interface EvidenceField {
  label: string;
  value: string;
}

export interface EvidenceCardProps {
  id: string;
  title: string;
  status: SoilEvidenceStatus | SeedEvidenceStatus;
  scope: string;
  source: string;
  observedAt: string;
  trustAxis: EvidenceTrustAxis;
  fields: readonly EvidenceField[];
  warning: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
}

export function EvidenceCard({
  id,
  title,
  status,
  scope,
  source,
  observedAt,
  trustAxis,
  fields,
  warning,
  actionLabel,
  onAction,
  actionDisabled = false,
}: EvidenceCardProps) {
  return (
    <article className="card" data-testid={`evidence-card-${id}`}>
      <div className="card-header">
        <div>
          <h3>{title}</h3>
          <p className="muted small">Case {id} · {scope}</p>
        </div>
        <StatusBadge status={status} testId={`evidence-status-${id}`} />
      </div>

      <dl className="kv-list">
        <div className="kv-row">
          <dt className="muted">Trust axis</dt>
          <dd><strong>{TRUST_AXIS_LABELS[trustAxis]}</strong></dd>
        </div>
        <div className="kv-row">
          <dt className="muted">Source</dt>
          <dd>{source}</dd>
        </div>
        <div className="kv-row">
          <dt className="muted">Observed at</dt>
          <dd>{observedAt}</dd>
        </div>
        {fields.map((field) => (
          <div className="kv-row" key={field.label}>
            <dt className="muted">{field.label}</dt>
            <dd><strong>{field.value}</strong></dd>
          </div>
        ))}
      </dl>

      <div className="banner banner-warning" role="note">
        <strong>Evidence guardrail</strong>
        <p className="small">{warning}</p>
      </div>

      {actionLabel && onAction ? (
        <button
          type="button"
          className="btn btn-primary btn-full"
          onClick={onAction}
          disabled={actionDisabled}
          data-testid={`evidence-action-${id}`}
        >
          {actionLabel}
        </button>
      ) : null}
    </article>
  );
}
