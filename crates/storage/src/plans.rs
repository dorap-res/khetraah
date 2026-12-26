use chrono::{DateTime, Utc};
use khetraah_contracts::dto::{
    ConsentResponse, CreateConsentRequest, PlanCostSummary, PlanSummaryResponse, PlanTaskSummary,
    ProposedRevisionSummary, QuoteLineDto, QuoteResponse,
};
use khetraah_contracts::{canonical_sha256_json, ActorRef, CanonicalEvent, DomainError};
use rust_decimal::Decimal;
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::audit_outbox::{append_audit_event, append_outbox_event};
use crate::pool::map_sqlx_error;

pub async fn create_consent(
    pool: &PgPool,
    req: &CreateConsentRequest,
    now: DateTime<Utc>,
    trace_id: &str,
) -> Result<ConsentResponse, DomainError> {
    let mut tx = pool.begin().await.map_err(map_sqlx_error)?;
    let consent_id = Uuid::now_v7();
    let scope_hash = canonical_sha256_json(&json!({
        "purpose": req.purpose,
        "recipient_ref": req.recipient_ref,
        "field_scope": req.field_scope,
        "policy_version": req.policy_version,
    }));

    sqlx::query(
        r#"
        INSERT INTO consent_events (
            id, subject_account_id, actor_account_id, purpose, recipient_ref,
            field_scope, scope_hash, policy_version, locale, event_kind, issued_at, expires_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'GRANTED', $10, $11)
        "#,
    )
    .bind(consent_id)
    .bind(req.subject_account_id)
    .bind(req.actor_account_id)
    .bind(&req.purpose)
    .bind(&req.recipient_ref)
    .bind(&req.field_scope)
    .bind(&scope_hash)
    .bind(&req.policy_version)
    .bind(&req.locale)
    .bind(now)
    .bind(req.expires_at)
    .execute(&mut *tx)
    .await
    .map_err(map_sqlx_error)?;

    append_audit_event(
        &mut tx,
        now,
        "FARMER",
        &req.actor_account_id.to_string(),
        "consent.granted",
        "CONSENT",
        consent_id,
        trace_id,
        Some(&req.purpose),
        &json!({"scope_hash": scope_hash}),
    )
    .await?;

    append_outbox_event(
        &mut tx,
        &CanonicalEvent {
            event_id: Uuid::now_v7(),
            event_type: "consent.granted".to_string(),
            aggregate_type: "CONSENT".to_string(),
            aggregate_id: consent_id,
            aggregate_version: 1,
            occurred_at: now,
            producer: "khetraah-api".to_string(),
            actor: ActorRef {
                kind: "FARMER".to_string(),
                r#ref: req.actor_account_id.to_string(),
            },
            trace_id: trace_id.to_string(),
            correlation_id: consent_id.to_string(),
            schema_version: 1,
            payload: json!({
                "consent_id": consent_id,
                "purpose": req.purpose,
                "scope_hash": scope_hash
            }),
        },
    )
    .await?;

    tx.commit().await.map_err(map_sqlx_error)?;

    Ok(ConsentResponse {
        consent_id,
        event_kind: "GRANTED".to_string(),
        purpose: req.purpose.clone(),
        scope_hash,
        issued_at: now,
        expires_at: req.expires_at,
    })
}

pub async fn get_quote(pool: &PgPool, quote_id: Uuid) -> Result<QuoteResponse, DomainError> {
    let row = sqlx::query(
        r#"
        SELECT id, external_key, revision, task_id, provider_id, state, price_type,
               window_start, window_end, total_paise, currency, terms_version, terms_hash, expires_at
        FROM quotes
        WHERE id = $1
        "#,
    )
    .bind(quote_id)
    .fetch_optional(pool)
    .await
    .map_err(map_sqlx_error)?
    .ok_or_else(|| DomainError::NotFound(format!("quote {quote_id} not found")))?;

    let line_rows = sqlx::query(
        r#"
        SELECT kind, rate_paise, quantity, basis, amount_paise
        FROM quote_lines
        WHERE quote_id = $1
        ORDER BY line_order ASC
        "#,
    )
    .bind(quote_id)
    .fetch_all(pool)
    .await
    .map_err(map_sqlx_error)?;

    let lines = line_rows
        .into_iter()
        .map(|r| QuoteLineDto {
            kind: r.get("kind"),
            rate_paise: r.get("rate_paise"),
            quantity: r.get::<Option<Decimal>, _>("quantity"),
            basis: r.get("basis"),
            amount_paise: r.get("amount_paise"),
        })
        .collect();

    Ok(QuoteResponse {
        quote_id: row.get("id"),
        external_key: row.get("external_key"),
        revision: row.get("revision"),
        task_id: row.get("task_id"),
        provider_id: row.get("provider_id"),
        state: row.get("state"),
        price_type: row.get("price_type"),
        window_start: row.get("window_start"),
        window_end: row.get("window_end"),
        lines,
        total_paise: row.get("total_paise"),
        currency: row.get("currency"),
        terms_version: row.get("terms_version"),
        terms_hash: row.get("terms_hash"),
        expires_at: row.get("expires_at"),
    })
}

