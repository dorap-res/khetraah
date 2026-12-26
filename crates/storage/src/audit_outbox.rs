use chrono::{DateTime, Duration, Utc};
use khetraah_contracts::dto::{InboundEventAck, InboundEventRequest};
use khetraah_contracts::{canonical_sha256_json, CanonicalEvent, DomainError};
use serde_json::Value;
use sqlx::{PgPool, Postgres, Row, Transaction};
use uuid::Uuid;

use crate::pool::map_sqlx_error;

#[derive(Debug, Clone)]
pub struct LeasedInboundEvent {
    pub id: Uuid,
    pub provider: String,
    pub external_id: String,
    pub event_type: String,
    pub payload: Value,
    pub received_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct LeasedOutboxEvent {
    pub event_id: Uuid,
    pub event_type: String,
    pub aggregate_type: String,
    pub aggregate_id: Uuid,
    pub aggregate_version: i64,
    pub occurred_at: DateTime<Utc>,
    pub trace_id: String,
    pub correlation_id: String,
    pub payload: Value,
}

#[allow(clippy::too_many_arguments)]
pub async fn append_audit_event(
    tx: &mut Transaction<'_, Postgres>,
    occurred_at: DateTime<Utc>,
    actor_kind: &str,
    actor_ref: &str,
    action: &str,
    aggregate_type: &str,
    aggregate_id: Uuid,
    trace_id: &str,
    reason: Option<&str>,
    details: &Value,
) -> Result<Uuid, DomainError> {
    let id = Uuid::now_v7();
    sqlx::query(
        r#"
        INSERT INTO audit_events (
            id, occurred_at, actor_kind, actor_ref, action,
            aggregate_type, aggregate_id, trace_id, reason, details
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        "#,
    )
    .bind(id)
    .bind(occurred_at)
    .bind(actor_kind)
    .bind(actor_ref)
    .bind(action)
    .bind(aggregate_type)
    .bind(aggregate_id)
    .bind(trace_id)
    .bind(reason)
    .bind(details)
    .execute(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;
    Ok(id)
}

pub async fn append_outbox_event(
    tx: &mut Transaction<'_, Postgres>,
    event: &CanonicalEvent,
) -> Result<(), DomainError> {
    sqlx::query(
        r#"
        INSERT INTO outbox_events (
            event_id, event_type, aggregate_type, aggregate_id, aggregate_version,
            occurred_at, producer, actor_kind, actor_ref, trace_id,
            correlation_id, schema_version, payload, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PENDING')
        "#,
    )
    .bind(event.event_id)
    .bind(&event.event_type)
    .bind(&event.aggregate_type)
    .bind(event.aggregate_id)
    .bind(event.aggregate_version)
    .bind(event.occurred_at)
    .bind(&event.producer)
    .bind(&event.actor.kind)
    .bind(&event.actor.r#ref)
    .bind(&event.trace_id)
    .bind(&event.correlation_id)
    .bind(event.schema_version)
    .bind(&event.payload)
    .execute(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;
    Ok(())
}

/// Durable inbound event ingestion with deduplication and conflicting-hash quarantine.
pub async fn ingest_inbound_event(
    pool: &PgPool,
    req: &InboundEventRequest,
    now: DateTime<Utc>,
) -> Result<InboundEventAck, DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;
    let payload_hash = canonical_sha256_json(&req.payload);
    let new_id = Uuid::now_v7();

    let inserted = sqlx::query(
        r#"
        INSERT INTO inbound_events (
            id, provider, external_id, event_type, payload_hash, payload, status, received_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'RECEIVED', $7)
        ON CONFLICT (provider, external_id) DO NOTHING
        "#,
    )
    .bind(new_id)
    .bind(&req.provider)
    .bind(&req.external_id)
    .bind(&req.event_type)
    .bind(&payload_hash)
    .bind(&req.payload)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    if inserted.rows_affected() == 1 {
        tx.commit().await.map_err(map_sqlx_error)?;
        return Ok(InboundEventAck {
            event_id: new_id,
            status: "RECEIVED".to_string(),
            deduplicated: false,
        });
    }

    let existing = sqlx::query(
        r#"
        SELECT id, payload_hash, status
        FROM inbound_events
        WHERE provider = $1 AND external_id = $2
        FOR UPDATE
        "#,
    )
    .bind(&req.provider)
    .bind(&req.external_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    let existing_id: Uuid = existing.get("id");
    let existing_hash: String = existing.get("payload_hash");
    let existing_status: String = existing.get("status");

    if existing_hash != payload_hash {
        sqlx::query("UPDATE inbound_events SET status = 'QUARANTINED' WHERE id = $1")
            .bind(existing_id)
            .execute(&mut *tx)
            .await
            .map_err(map_sqlx_error)?;
        tx.commit().await.map_err(map_sqlx_error)?;
        return Ok(InboundEventAck {
            event_id: existing_id,
            status: "QUARANTINED".to_string(),
            deduplicated: true,
        });
    }

    tx.commit().await.map_err(map_sqlx_error)?;
    Ok(InboundEventAck {
        event_id: existing_id,
        status: existing_status,
        deduplicated: true,
    })
}

/// Leases pending inbound events using PostgreSQL `FOR UPDATE SKIP LOCKED`.
pub async fn lease_inbound_events(
    pool: &PgPool,
    limit: i64,
    now: DateTime<Utc>,
    lease_seconds: i64,
) -> Result<Vec<LeasedInboundEvent>, DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;
    let lease_until = now + Duration::seconds(lease_seconds);

    let rows = sqlx::query(
        r#"
        WITH candidates AS (
            SELECT id
            FROM inbound_events
            WHERE (status = 'RECEIVED')
               OR (status = 'PROCESSING' AND (lease_until IS NULL OR lease_until <= $1))
            ORDER BY received_at ASC
            LIMIT $2
            FOR UPDATE SKIP LOCKED
        )
        UPDATE inbound_events ie
        SET status = 'PROCESSING',
            lease_until = $3,
            attempts = ie.attempts + 1
        FROM candidates
        WHERE ie.id = candidates.id
        RETURNING ie.id, ie.provider, ie.external_id, ie.event_type, ie.payload, ie.received_at
        "#,
    )
    .bind(now)
    .bind(limit)
    .bind(lease_until)
    .fetch_all(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    tx.commit().await.map_err(map_sqlx_error)?;

    Ok(rows
        .into_iter()
        .map(|r| LeasedInboundEvent {
            id: r.get("id"),
            provider: r.get("provider"),
            external_id: r.get("external_id"),
            event_type: r.get("event_type"),
            payload: r.get("payload"),
            received_at: r.get("received_at"),
        })
        .collect())
}

pub async fn mark_inbound_event_processed(
    pool: &PgPool,
    id: Uuid,
    now: DateTime<Utc>,
) -> Result<(), DomainError> {
    sqlx::query(
        r#"
        UPDATE inbound_events
        SET status = 'PROCESSED', processed_at = $2, lease_until = NULL
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(now)
    .execute(pool)
    .await
    .map_err(map_sqlx_error)?;
    Ok(())
}

/// Leases pending outbox events using PostgreSQL `FOR UPDATE SKIP LOCKED`.
pub async fn lease_outbox_events(
    pool: &PgPool,
    limit: i64,
    now: DateTime<Utc>,
    lease_seconds: i64,
) -> Result<Vec<LeasedOutboxEvent>, DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;
    let lease_until = now + Duration::seconds(lease_seconds);

    let rows = sqlx::query(
        r#"
        WITH candidates AS (
            SELECT event_id
            FROM outbox_events
            WHERE (status = 'PENDING')
               OR (status = 'LEASED' AND (lease_until IS NULL OR lease_until <= $1))
            ORDER BY created_at ASC
            LIMIT $2
            FOR UPDATE SKIP LOCKED
        )
        UPDATE outbox_events oe
        SET status = 'LEASED',
            lease_until = $3,
            attempts = oe.attempts + 1
        FROM candidates
        WHERE oe.event_id = candidates.event_id
        RETURNING oe.event_id, oe.event_type, oe.aggregate_type, oe.aggregate_id,
                  oe.aggregate_version, oe.occurred_at, oe.trace_id, oe.correlation_id, oe.payload
        "#,
    )
    .bind(now)
    .bind(limit)
    .bind(lease_until)
    .fetch_all(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    tx.commit().await.map_err(map_sqlx_error)?;

    Ok(rows
        .into_iter()
        .map(|r| LeasedOutboxEvent {
            event_id: r.get("event_id"),
            event_type: r.get("event_type"),
            aggregate_type: r.get("aggregate_type"),
            aggregate_id: r.get("aggregate_id"),
            aggregate_version: r.get("aggregate_version"),
            occurred_at: r.get("occurred_at"),
            trace_id: r.get("trace_id"),
            correlation_id: r.get("correlation_id"),
            payload: r.get("payload"),
        })
        .collect())
}

pub async fn mark_outbox_event_dispatched(
    pool: &PgPool,
    event_id: Uuid,
    now: DateTime<Utc>,
) -> Result<(), DomainError> {
    sqlx::query(
        r#"
        UPDATE outbox_events
        SET status = 'DISPATCHED', dispatched_at = $2, lease_until = NULL
        WHERE event_id = $1
        "#,
    )
    .bind(event_id)
    .bind(now)
    .execute(pool)
    .await
    .map_err(map_sqlx_error)?;
    Ok(())
}
