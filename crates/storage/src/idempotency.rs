use khetraah_contracts::DomainError;
use serde_json::Value;
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

use crate::pool::map_sqlx_error;

#[derive(Debug)]
pub enum IdempotencyOutcome {
    Proceed,
    Replay { status_code: u16, body: Value },
}

/// Checks or reserves an idempotency key inside the caller's PostgreSQL transaction.
/// - New key -> inserts placeholder row and returns `Proceed`.
/// - Existing key with matching `request_sha256` -> returns `Replay` with stored response.
/// - Existing key with differing `request_sha256` -> returns `Err(DomainError::IdempotencyKeyReused)` (HTTP 409).
pub async fn check_or_reserve_idempotency(
    tx: &mut Transaction<'_, Postgres>,
    actor_id: Uuid,
    operation: &str,
    idem_key: &str,
    request_sha256: &str,
) -> Result<IdempotencyOutcome, DomainError> {
    let inserted = sqlx::query(
        r#"
        INSERT INTO request_idempotency (actor_id, operation, idem_key, request_sha256)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (actor_id, operation, idem_key) DO NOTHING
        "#,
    )
    .bind(actor_id)
    .bind(operation)
    .bind(idem_key)
    .bind(request_sha256)
    .execute(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;

    if inserted.rows_affected() == 1 {
        return Ok(IdempotencyOutcome::Proceed);
    }

    let existing = sqlx::query(
        r#"
        SELECT request_sha256, response_code, response_body
        FROM request_idempotency
        WHERE actor_id = $1 AND operation = $2 AND idem_key = $3
        FOR UPDATE
        "#,
    )
    .bind(actor_id)
    .bind(operation)
    .bind(idem_key)
    .fetch_one(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;

    let stored_hash: String = existing.get("request_sha256");
    if stored_hash != request_sha256 {
        return Err(DomainError::IdempotencyKeyReused(format!(
            "Idempotency-Key '{idem_key}' was already used for operation '{operation}' with a different payload"
        )));
    }

    let response_code: Option<i32> = existing.get("response_code");
    let response_body: Option<Value> = existing.get("response_body");

    match (response_code, response_body) {
        (Some(code), Some(body)) => Ok(IdempotencyOutcome::Replay {
            status_code: code as u16,
            body,
        }),
        _ => Err(DomainError::VersionConflict(
            "idempotent request is still in progress".to_string(),
        )),
    }
}

pub async fn finalize_idempotency(
    tx: &mut Transaction<'_, Postgres>,
    actor_id: Uuid,
    operation: &str,
    idem_key: &str,
    status_code: u16,
    response_body: &Value,
) -> Result<(), DomainError> {
    sqlx::query(
        r#"
        UPDATE request_idempotency
        SET response_code = $4, response_body = $5
        WHERE actor_id = $1 AND operation = $2 AND idem_key = $3
        "#,
    )
    .bind(actor_id)
    .bind(operation)
    .bind(idem_key)
    .bind(status_code as i32)
    .bind(response_body)
    .execute(&mut **tx)
    .await
    .map_err(map_sqlx_error)?;
    Ok(())
}
