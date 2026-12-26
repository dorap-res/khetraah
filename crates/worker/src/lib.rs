use std::sync::Arc;

use khetraah_adapters::{OutboxDispatchRecord, OutboxDispatcher};
use khetraah_contracts::{BreakdownReportedPayload, Clock, DomainError};
use khetraah_storage::audit_outbox::{
    lease_inbound_events, lease_outbox_events, mark_inbound_event_processed,
    mark_outbox_event_dispatched,
};
use khetraah_storage::bookings::apply_provider_breakdown;
use khetraah_storage::capacity::expire_overdue_holds;
use sqlx::PgPool;

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct WorkerTickSummary {
    pub inbound_processed: usize,
    pub holds_expired: usize,
    pub outbox_dispatched: usize,
}

/// Transactional background worker using PostgreSQL `FOR UPDATE SKIP LOCKED` leasing.
pub struct WorkerEngine {
    pool: PgPool,
    clock: Arc<dyn Clock>,
    dispatcher: Arc<dyn OutboxDispatcher>,
    lease_seconds: i64,
}

impl WorkerEngine {
    pub fn new(pool: PgPool, clock: Arc<dyn Clock>, dispatcher: Arc<dyn OutboxDispatcher>) -> Self {
        Self {
            pool,
            clock,
            dispatcher,
            lease_seconds: 30,
        }
    }

    pub async fn tick(&self) -> Result<WorkerTickSummary, DomainError> {
        let inbound_processed = self.process_inbound_events(25).await?;
        let holds_expired = self.expire_holds().await?;
        let outbox_dispatched = self.dispatch_outbox(50).await?;

        Ok(WorkerTickSummary {
            inbound_processed,
            holds_expired,
            outbox_dispatched,
        })
    }

    pub async fn process_inbound_events(&self, limit: i64) -> Result<usize, DomainError> {
        let now = self.clock.now();
        let events = lease_inbound_events(&self.pool, limit, now, self.lease_seconds).await?;
        let mut processed = 0usize;

        for event in events {
            let trace_id = format!("inbound-{}", event.id);
            if event.event_type == "provider.breakdown_reported" {
                let payload: BreakdownReportedPayload = serde_json::from_value(event.payload)
                    .map_err(|e| {
                        DomainError::Validation(format!(
                            "invalid provider.breakdown_reported payload: {e}"
                        ))
                    })?;

                apply_provider_breakdown(
                    &self.pool,
                    payload.booking_id,
                    &event.provider,
                    &payload.reason,
                    now,
                    &trace_id,
                )
                .await?;
            }

            mark_inbound_event_processed(&self.pool, event.id, now).await?;
            processed += 1;
        }

        Ok(processed)
    }

    pub async fn expire_holds(&self) -> Result<usize, DomainError> {
        let now = self.clock.now();
        expire_overdue_holds(&self.pool, now).await
    }

    pub async fn dispatch_outbox(&self, limit: i64) -> Result<usize, DomainError> {
        let now = self.clock.now();
        let events = lease_outbox_events(&self.pool, limit, now, self.lease_seconds).await?;
        let mut dispatched = 0usize;

        for ev in events {
            // Dispatch outside any database transaction/lock.
            let record = OutboxDispatchRecord {
                event_id: ev.event_id,
                event_type: ev.event_type,
                aggregate_type: ev.aggregate_type,
                aggregate_id: ev.aggregate_id,
                occurred_at: ev.occurred_at,
                payload: ev.payload,
            };
            self.dispatcher.dispatch(&record)?;
            mark_outbox_event_dispatched(&self.pool, ev.event_id, now).await?;
            dispatched += 1;
        }

        Ok(dispatched)
    }
}
