"use client";

import type { StatusTone } from "../lib/statusTone";
import { StatusBadge } from "./StatusBadge";

export interface RecordSummaryRow {
  label: string;
  value: string;
}

export interface RecordSummaryCardProps {
  title: string;
  badgeStatus: string;
  badgeLabel?: string;
  badgeTone?: StatusTone;
  subtitle?: string;
  rows: RecordSummaryRow[];
  rawPayload?: unknown;
  detailsLabel?: string;
  emptyMessage?: string;
}

export function RecordSummaryCard({
  title,
  badgeStatus,
  badgeLabel,
  badgeTone,
  subtitle,
  rows,
  rawPayload,
  detailsLabel,
  emptyMessage,
}: RecordSummaryCardProps) {
  return (
    <div className="summary-card">
      <div className="summary-header">
        <h3 className="summary-title">{title}</h3>
        <StatusBadge status={badgeStatus} label={badgeLabel} tone={badgeTone} />
      </div>
      {subtitle && <p className="summary-subtitle">{subtitle}</p>}
      {rows.length > 0 ? (
        <dl className="summary-dl">
          {rows.map((row, idx) => (
            <div key={`${row.label}-${idx}`} className="summary-row">
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        emptyMessage && <p className="muted">{emptyMessage}</p>
      )}
      {detailsLabel && rawPayload !== undefined && rawPayload !== null && (
        <details className="summary-details">
          <summary>{detailsLabel}</summary>
          <pre className="mono">{JSON.stringify(rawPayload, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