pub async fn get_plan_summary(
    pool: &PgPool,
    plan_id: Uuid,
) -> Result<PlanSummaryResponse, DomainError> {
    let plan_row = sqlx::query(
        r#"
        SELECT id, status, current_revision_number, budget_paise
        FROM work_plans
        WHERE id = $1
        "#,
    )
    .bind(plan_id)
    .fetch_optional(pool)
    .await
    .map_err(map_sqlx_error)?
    .ok_or_else(|| DomainError::NotFound(format!("work plan {plan_id} not found")))?;

    let status: String = plan_row.get("status");
    let revision: i32 = plan_row.get("current_revision_number");
    let budget_paise: i64 = plan_row.get("budget_paise");

    let committed_row = sqlx::query(
        r#"
        SELECT
            COALESCE(SUM(CASE WHEN status = 'CONFIRMED' THEN committed_paise ELSE 0 END), 0)::bigint AS committed_paise,
            COALESCE(SUM(actual_paid_paise), 0)::bigint AS actual_paid_paise
        FROM bookings
        WHERE work_plan_id = $1
        "#,
    )
    .bind(plan_id)
    .fetch_one(pool)
    .await
    .map_err(map_sqlx_error)?;

    let committed_paise: i64 = committed_row.get("committed_paise");
    let actual_paid_paise: i64 = committed_row.get("actual_paid_paise");

    let latest_proposed = sqlx::query(
        r#"
        SELECT id, revision_number, forecast_paise, committed_paise,
               requires_explicit_confirmation, reason, snapshot_json
        FROM plan_revisions
        WHERE work_plan_id = $1 AND status = 'PROPOSED'
        ORDER BY revision_number DESC
        LIMIT 1
        "#,
    )
    .bind(plan_id)
    .fetch_optional(pool)
    .await
    .map_err(map_sqlx_error)?;

    let mut broken_task_delta: Option<(Uuid, i64)> = None;
    let proposed_revision = latest_proposed.map(|r| {
        let snapshot: Value = r.get("snapshot_json");
        if let (Some(tid_str), Some(delta)) = (
            snapshot.get("broken_task_id").and_then(Value::as_str),
            snapshot.get("quote_delta_paise").and_then(Value::as_i64),
        ) {
            if let Ok(tid) = Uuid::parse_str(tid_str) {
                broken_task_delta = Some((tid, delta));
            }
        }
        ProposedRevisionSummary {
            revision_id: r.get("id"),
            revision_number: r.get("revision_number"),
            forecast_paise: r.get("forecast_paise"),
            committed_paise: r.get("committed_paise"),
            requires_explicit_confirmation: r.get("requires_explicit_confirmation"),
            reason: r.get("reason"),
        }
    });

    let forecast_paise = if let Some(ref prop) = proposed_revision {
        prop.forecast_paise
    } else if committed_paise > 0 {
        committed_paise
    } else {
        // Sum initial offered feasible quotes (latest revision per task) if nothing committed yet.
        sqlx::query_scalar(
            r#"
            SELECT COALESCE(SUM(forecast_amount), 0)::bigint
            FROM (
                SELECT DISTINCT ON (q.task_id) q.total_paise AS forecast_amount
                FROM quotes q
                JOIN tasks t ON t.id = q.task_id
                WHERE q.work_plan_id = $1
                  AND q.state = 'OFFERED'
                  AND (t.latest_finish IS NULL OR q.window_end <= t.latest_finish)
                ORDER BY q.task_id, q.revision ASC, q.window_end ASC
            ) sub
            "#,
        )
        .bind(plan_id)
        .fetch_one(pool)
        .await
        .map_err(map_sqlx_error)?
    };

    let task_rows = sqlx::query(
        r#"
        SELECT id, external_key, skill, operation, state, risk_overlay, current_booking_id
        FROM tasks
        WHERE work_plan_id = $1
        ORDER BY created_at ASC, external_key ASC
        "#,
    )
    .bind(plan_id)
    .fetch_all(pool)
    .await
    .map_err(map_sqlx_error)?;

    let tasks = task_rows
        .into_iter()
        .map(|r| {
            let task_id: Uuid = r.get("id");
            let quote_delta_paise =
                broken_task_delta.and_then(
                    |(btid, delta)| {
                        if btid == task_id {
                            Some(delta)
                        } else {
                            None
                        }
                    },
                );
            PlanTaskSummary {
                task_id,
                external_key: r.get("external_key"),
                skill: r.get("skill"),
                operation: r.get("operation"),
                state: r.get("state"),
                risk: r.get("risk_overlay"),
                current_booking_id: r.get("current_booking_id"),
                quote_delta_paise,
            }
        })
        .collect();

    Ok(PlanSummaryResponse {
        plan_id,
        revision,
        status,
        cost: PlanCostSummary {
            forecast_paise,
            committed_paise,
            actual_paid_paise,
            budget_paise,
            forecast_is_estimate: true,
        },
        tasks,
        proposed_revision,
    })
}
