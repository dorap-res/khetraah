use std::str::FromStr;

use chrono::{DateTime, Duration, Utc};
use khetraah_contracts::dto::{
    BookingActionRequest, BookingActionResponse, ConfirmQuoteRequest, ConfirmQuoteResponse,
};
use khetraah_contracts::{canonical_sha256_json, ActorRef, CanonicalEvent, DomainError, Paise};
use khetraah_domain::{
    compute_breakdown_replan, validate_confirm_guards, BookingEvent, BookingStatus, CandidateQuote,
    DependencyEdge, MachineClaimState, QuoteConfirmSnapshot, RiskOverlay,
};
use serde_json::json;
use sqlx::{PgPool, Postgres, Row, Transaction};
use uuid::Uuid;

use crate::audit_outbox::{append_audit_event, append_outbox_event};
use crate::capacity::{
    allocate_crew_capacity_in_tx, create_machine_claim_in_tx, release_labour_allocations_in_tx,
};
use crate::idempotency::{check_or_reserve_idempotency, finalize_idempotency, IdempotencyOutcome};
use crate::pool::map_sqlx_error;

const HOLD_TTL_MINUTES: i64 = 10;

async fn is_consent_valid_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    consent_id: Uuid,
    actor_account_id: Uuid,
    now: DateTime<Utc>,
) -> Result<bool, DomainError> {
    let row = sqlx::query(
        r#"
        SELECT subject_account_id, purpose, event_kind, expires_at
        FROM consent_events
        WHERE id = $1
        "#,
    )
    .bind(consent_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;

    let Some(r) = row else {
        return Ok(false);
    };
    let subject: Uuid = r.get("subject_account_id");
    let purpose: String = r.get("purpose");
    let event_kind: String = r.get("event_kind");
    let expires_at: Option<DateTime<Utc>> = r.get("expires_at");

    if subject != actor_account_id || event_kind != "GRANTED" {
        return Ok(false);
    }
    if let Some(exp) = expires_at {
        if now >= exp {
            return Ok(false);
        }
    }

    // Ensure no subsequent WITHDRAWN event exists for this subject + purpose.
    let latest_kind: String = sqlx::query_scalar(
        r#"
        SELECT event_kind
        FROM consent_events
        WHERE subject_account_id = $1 AND purpose = $2
        ORDER BY issued_at DESC, created_at DESC
        LIMIT 1
        "#,
    )
    .bind(subject)
    .bind(&purpose)
    .fetch_one(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;

    Ok(latest_kind == "GRANTED")
}

/// Transactional quote confirmation:
/// - Idempotent on `(actor_id, "confirm_quote", idem_key)` with canonical request hash.
/// - Validates consent, quote revision, terms hash, total paise, and expiry against injected clock.
/// - Atomically reserves machine claim (`btree_gist`) or crew capacity (`SELECT FOR UPDATE`).
/// - Writes booking (`AWAITING_PROVIDER`), task update, audit event, outbox event, and idempotency response
///   inside ONE PostgreSQL transaction.
pub async fn confirm_quote(
    pool: &PgPool,
    quote_id: Uuid,
    idem_key: &str,
    req: &ConfirmQuoteRequest,
    now: DateTime<Utc>,
    trace_id: &str,
) -> Result<(u16, ConfirmQuoteResponse), DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;

    let request_sha256 = canonical_sha256_json(&json!({
        "quote_id": quote_id,
        "req": req,
    }));

    if let IdempotencyOutcome::Replay { status_code, body } = check_or_reserve_idempotency(
        &mut tx,
        req.actor_account_id,
        "confirm_quote",
        idem_key,
        &request_sha256,
    )
    .await?
    {
        let resp: ConfirmQuoteResponse = serde_json::from_value(body)
            .map_err(|e| DomainError::Internal(format!("corrupt idempotency body: {e}")))?;
        tx.commit().await.map_err(map_sqlx_error)?;
        return Ok((status_code, resp));
    }

    let quote_row = sqlx::query(
        r#"
        SELECT id, work_plan_id, task_id, provider_id, equipment_id, crew_id,
               revision, state, window_start, window_end, worker_count,
               total_paise, terms_hash, expires_at
        FROM quotes
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(quote_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(map_sqlx_error)?
    .ok_or_else(|| DomainError::NotFound(format!("quote {quote_id} not found")))?;

    let snapshot = QuoteConfirmSnapshot {
        state: quote_row.get("state"),
        revision: quote_row.get("revision"),
        terms_hash: quote_row.get("terms_hash"),
        total_paise: quote_row.get("total_paise"),
        expires_at: quote_row.get("expires_at"),
    };

    let consent_valid =
        is_consent_valid_in_tx(&mut tx, req.consent_id, req.actor_account_id, now).await?;
    validate_confirm_guards(&snapshot, req, now, consent_valid)?;

    let work_plan_id: Uuid = quote_row.get("work_plan_id");
    let task_id: Uuid = quote_row.get("task_id");
    let provider_id: Uuid = quote_row.get("provider_id");
    let equipment_id: Option<Uuid> = quote_row.get("equipment_id");
    let crew_id: Option<Uuid> = quote_row.get("crew_id");
    let window_start: DateTime<Utc> = quote_row.get("window_start");
    let window_end: DateTime<Utc> = quote_row.get("window_end");
    let worker_count: Option<i32> = quote_row.get("worker_count");

    let booking_id = Uuid::now_v7();
    let hold_expires_at = now + Duration::minutes(HOLD_TTL_MINUTES);

    sqlx::query(
        r#"
        INSERT INTO bookings (
            id, work_plan_id, task_id, quote_id, provider_id, farmer_account_id,
            consent_event_id, status, committed_paise, actual_paid_paise,
            hold_expires_at, provider_confirmed, row_version, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'AWAITING_PROVIDER', $8, 0, $9, false, 1, $10, $10)
        "#,
    )
    .bind(booking_id)
    .bind(work_plan_id)
    .bind(task_id)
    .bind(quote_id)
    .bind(provider_id)
    .bind(req.actor_account_id)
    .bind(req.consent_id)
    .bind(snapshot.total_paise)
    .bind(hold_expires_at)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    if let Some(machine_id) = equipment_id {
        create_machine_claim_in_tx(
            &mut tx,
            machine_id,
            Some(booking_id),
            window_start,
            window_end,
            MachineClaimState::Held,
            Some(hold_expires_at),
            now,
        )
        .await?;
    }

    if let Some(cid) = crew_id {
        let count = worker_count.ok_or_else(|| {
            DomainError::Validation("labour quote missing worker_count".to_string())
        })?;
        allocate_crew_capacity_in_tx(&mut tx, cid, booking_id, window_start, window_end, count)
            .await?;
    }

    sqlx::query("UPDATE quotes SET state = 'CONFIRMED' WHERE id = $1")
        .bind(quote_id)
        .execute(&mut *tx)
        .await
        .map_err(map_sqlx_error)?;

    sqlx::query(
        r#"
        UPDATE tasks
        SET state = 'AWAITING_PROVIDER',
            current_booking_id = $2,
            row_version = row_version + 1,
            updated_at = $3
        WHERE id = $1
        "#,
    )
    .bind(task_id)
    .bind(booking_id)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    let response = ConfirmQuoteResponse {
        booking_id,
        status: BookingStatus::AwaitingProvider.as_str().to_string(),
        hold_expires_at,
        version: 1,
        provider_confirmed: false,
        next: "PROVIDER_ACCEPT".to_string(),
    };

    append_audit_event(
        &mut tx,
        now,
        "FARMER",
        &req.actor_account_id.to_string(),
        "booking.held",
        "BOOKING",
        booking_id,
        trace_id,
        Some(&req.confirm_scope),
        &json!({
            "quote_id": quote_id,
            "total_paise": snapshot.total_paise,
            "consent_id": req.consent_id
        }),
    )
    .await?;

    append_outbox_event(
        &mut tx,
        &CanonicalEvent {
            event_id: Uuid::now_v7(),
            event_type: "booking.held".to_string(),
            aggregate_type: "BOOKING".to_string(),
            aggregate_id: booking_id,
            aggregate_version: 1,
            occurred_at: now,
            producer: "khetraah-api".to_string(),
            actor: ActorRef {
                kind: "FARMER".to_string(),
                r#ref: req.actor_account_id.to_string(),
            },
            trace_id: trace_id.to_string(),
            correlation_id: work_plan_id.to_string(),
            schema_version: 1,
            payload: serde_json::to_value(&response).expect("serialize confirm response"),
        },
    )
    .await?;

    let resp_json = serde_json::to_value(&response).expect("serialize response");
    finalize_idempotency(
        &mut tx,
        req.actor_account_id,
        "confirm_quote",
        idem_key,
        201,
        &resp_json,
    )
    .await?;

    tx.commit().await.map_err(map_sqlx_error)?;
    Ok((201, response))
}

/// Provider accepts an `AWAITING_PROVIDER` booking inside one transaction.
/// Confirms the machine claim if present, updates task state to `CONFIRMED`,
/// clears `PREDECESSOR_RISK` on downstream tasks whose required predecessors are now confirmed,
/// and updates plan status + audit + outbox.
pub async fn accept_booking(
    pool: &PgPool,
    booking_id: Uuid,
    req: &BookingActionRequest,
    now: DateTime<Utc>,
    trace_id: &str,
) -> Result<BookingActionResponse, DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;

    let row = sqlx::query(
        r#"
        SELECT id, work_plan_id, task_id, status, hold_expires_at, row_version
        FROM bookings
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(booking_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(map_sqlx_error)?
    .ok_or_else(|| DomainError::NotFound(format!("booking {booking_id} not found")))?;

    let work_plan_id: Uuid = row.get("work_plan_id");
    let task_id: Uuid = row.get("task_id");
    let status_str: String = row.get("status");
    let hold_expires_at: DateTime<Utc> = row.get("hold_expires_at");
    let row_version: i64 = row.get("row_version");

    if row_version != req.expected_version {
        return Err(DomainError::VersionConflict(format!(
            "expected booking version {}, actual {}",
            req.expected_version, row_version
        )));
    }

    if now >= hold_expires_at {
        return Err(DomainError::QuoteExpired(
            "booking hold has expired before provider acceptance".to_string(),
        ));
    }

    let current = BookingStatus::from_str(&status_str)?;
    let next_status = current.transition(BookingEvent::Accept)?;
    let next_version = row_version + 1;

    sqlx::query(
        r#"
        UPDATE bookings
        SET status = $2, provider_confirmed = true, row_version = $3, updated_at = $4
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
        SET state = 'CONFIRMED', row_version = row_version + 1
        WHERE booking_id = $1 AND state = 'HELD'
        "#,
    )
    .bind(booking_id)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    sqlx::query(
        r#"
        UPDATE tasks
        SET state = 'CONFIRMED',
            risk_overlay = 'NONE',
            current_booking_id = $2,
            row_version = row_version + 1,
            updated_at = $3
        WHERE id = $1
        "#,
    )
    .bind(task_id)
    .bind(booking_id)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    // Clear PREDECESSOR_RISK on downstream required successors if all their required predecessors are CONFIRMED.
    sqlx::query(
        r#"
        UPDATE tasks succ
        SET risk_overlay = 'NONE', row_version = succ.row_version + 1, updated_at = $2
        WHERE succ.work_plan_id = $1
          AND succ.risk_overlay = 'PREDECESSOR_RISK'
          AND NOT EXISTS (
              SELECT 1
              FROM task_dependencies td
              JOIN tasks pred ON pred.id = td.predecessor_task_id
              WHERE td.successor_task_id = succ.id
                AND td.kind = 'REQUIRED'
                AND pred.state <> 'CONFIRMED'
          )
        "#,
    )
    .bind(work_plan_id)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    // Supersede any PROPOSED revision once the replacement booking is confirmed.
    sqlx::query(
        r#"
        UPDATE plan_revisions
        SET status = 'ACCEPTED'
        WHERE work_plan_id = $1 AND status = 'PROPOSED'
        "#,
    )
    .bind(work_plan_id)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    sqlx::query(
        r#"
        UPDATE work_plans
        SET status = 'PARTIALLY_COMMITTED', row_version = row_version + 1, updated_at = $2
        WHERE id = $1
        "#,
    )
    .bind(work_plan_id)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    append_audit_event(
        &mut tx,
        now,
        "PROVIDER",
        &req.actor_ref,
        "booking.accepted",
        "BOOKING",
        booking_id,
        trace_id,
        req.reason.as_deref(),
        &json!({"work_plan_id": work_plan_id, "task_id": task_id}),
    )
    .await?;

    append_outbox_event(
        &mut tx,
        &CanonicalEvent {
            event_id: Uuid::now_v7(),
            event_type: "booking.accepted".to_string(),
            aggregate_type: "BOOKING".to_string(),
            aggregate_id: booking_id,
            aggregate_version: next_version,
            occurred_at: now,
            producer: "khetraah-api".to_string(),
            actor: ActorRef {
                kind: "PROVIDER".to_string(),
                r#ref: req.actor_ref.clone(),
            },
            trace_id: trace_id.to_string(),
            correlation_id: work_plan_id.to_string(),
            schema_version: 1,
            payload: json!({
                "booking_id": booking_id,
                "task_id": task_id,
                "status": "CONFIRMED"
            }),
        },
    )
    .await?;

    tx.commit().await.map_err(map_sqlx_error)?;

    Ok(BookingActionResponse {
        booking_id,
        status: next_status.as_str().to_string(),
        provider_confirmed: true,
        version: next_version,
    })
}

/// Provider declines or actor cancels a booking, releasing machine claims and
/// releasing labour allocations exactly once.
pub async fn decline_or_cancel_booking(
    pool: &PgPool,
    booking_id: Uuid,
    event: BookingEvent,
    req: &BookingActionRequest,
    now: DateTime<Utc>,
    trace_id: &str,
) -> Result<BookingActionResponse, DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;

    let row = sqlx::query(
        r#"
        SELECT id, work_plan_id, task_id, status, provider_confirmed, row_version
        FROM bookings
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(booking_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(map_sqlx_error)?
    .ok_or_else(|| DomainError::NotFound(format!("booking {booking_id} not found")))?;

    let work_plan_id: Uuid = row.get("work_plan_id");
    let task_id: Uuid = row.get("task_id");
    let status_str: String = row.get("status");
    let provider_confirmed: bool = row.get("provider_confirmed");
    let row_version: i64 = row.get("row_version");

    if row_version != req.expected_version {
        return Err(DomainError::VersionConflict(format!(
            "expected booking version {}, actual {}",
            req.expected_version, row_version
        )));
    }

    let current = BookingStatus::from_str(&status_str)?;
    let next_status = current.transition(event)?;
    let next_version = row_version + 1;

    sqlx::query(
        r#"
        UPDATE bookings
        SET status = $2, cancellation_reason = $3, row_version = $4, updated_at = $5
        WHERE id = $1
        "#,
    )
    .bind(booking_id)
    .bind(next_status.as_str())
    .bind(req.reason.as_deref())
    .bind(next_version)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    sqlx::query(
        r#"
        UPDATE machine_claims
        SET state = 'RELEASED', row_version = row_version + 1
        WHERE booking_id = $1 AND state IN ('HELD', 'CONFIRMED', 'IN_SERVICE')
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
        SET state = 'CANCELLED', risk_overlay = 'SUPPLY_RISK',
            row_version = row_version + 1, updated_at = $2
        WHERE id = $1
        "#,
    )
    .bind(task_id)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    let action_name = match event {
        BookingEvent::Decline => "booking.declined",
        _ => "booking.cancelled",
    };

    append_audit_event(
        &mut tx,
        now,
        "ACTOR",
        &req.actor_ref,
        action_name,
        "BOOKING",
        booking_id,
        trace_id,
        req.reason.as_deref(),
        &json!({"work_plan_id": work_plan_id, "task_id": task_id}),
    )
    .await?;

    append_outbox_event(
        &mut tx,
        &CanonicalEvent {
            event_id: Uuid::now_v7(),
            event_type: action_name.to_string(),
            aggregate_type: "BOOKING".to_string(),
            aggregate_id: booking_id,
            aggregate_version: next_version,
            occurred_at: now,
            producer: "khetraah-api".to_string(),
            actor: ActorRef {
                kind: "ACTOR".to_string(),
                r#ref: req.actor_ref.clone(),
            },
            trace_id: trace_id.to_string(),
            correlation_id: work_plan_id.to_string(),
            schema_version: 1,
            payload: json!({
                "booking_id": booking_id,
                "status": next_status.as_str()
            }),
        },
    )
    .await?;

    tx.commit().await.map_err(map_sqlx_error)?;

    Ok(BookingActionResponse {
        booking_id,
        status: next_status.as_str().to_string(),
        provider_confirmed,
        version: next_version,
    })
}

#[derive(Debug, Clone)]
pub struct BreakdownOutcome {
    pub booking_id: Uuid,
    pub proposed_revision_id: Uuid,
    pub proposed_revision_number: i32,
    pub quote_delta_paise: Option<i64>,
    pub proposed_forecast_paise: i64,
    pub committed_paise: i64,
}

/// Applies `provider.breakdown_reported` in a single PostgreSQL transaction:
/// 1. Cancels the broken machine booking and releases its future machine claim.
/// 2. Preserves all other confirmed bookings (e.g. labour) and marks downstream
///    REQUIRED successors with `PREDECESSOR_RISK`.
/// 3. Evaluates candidate replacement quotes against `latest_finish` (eliminating
///    infeasible options like `quote_machine_c`).
/// 4. Persists a new immutable `PROPOSED` plan revision with `requires_explicit_confirmation = true`
///    and creates ZERO new bookings.
pub async fn apply_provider_breakdown(
    pool: &PgPool,
    booking_id: Uuid,
    actor_ref: &str,
    reason: &str,
    now: DateTime<Utc>,
    trace_id: &str,
) -> Result<BreakdownOutcome, DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;

    let booking_row = sqlx::query(
        r#"
        SELECT id, work_plan_id, task_id, status, committed_paise, row_version
        FROM bookings
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(booking_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(map_sqlx_error)?
    .ok_or_else(|| DomainError::NotFound(format!("booking {booking_id} not found")))?;

    let work_plan_id: Uuid = booking_row.get("work_plan_id");
    let broken_task_id: Uuid = booking_row.get("task_id");
    let status_str: String = booking_row.get("status");
    let cancelled_paise: i64 = booking_row.get("committed_paise");
    let row_version: i64 = booking_row.get("row_version");

    // Lock the work plan to serialize plan revision numbering.
    let plan_row = sqlx::query(
        r#"
        SELECT current_revision_number
        FROM work_plans
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(work_plan_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;
    let current_rev: i32 = plan_row.get("current_revision_number");

    let current_status = BookingStatus::from_str(&status_str)?;
    let next_status = current_status.transition(BookingEvent::ReportBreakdown)?;
    let next_version = row_version + 1;

    sqlx::query(
        r#"
        UPDATE bookings
        SET status = $2, cancellation_reason = $3, row_version = $4, updated_at = $5
        WHERE id = $1
        "#,
    )
    .bind(booking_id)
    .bind(next_status.as_str())
    .bind(reason)
    .bind(next_version)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    // Release future machine claim.
    sqlx::query(
        r#"
        UPDATE machine_claims
        SET state = 'RELEASED', row_version = row_version + 1
        WHERE booking_id = $1 AND state IN ('HELD', 'CONFIRMED', 'IN_SERVICE')
        "#,
    )
    .bind(booking_id)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    // Update broken task state to CANCELLED with SUPPLY_RISK.
    sqlx::query(
        r#"
        UPDATE tasks
        SET state = 'CANCELLED', risk_overlay = $2,
            row_version = row_version + 1, updated_at = $3
        WHERE id = $1
        "#,
    )
    .bind(broken_task_id)
    .bind(RiskOverlay::SupplyRisk.as_str())
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    // Load tasks & dependency edges for topological impact analysis.
    let task_rows = sqlx::query(
        r#"
        SELECT id, latest_finish
        FROM tasks
        WHERE work_plan_id = $1
        ORDER BY id ASC
        "#,
    )
    .bind(work_plan_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    let mut task_ids = Vec::with_capacity(task_rows.len());
    let mut broken_latest_finish: Option<DateTime<Utc>> = None;
    for r in &task_rows {
        let tid: Uuid = r.get("id");
        task_ids.push(tid);
        if tid == broken_task_id {
            broken_latest_finish = r.get("latest_finish");
        }
    }

    let edge_rows = sqlx::query(
        r#"
        SELECT predecessor_task_id, successor_task_id, kind
        FROM task_dependencies
        WHERE work_plan_id = $1
        "#,
    )
    .bind(work_plan_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    let edges: Vec<DependencyEdge> = edge_rows
        .into_iter()
        .map(|r| DependencyEdge {
            predecessor: r.get("predecessor_task_id"),
            successor: r.get("successor_task_id"),
            kind: r.get("kind"),
        })
        .collect();

    // Sum remaining confirmed bookings on this work plan (excluding the cancelled machine booking).
    let remaining_committed: i64 = sqlx::query_scalar(
        r#"
        SELECT COALESCE(SUM(committed_paise), 0)::bigint
        FROM bookings
        WHERE work_plan_id = $1 AND status = 'CONFIRMED'
        "#,
    )
    .bind(work_plan_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    // Load OFFERED candidate replacement quotes for the broken task.
    let cand_rows = sqlx::query(
        r#"
        SELECT id, provider_id, window_start, window_end, total_paise
        FROM quotes
        WHERE task_id = $1
          AND state = 'OFFERED'
          AND expires_at > $2
        "#,
    )
    .bind(broken_task_id)
    .bind(now)
    .fetch_all(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    let mut candidates = Vec::with_capacity(cand_rows.len());
    for r in cand_rows {
        candidates.push(CandidateQuote {
            quote_id: r.get("id"),
            provider_id: r.get("provider_id"),
            window_start: r.get("window_start"),
            window_end: r.get("window_end"),
            total_paise: Paise::new(r.get::<i64, _>("total_paise"))?,
        });
    }

    let replan = compute_breakdown_replan(
        &task_ids,
        &edges,
        broken_task_id,
        Paise::new(cancelled_paise)?,
        Paise::new(remaining_committed)?,
        broken_latest_finish,
        &candidates,
    )?;

    // Mark affected downstream tasks with PREDECESSOR_RISK while preserving their CONFIRMED state.
    for (succ_id, risk) in &replan.affected_successor_tasks {
        sqlx::query(
            r#"
            UPDATE tasks
            SET risk_overlay = $2, row_version = row_version + 1, updated_at = $3
            WHERE id = $1
            "#,
        )
        .bind(succ_id)
        .bind(risk.as_str())
        .bind(now)
        .execute(&mut *tx)
        .await
        .map_err(map_sqlx_error)?;
    }

    // Persist new immutable PROPOSED plan revision (zero automatic bookings).
    let next_rev_num = current_rev + 1;
    let proposed_rev_id = Uuid::now_v7();
    let snapshot_json = json!({
        "cancelled_booking_id": booking_id,
        "broken_task_id": broken_task_id,
        "selected_replacement_quote_id": replan.selected_replacement.as_ref().map(|q| q.quote_id),
        "rejected_candidate_quote_ids": replan.rejected_candidates,
        "quote_delta_paise": replan.quote_delta_paise,
        "proposed_forecast_paise": replan.proposed_forecast_paise.value(),
        "committed_paise": replan.committed_paise.value(),
        "new_orders_created": 0
    });

    sqlx::query(
        r#"
        INSERT INTO plan_revisions (
            id, work_plan_id, revision_number, status, forecast_paise,
            committed_paise, actual_paid_paise, requires_explicit_confirmation,
            reason, snapshot_json, created_at
        )
        VALUES ($1, $2, $3, 'PROPOSED', $4, $5, 0, true, $6, $7, $8)
        "#,
    )
    .bind(proposed_rev_id)
    .bind(work_plan_id)
    .bind(next_rev_num)
    .bind(replan.proposed_forecast_paise.value())
    .bind(replan.committed_paise.value())
    .bind(reason)
    .bind(&snapshot_json)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    sqlx::query(
        r#"
        UPDATE work_plans
        SET status = 'PARTIALLY_COMMITTED',
            current_revision_number = $2,
            row_version = row_version + 1,
            updated_at = $3
        WHERE id = $1
        "#,
    )
    .bind(work_plan_id)
    .bind(next_rev_num)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    append_audit_event(
        &mut tx,
        now,
        "PROVIDER",
        actor_ref,
        "provider.breakdown_reported",
        "BOOKING",
        booking_id,
        trace_id,
        Some(reason),
        &snapshot_json,
    )
    .await?;

    append_outbox_event(
        &mut tx,
        &CanonicalEvent {
            event_id: Uuid::now_v7(),
            event_type: "plan.proposed".to_string(),
            aggregate_type: "WORK_PLAN".to_string(),
            aggregate_id: work_plan_id,
            aggregate_version: i64::from(next_rev_num),
            occurred_at: now,
            producer: "khetraah-worker".to_string(),
            actor: ActorRef {
                kind: "PROVIDER".to_string(),
                r#ref: actor_ref.to_string(),
            },
            trace_id: trace_id.to_string(),
            correlation_id: work_plan_id.to_string(),
            schema_version: 1,
            payload: snapshot_json,
        },
    )
    .await?;

    tx.commit().await.map_err(map_sqlx_error)?;

    Ok(BreakdownOutcome {
        booking_id,
        proposed_revision_id: proposed_rev_id,
        proposed_revision_number: next_rev_num,
        quote_delta_paise: replan.quote_delta_paise,
        proposed_forecast_paise: replan.proposed_forecast_paise.value(),
        committed_paise: replan.committed_paise.value(),
    })
}
