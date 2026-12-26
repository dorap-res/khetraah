'use client';

import type { DomainStatus } from '@/domain/statuses';
import { getStatusBadge } from '@/domain/statuses';

export interface StatusBadgeProps {
  status: DomainStatus;
  testId?: string;
}

export function StatusBadge({ status, testId }: StatusBadgeProps) {
  const spec = getStatusBadge(status);

  return (
    <span
      className={`badge badge-${spec.severity}`}
      data-status={status}
      data-severity={spec.severity}
      data-testid={testId ?? `status-badge-${status}`}
    >
      <span aria-hidden="true">{spec.prefix}</span>
      <span>{spec.label}</span>
    </span>
  );
}
