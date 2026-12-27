"use client";

import { useCallback, useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import { TrustBanner } from "@/components/TrustBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { apiFetch, type AuditEvent } from "@/lib/api";

export default function OpsAuditPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/v1/ops/audit");
      if (res.ok) {
        setEvents((await res.json()) as AuditEvent[]);
      }
      reportApiSuccess();
    } catch {
      reportApiFailure();
    } finally {
      setLoading(false);
    }
  }, [reportApiSuccess, reportApiFailure]);

  useEffect(() => {
    void loadAudit();
    const retry = () => void loadAudit();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [loadAudit]);

  return (
    <section className="card" aria-labelledby="ops-audit-heading">
      <div className="topbar-row">
        <div>
          <h2 id="ops-audit-heading">Compliance Audit Trail ({events.length})</h2>
          <p className="muted">
            Every compliance mutation records the server-verified session actor
            ID.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={isOffline || loading}
          onClick={() => void loadAudit()}
        >
          Refresh Audit Log
        </button>
      </div>

      {isOffline && (
        <TrustBanner
          tone="warning"
          message="Offline — reconnect to refresh the compliance audit log."
        />
      )}

      {!loading && events.length === 0 && (
        <p className="muted">No audit events recorded yet in this session.</p>
      )}

      <div className="audit-table-list">
        {events.map((evt) => (
          <article key={evt.event_id} className="list-item">
            <div className="entity-card-header">
              <strong>{evt.action}</strong>
              <StatusBadge status={evt.outcome} />
            </div>
            <div className="muted">
              Verified Actor: <strong>{evt.actor_id}</strong> | Resource:{" "}
              {evt.resource_type} ({evt.resource_id})
            </div>
            <div className="muted">
              {evt.reason} · {evt.occurred_at}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
