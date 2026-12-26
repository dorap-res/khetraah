use std::sync::Arc;

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use khetraah_contracts::dto::{
    BookingActionRequest, BookingActionResponse, ConfirmQuoteRequest, ConfirmQuoteResponse,
    ConsentResponse, CreateConsentRequest, FinanceReferralRequest, FinanceReferralResponse,
    HealthResponse, InboundEventAck, InboundEventRequest, PlanSummaryResponse, QuoteResponse,
    SeedEvaluateRequest, SeedEvaluateResponse, SoilEvaluateRequest, SoilEvaluateResponse,
    WarehouseEvaluateRequest, WarehouseEvaluateResponse,
};
use khetraah_contracts::{Clock, DomainError};
use khetraah_domain::{
    evaluate_finance_referral, evaluate_seed, evaluate_soil, evaluate_warehouse, BookingEvent,
};
use khetraah_storage::audit_outbox::ingest_inbound_event;
use khetraah_storage::bookings::{
    accept_booking, apply_provider_breakdown, confirm_quote, decline_or_cancel_booking,
};
use khetraah_storage::plans::{create_consent, get_plan_summary, get_quote};
use serde_json::json;
use sqlx::PgPool;
use tower_http::trace::TraceLayer;
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub clock: Arc<dyn Clock>,
}

pub struct ApiError {
    pub error: DomainError,
    pub trace_id: String,
}

impl ApiError {
    pub fn new(error: DomainError, trace_id: impl Into<String>) -> Self {
        Self {
            error,
            trace_id: trace_id.into(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = self.error.status_code();
        let problem = self.error.to_problem_details(self.trace_id);
        (
            status,
            [(http::header::CONTENT_TYPE, "application/problem+json")],
            Json(problem),
        )
            .into_response()
    }
}

fn trace_id_from_headers(headers: &HeaderMap) -> String {
    headers
        .get("x-trace-id")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
        .unwrap_or_else(|| format!("tr_{}", Uuid::now_v7()))
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/health/live", get(health_live))
        .route("/health/ready", get(health_ready))
        .route("/api/v1/consents", post(handle_create_consent))
        .route("/api/v1/plans/{id}", get(handle_get_plan))
        .route("/api/v1/quotes/{id}", get(handle_get_quote))
        .route("/api/v1/quotes/{id}/confirm", post(handle_confirm_quote))
        .route("/api/v1/bookings/{id}/accept", post(handle_accept_booking))
        .route(
            "/api/v1/bookings/{id}/decline",
            post(handle_decline_booking),
        )
        .route("/api/v1/bookings/{id}/cancel", post(handle_cancel_booking))
        .route(
            "/api/v1/bookings/{id}/breakdown",
            post(handle_breakdown_booking),
        )
        .route("/api/v1/inbound-events", post(handle_inbound_event))
        .route("/api/v1/soil/evaluate", post(handle_soil_evaluate))
        .route("/api/v1/seed/evaluate", post(handle_seed_evaluate))
        .route(
            "/api/v1/warehouses/evaluate",
            post(handle_warehouse_evaluate),
        )
        .route("/api/v1/referrals", post(handle_finance_referral))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn health_live() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok".to_string(),
        service: "khetraah-api".to_string(),
    })
}

async fn health_ready(State(state): State<AppState>) -> Result<Json<HealthResponse>, ApiError> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await
        .map_err(|e| {
            ApiError::new(
                DomainError::Internal(format!("database readiness check failed: {e}")),
                "health-ready",
            )
        })?;
    Ok(Json(HealthResponse {
        status: "ready".to_string(),
        service: "khetraah-api".to_string(),
    }))
}

async fn handle_create_consent(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateConsentRequest>,
) -> Result<(StatusCode, Json<ConsentResponse>), ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let resp = create_consent(&state.pool, &req, state.clock.now(), &trace_id)
        .await
        .map_err(|e| ApiError::new(e, trace_id))?;
    Ok((StatusCode::CREATED, Json(resp)))
}

async fn handle_get_plan(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<Uuid>,
) -> Result<Json<PlanSummaryResponse>, ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let resp = get_plan_summary(&state.pool, plan_id)
        .await
        .map_err(|e| ApiError::new(e, trace_id))?;
    Ok(Json(resp))
}

async fn handle_get_quote(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(quote_id): Path<Uuid>,
) -> Result<Json<QuoteResponse>, ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let resp = get_quote(&state.pool, quote_id)
        .await
        .map_err(|e| ApiError::new(e, trace_id))?;
    Ok(Json(resp))
}

