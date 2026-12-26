'use client';

import type { DomainStatus } from '@/domain/statuses';
import { countOpenEvidenceCases } from '@/domain/statuses';
import { StatusBadge } from './StatusBadge';

export interface QueueCaseItem {
  id: string;
  title: string;
  category: 'DEPENDENCY_RISK' | 'EVIDENCE' | 'SUPPORT';
  status: DomainStatus;
  deadlineLabel: string;
  summary: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
}

export interface CaseQueueProps {
  items: readonly QueueCaseItem[];
  openHelpTickets?: number;
}

/**
 * Deadline-ranked FPO / Operations exception queue.
 * Accurately counts all open evidence statuses (including NEEDS_CORRECTION and SOURCE_UNAVAILABLE).
 */
export function CaseQueue({ items, openHelpTickets = 0 }: CaseQueueProps) {
  const dependencyRiskCount = items.filter(
    (item) => item.category === 'DEPENDENCY_RISK' && item.status !== 'CONFIRMED' && item.status !== 'COMPLETED'
  ).length;

  const evidenceStatuses = items
    .filter((item) => item.category === 'EVIDENCE')
    .map((item) => item.status);
  const openEvidenceCount = countOpenEvidenceCases(evidenceStatuses);

  return (
    <section className="card" aria-label="Deadline-ranked exception queue" data-testid="case-queue">
      <h2>Priority exception queue</h2>

      <div className="metrics-grid">
        <div className="metric-card" data-testid="metric-dependency-risks">
          <strong>{dependencyRiskCount}</strong>
          <span className="muted small">Dependency risks</span>
        </div>
        <div className="metric-card" data-testid="metric-open-evidence">
          <strong>{openEvidenceCount}</strong>
          <span className="muted small">Open evidence cases</span>
        </div>
        <div className="metric-card" data-testid="metric-open-help">
          <strong>{openHelpTickets}</strong>
          <span className="muted small">Open help tickets</span>
        </div>
      </div>

      <div className="stage-list">
        {items.map((item) => (
          <article className="stage-item" key={item.id} data-testid={`queue-case-${item.id}`}>
            <div className="card-header">
              <div>
                <h3>{item.id} · {item.title}</h3>
                <p className="muted small">Deadline: {item.deadlineLabel}</p>
              </div>
              <StatusBadge status={item.status} testId={`queue-status-${item.id}`} />
            </div>
            <p className="small">{item.summary}</p>
            {item.actionLabel && item.onAction ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={item.onAction}
                disabled={item.actionDisabled}
                data-testid={`queue-action-${item.id}`}
              >
                {item.actionLabel}
              </button>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
