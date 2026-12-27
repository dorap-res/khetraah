"use client";

export interface ListSkeletonProps {
  label: string;
  rows?: number;
  compact?: boolean;
}

export function ListSkeleton({
  label,
  rows = 2,
  compact = false,
}: ListSkeletonProps) {
  return (
    <div
      className="skeleton-list"
      role="status"
      aria-busy="true"
      aria-label={label}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className={`skeleton-card${compact ? " skeleton-card-compact" : ""}`}
          aria-hidden="true"
        >
          <div className="skeleton-line skeleton-line-title" />
          {!compact ? <div className="skeleton-line skeleton-line-body" /> : null}
        </div>
      ))}
    </div>
  );
}

export interface EmptyListStateProps {
  message: string;
  guidance?: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function EmptyListState({
  message,
  guidance,
  onRetry,
  retryLabel = "Retry loading",
}: EmptyListStateProps) {
  return (
    <div className="empty-state">
      <p className="empty-state-message">{message}</p>
      {guidance ? <p className="empty-state-guidance">{guidance}</p> : null}
      {onRetry ? (
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onRetry}
          >
            {retryLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}