async fn handle_confirm_quote(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(quote_id): Path<Uuid>,
    Json(req): Json<ConfirmQuoteRequest>,
) -> Result<(StatusCode, Json<ConfirmQuoteResponse>), ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let idem_key = headers
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            ApiError::new(
                DomainError::Validation("Idempotency-Key header is required".to_string()),
                trace_id.clone(),
            )
        })?;

    let (code, resp) = confirm_quote(
        &state.pool,
        quote_id,
        idem_key,
        &req,
        state.clock.now(),
        &trace_id,
    )
    .await
    .map_err(|e| ApiError::new(e, trace_id))?;

    let status = StatusCode::from_u16(code).unwrap_or(StatusCode::CREATED);
    Ok((status, Json(resp)))
}

async fn handle_accept_booking(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(booking_id): Path<Uuid>,
    Json(req): Json<BookingActionRequest>,
) -> Result<Json<BookingActionResponse>, ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let resp = accept_booking(&state.pool, booking_id, &req, state.clock.now(), &trace_id)
        .await
        .map_err(|e| ApiError::new(e, trace_id))?;
    Ok(Json(resp))
}

async fn handle_decline_booking(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(booking_id): Path<Uuid>,
    Json(req): Json<BookingActionRequest>,
) -> Result<Json<BookingActionResponse>, ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let resp = decline_or_cancel_booking(
        &state.pool,
        booking_id,
        BookingEvent::Decline,
        &req,
        state.clock.now(),
        &trace_id,
    )
    .await
    .map_err(|e| ApiError::new(e, trace_id))?;
    Ok(Json(resp))
}

async fn handle_cancel_booking(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(booking_id): Path<Uuid>,
    Json(req): Json<BookingActionRequest>,
) -> Result<Json<BookingActionResponse>, ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let resp = decline_or_cancel_booking(
        &state.pool,
        booking_id,
        BookingEvent::Cancel,
        &req,
        state.clock.now(),
        &trace_id,
    )
    .await
    .map_err(|e| ApiError::new(e, trace_id))?;
    Ok(Json(resp))
}

async fn handle_breakdown_booking(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(booking_id): Path<Uuid>,
    Json(req): Json<BookingActionRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let reason = req.reason.as_deref().unwrap_or("MECHANICAL_FAILURE");
    let outcome = apply_provider_breakdown(
        &state.pool,
        booking_id,
        &req.actor_ref,
        reason,
        state.clock.now(),
        &trace_id,
    )
    .await
    .map_err(|e| ApiError::new(e, trace_id))?;

    Ok(Json(json!({
        "booking_id": outcome.booking_id,
        "status": "CANCELLED",
        "proposed_revision_id": outcome.proposed_revision_id,
        "proposed_revision_number": outcome.proposed_revision_number,
        "quote_delta_paise": outcome.quote_delta_paise,
        "proposed_forecast_paise": outcome.proposed_forecast_paise,
        "committed_paise": outcome.committed_paise,
        "new_order_count": 0
    })))
}

async fn handle_inbound_event(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<InboundEventRequest>,
) -> Result<(StatusCode, Json<InboundEventAck>), ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let ack = ingest_inbound_event(&state.pool, &req, state.clock.now())
        .await
        .map_err(|e| ApiError::new(e, trace_id))?;
    Ok((StatusCode::ACCEPTED, Json(ack)))
}

async fn handle_soil_evaluate(Json(req): Json<SoilEvaluateRequest>) -> Json<SoilEvaluateResponse> {
    Json(evaluate_soil(&req))
}

async fn handle_seed_evaluate(Json(req): Json<SeedEvaluateRequest>) -> Json<SeedEvaluateResponse> {
    Json(evaluate_seed(&req))
}

async fn handle_warehouse_evaluate(
    headers: HeaderMap,
    Json(req): Json<WarehouseEvaluateRequest>,
) -> Result<Json<WarehouseEvaluateResponse>, ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let resp = evaluate_warehouse(&req).map_err(|e| ApiError::new(e, trace_id))?;
    Ok(Json(resp))
}

async fn handle_finance_referral(
    headers: HeaderMap,
    Json(req): Json<FinanceReferralRequest>,
) -> Result<(StatusCode, Json<FinanceReferralResponse>), ApiError> {
    let trace_id = trace_id_from_headers(&headers);
    let resp = evaluate_finance_referral(&req).map_err(|e| ApiError::new(e, trace_id))?;
    // Fail-closed: HTTP 422 when referral gate is closed, with zero outbound referrals.
    Ok((StatusCode::UNPROCESSABLE_ENTITY, Json(resp)))
}
