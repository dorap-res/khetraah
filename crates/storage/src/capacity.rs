use chrono::{DateTime, Utc};
use khetraah_contracts::{ActorRef, CanonicalEvent, DomainError};
use khetraah_domain::{AllocationState, BookingEvent, BookingStatus, MachineClaimState};
use serde_json::json;
use sqlx::{PgPool, Postgres, Row, Transaction};
use uuid::Uuid;

use crate::audit_outbox::{append_audit_event, append_outbox_event};
use crate::pool::map_sqlx_error;

/// Transitions expired machine holds to `EXPIRED` inside the active transaction
/// before attempting a new claim (Buildbook Section 2.1).
pub async fn expire_machine_holds_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    machine_id: Uuid,
    now: DateTime<Utc>,
) -> Result<u64, DomainError> {
    let res = sqlx::query(
        r#"
        UPDATE machine_claims
        SET state = 'EXPIRED', row_version = row_version + 1
        WHERE machine_id = $1
          AND state = 'HELD'
          AND expires_at <= $2
        "#,
    )
    .bind(machine_id)
    .bind(now)
    .execute(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;
    Ok(res.rows_affected())
}

/// Inserts a `machine_claims` row using half-open `[start, end)` `tstzrange`.
/// Any overlap with active `HELD`, `CONFIRMED`, `IN_SERVICE`, or `MAINTENANCE` claims
/// triggers PostgreSQL `btree_gist` exclusion constraint (SQLSTATE `23P01`), mapped
/// to `DomainError::SlotConflict` (HTTP 409 `SLOT_CONFLICT`).
#[allow(clippy::too_many_arguments)]
pub async fn create_machine_claim_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    machine_id: Uuid,
    booking_id: Option<Uuid>,
    start: DateTime<Utc>,
    end: DateTime<Utc>,
    state: MachineClaimState,
    expires_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Result<Uuid, DomainError> {
    expire_machine_holds_in_tx(tx, machine_id, now).await?;

    let id = Uuid::now_v7();
    sqlx::query(
        r#"
        INSERT INTO machine_claims (id, machine_id, booking_id, occupied, state, expires_at)
        VALUES ($1, $2, $3, tstzrange($4, $5, '[)'), $6, $7)
        "#,
    )
    .bind(id)
    .bind(machine_id)
    .bind(booking_id)
    .bind(start)
    .bind(end)
    .bind(state.as_str())
    .bind(expires_at)
    .execute(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;

    Ok(id)
}

/// Deterministic ascending `SELECT FOR UPDATE` crew capacity slot allocation.
/// Locks all slots overlapping `[window_start, window_end)` ordered by `slot_id ASC`,
/// rejects if any slot lacks `workers_count`, otherwise increments all slots atomically
/// and records `ACTIVE` rows in `labour_allocations`.
pub async fn allocate_crew_capacity_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    crew_id: Uuid,
    booking_id: Uuid,
    window_start: DateTime<Utc>,
    window_end: DateTime<Utc>,
    workers_count: i32,
) -> Result<Vec<Uuid>, DomainError> {
    if workers_count <= 0 {
        return Err(DomainError::Validation(
            "workers_count must be positive".to_string(),
        ));
    }

    let slots = sqlx::query(
        r#"
        SELECT slot_id, capacity, reserved
        FROM crew_capacity_slots
        WHERE crew_id = $1
          AND tstzrange(shift_start, shift_end, '[)') && tstzrange($2, $3, '[)')
        ORDER BY slot_id ASC
        FOR UPDATE
        "#,
    )
    .bind(crew_id)
    .bind(window_start)
    .bind(window_end)
    .fetch_all(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;

    if slots.is_empty() {
        return Err(DomainError::SlotConflict(
            "no available crew capacity slot covers the requested window".to_string(),
        ));
    }

    for slot in &slots {
        let capacity: i32 = slot.get("capacity");
        let reserved: i32 = slot.get("reserved");
        if reserved + workers_count > capacity {
            return Err(DomainError::SlotConflict(format!(
                "insufficient crew capacity: requested {workers_count}, remaining {}",
                capacity - reserved
            )));
        }
    }

    let mut allocation_ids = Vec::with_capacity(slots.len());
    for slot in &slots {
        let slot_id: Uuid = slot.get("slot_id");
        sqlx::query(
            r#"
            UPDATE crew_capacity_slots
            SET reserved = reserved + $2, version = version + 1
            WHERE slot_id = $1
            "#,
        )
        .bind(slot_id)
        .bind(workers_count)
        .execute(&mut **tx)
        .await
        .map_err(map_sqlx_error)?;

        let alloc_id = Uuid::now_v7();
        sqlx::query(
            r#"
            INSERT INTO labour_allocations (id, slot_id, booking_id, workers_count, state)
            VALUES ($1, $2, $3, $4, 'ACTIVE')
            "#,
        )
        .bind(alloc_id)
        .bind(slot_id)
        .bind(booking_id)
        .bind(workers_count)
        .execute(&mut **tx)
        .await
        .map_err(map_sqlx_error)?;

        allocation_ids.push(alloc_id);
    }

    Ok(allocation_ids)
}

/// Single-release transition for labour allocations under row lock.
/// Transitions `ACTIVE -> RELEASED` and decrements `crew_capacity_slots.reserved`
/// strictly by the stored `workers_count`. Calling a second time is a safe no-op.
pub async fn release_labour_allocations_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    booking_id: Uuid,
    now: DateTime<Utc>,
) -> Result<usize, DomainError> {
    let rows = sqlx::query(
        r#"
        SELECT id, slot_id, workers_count, state
        FROM labour_allocations
        WHERE booking_id = $1 AND state = 'ACTIVE'
        ORDER BY slot_id ASC
        FOR UPDATE
        "#,
    )
    .bind(booking_id)
    .fetch_all(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;

    let mut released = 0usize;
    for row in rows {
        let alloc_id: Uuid = row.get("id");
        let slot_id: Uuid = row.get("slot_id");
        let workers_count: i32 = row.get("workers_count");
        let state_str: String = row.get("state");

        let current = if state_str == "ACTIVE" {
            AllocationState::Active
        } else {
            AllocationState::Released
        };
        let next = current.release()?;

        // Lock the capacity slot in deterministic order before decrementing.
        sqlx::query("SELECT slot_id FROM crew_capacity_slots WHERE slot_id = $1 FOR UPDATE")
            .bind(slot_id)
            .fetch_one(&mut **tx)
            .await
            .map_err(map_sqlx_error)?;

        sqlx::query(
            r#"
            UPDATE labour_allocations
            SET state = $2, released_at = $3
            WHERE id = $1
            "#,
        )
        .bind(alloc_id)
        .bind(next.as_str())
        .bind(now)
        .execute(&mut **tx)
        .await
        .map_err(map_sqlx_error)?;

        sqlx::query(
            r#"
            UPDATE crew_capacity_slots
            SET reserved = reserved - $2, version = version + 1
            WHERE slot_id = $1
            "#,
        )
        .bind(slot_id)
        .bind(workers_count)
        .execute(&mut **tx)
        .await
        .map_err(map_sqlx_error)?;

        released += 1;
    }

    Ok(released)
}

/// Worker job: expires overdue `AWAITING_PROVIDER` holds using `FOR UPDATE SKIP LOCKED`,
/// releasing both machine claims (`HELD -> EXPIRED`) and crew allocations (`ACTIVE -> RELEASED`)
/// in a single transaction with audit + outbox records.
pub async fn expire_overdue_holds(pool: &PgPool, now: DateTime<Utc>) -> Result<usize, DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;

    let rows = sqlx::query(
        r#"
        SELECT id, work_plan_id, task_id, row_version
        FROM bookings
        WHERE status = 'AWAITING_PROVIDER'
          AND hold_expires_at <= $1
        ORDER BY hold_expires_at ASC
        LIMIT 50
        FOR UPDATE SKIP LOCKED
        "#,
    )
    .bind(now)
    .fetch_all(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    let mut expired_count = 0usize;
    for row in rows {
        let booking_id: Uuid = row.get("id");
        let work_plan_id: Uuid = row.get("work_plan_id");
        let task_id: Uuid = row.get("task_id");
        let row_version: i64 = row.get("row_version");

        let next_status = BookingStatus::AwaitingProvider.transition(BookingEvent::Expire)?;
        let next_version = row_version + 1;

        sqlx::query(
            r#"
            UPDATE bookings
            SET status = $2, row_version = $3, updated_at = $4
            WHERE id = $1
            "#,
        )
        .bind(booking_id)
        .bind(next_status.as_str())
        .bind(next_version)
        .bind(now)
        .execute(&mut *tx)
        .await
        .map_err(map_sqlx_error)?;

        sqlx::query(
            r#"
            UPDATE machine_claims
            SET state = 'EXPIRED', row_version = row_version + 1
            WHERE booking_id = $1 AND state = 'HELD'
            "#,
        )
        .bind(booking_id)
        .execute(&mut *tx)
        .await
        .map_err(map_sqlx_error)?;

        release_labour_allocations_in_tx(&mut tx, booking_id, now).await?;

        sqlx::query(
            r#"
            UPDATE tasks
            SET state = 'AWAITING_FARMER', risk_overlay = 'SUPPLY_RISK',
                row_version = row_version + 1, updated_at = $2
            WHERE id = $1 AND current_booking_id = $3
            "#,
        )
        .bind(task_id)
        .bind(now)
        .bind(booking_id)
        .execute(&mut *tx)
        .await
        .map_err(map_sqlx_error)?;

        let trace_id = format!("worker-expire-{booking_id}");
        append_audit_event(
            &mut tx,
            now,
            "SYSTEM",
            "khetraah-worker",
            "booking.expired",
            "BOOKING",
            booking_id,
            &trace_id,
            Some("HOLD_TIMEOUT"),
            &json!({"work_plan_id": work_plan_id}),
        )
        .await?;

        append_outbox_event(
            &mut tx,
            &CanonicalEvent {
                event_id: Uuid::now_v7(),
                event_type: "booking.expired".to_string(),
                aggregate_type: "BOOKING".to_string(),
                aggregate_id: booking_id,
                aggregate_version: next_version,
                occurred_at: now,
                producer: "khetraah-worker".to_string(),
                actor: ActorRef {
                    kind: "SYSTEM".to_string(),
                    r#ref: "khetraah-worker".to_string(),
                },
                trace_id,
                correlation_id: work_plan_id.to_string(),
                schema_version: 1,
                payload: json!({
                    "booking_id": booking_id,
                    "task_id": task_id,
                    "reason": "HOLD_TIMEOUT"
                }),
            },
        )
        .await?;

        expired_count += 1;
    }

    tx.commit().await.map_err(map_sqlx_error)?;
    Ok(expired_count)
}
