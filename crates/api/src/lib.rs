use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use khetraah_domain::{
    BatchSolveRequest, DomainError, UnitEconomicsEvent, DEFAULT_CLUSTER_FIXED_OVERHEAD_PAISE,
};
use khetraah_storage::{FeatureFlagDecision, MemberConfirmInput, Storage};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub storage: Storage,
}

#[derive(Debug, Serialize)]
pub struct ProblemDetails {
    #[serde(rename = "type")]
    pub problem_type: String,
    pub title: String,
    pub status: u16,
    pub code: String,
    pub detail: String,
    pub trace_id: String,
}

pub struct ApiError(pub DomainError);

impl From<DomainError> for ApiError {
    fn from(value: DomainError) -> Self {
        Self(value)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status =
            StatusCode::from_u16(self.0.http_status()).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        let code = self.0.code().to_string();
        let body = ProblemDetails {
            problem_type: format!(
                "https://api.khetraah.invalid/problems/{}",
                code.to_lowercase()
            ),
            title: code.clone(),
            status: status.as_u16(),
            code,
            detail: self.0.to_string(),
            trace_id: Uuid::new_v4().to_string(),
        };
        (status, Json(body)).into_response()
    }
}

#[derive(Debug, Clone)]
struct ActorContext {
    role: String,
    id: String,
}

fn extract_actor(headers: &HeaderMap) -> Result<ActorContext, ApiError> {
    let role = headers
        .get("x-actor-role")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_ascii_uppercase())
        .ok_or_else(|| {
            ApiError(DomainError::Forbidden(
                "missing X-Actor-Role header".to_string(),
            ))
        })?;
    let id = headers
        .get("x-actor-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .ok_or_else(|| {
            ApiError(DomainError::Forbidden(
                "missing X-Actor-Id header".to_string(),
            ))
        })?;
    Ok(ActorContext { role, id })
}

pub fn build_router(storage: Storage) -> Router {
    let state = AppState { storage };
    Router::new()
        .route("/health/live", get(health_live))
        .route("/api/v1/batches", post(create_batch))
        .route("/api/v1/batches/:id", get(get_batch))
        .route(
            "/api/v1/batches/:id/members/:task/propose",
            post(propose_batch_member),
        )
        .route(
            "/api/v1/batches/:id/members/:task/confirm",
            post(confirm_batch_member),
        )
        .route(
            "/api/v1/batches/:id/members/:task/accept",
            post(accept_batch_member),
        )
        .route(
            "/api/v1/batches/:id/members/:task/withdraw",
            post(withdraw_batch_member),
        )
        .route(
            "/api/v1/ops/feature-flags/:cluster_id",
            get(get_feature_flags),
        )
        .route(
            "/api/v1/ops/feature-flags/decide",
            post(decide_feature_flags),
        )
        .route("/api/v1/ops/telemetry/events", post(record_telemetry))
        .route(
            "/api/v1/ops/telemetry/unit-economics/:cluster_id",
            get(get_unit_economics),
        )
        .route("/api/v1/ops/audit/:aggregate_id", get(list_audit_events))
        .with_state(state)
}

async fn health_live() -> impl IntoResponse {
    (StatusCode::OK, Json(serde_json::json!({ "status": "ok" })))
}

async fn create_batch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<BatchSolveRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if !matches!(actor.role.as_str(), "PROVIDER" | "OPS") {
        return Err(ApiError(DomainError::Forbidden(
            "only PROVIDER or OPS may propose a route batch".to_string(),
        )));
    }
    let batch = state
        .storage
        .create_route_batch(req, &actor.id, Utc::now())
        .await?;
    Ok((StatusCode::CREATED, Json(batch.to_provider_view())))
}

async fn get_batch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Response, ApiError> {
    let actor = extract_actor(&headers)?;
    let batch = state.storage.get_route_batch(id).await?;

    match actor.role.as_str() {
        "FARMER" => {
            let view = batch.to_farmer_view(&actor.id)?;
            Ok((StatusCode::OK, Json(view)).into_response())
        }
        "PROVIDER" => {
            if batch.provider_id != actor.id {
                return Err(ApiError(DomainError::Forbidden(
                    "provider cannot view another provider's route batch".to_string(),
                )));
            }
            Ok((StatusCode::OK, Json(batch.to_provider_view())).into_response())
        }
        "OPS" => Ok((StatusCode::OK, Json(batch.to_provider_view())).into_response()),
        _ => Err(ApiError(DomainError::Forbidden(
            "unsupported actor role".to_string(),
        ))),
    }
}

async fn propose_batch_member(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, task)): Path<(Uuid, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if !matches!(actor.role.as_str(), "PROVIDER" | "OPS") {
        return Err(ApiError(DomainError::Forbidden(
            "only PROVIDER or OPS may propose member quotes".to_string(),
        )));
    }
    let member = state
        .storage
        .propose_member_quote(id, &task, &actor.id, Utc::now())
        .await?;
    let batch = state.storage.get_route_batch(id).await?;
    let view = batch.to_farmer_view(&member.farmer_id)?;
    Ok((StatusCode::OK, Json(view)))
}

#[derive(Debug, Deserialize)]
struct ConfirmBody {
    expected_revision: i64,
    terms_hash: String,
    acknowledged_total_paise: i64,
    consent_id: String,
}

async fn confirm_batch_member(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, task)): Path<(Uuid, String)>,
    Json(body): Json<ConfirmBody>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if actor.role != "FARMER" {
        return Err(ApiError(DomainError::Forbidden(
            "only FARMER may confirm their individual batch opt-in quote".to_string(),
        )));
    }
    let _member = state
        .storage
        .confirm_member_opt_in(
            id,
            &task,
            MemberConfirmInput {
                farmer_id: actor.id.clone(),
                expected_revision: body.expected_revision,
                terms_hash: body.terms_hash,
                acknowledged_total_paise: body.acknowledged_total_paise,
                consent_id: body.consent_id,
            },
            Utc::now(),
        )
        .await?;
    let batch = state.storage.get_route_batch(id).await?;
    let view = batch.to_farmer_view(&actor.id)?;
    Ok((StatusCode::OK, Json(view)))
}

async fn accept_batch_member(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, task)): Path<(Uuid, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if actor.role != "PROVIDER" {
        return Err(ApiError(DomainError::Forbidden(
            "only PROVIDER may accept a batch member order".to_string(),
        )));
    }
    let (member, claim) = state
        .storage
        .accept_member_order(id, &task, &actor.id, Utc::now())
        .await?;
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "batch_id": id,
            "task_id": member.task_id,
            "state": member.state,
            "claim_id": claim.claim_id,
            "occupied_start": claim.start_ts,
            "occupied_end": claim.end_ts
        })),
    ))
}

async fn withdraw_batch_member(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, task)): Path<(Uuid, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    let batch = state.storage.get_route_batch(id).await?;

    if actor.role == "FARMER" {
        let owns_task = batch
            .members
            .iter()
            .any(|m| m.task_id == task && m.farmer_id == actor.id);
        if !owns_task {
            return Err(ApiError(DomainError::Forbidden(
                "farmer may only withdraw their own task".to_string(),
            )));
        }
    } else if !matches!(actor.role.as_str(), "PROVIDER" | "OPS") {
        return Err(ApiError(DomainError::Forbidden(
            "unauthorized actor role".to_string(),
        )));
    }

    let (_updated, outcome) = state
        .storage
        .withdraw_member(id, &task, &actor.role, &actor.id, Utc::now())
        .await?;
    Ok((StatusCode::OK, Json(outcome)))
}

async fn get_feature_flags(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(cluster_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if !matches!(actor.role.as_str(), "OPS" | "PROVIDER") {
        return Err(ApiError(DomainError::Forbidden(
            "only OPS or PROVIDER may read cluster feature flags".to_string(),
        )));
    }
    let flags = state
        .storage
        .get_cluster_flags(&cluster_id, Utc::now())
        .await?;
    Ok((StatusCode::OK, Json(flags)))
}

#[derive(Debug, Deserialize)]
struct FeatureFlagBody {
    cluster_id: String,
    yantra_enabled: bool,
    mazdoor_enabled: bool,
    mac08_batching_enabled: bool,
    kill_switch_reason: Option<String>,
}

async fn decide_feature_flags(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<FeatureFlagBody>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if actor.role != "OPS" {
        return Err(ApiError(DomainError::Forbidden(
            "only OPS may update cluster feature flags or kill switches".to_string(),
        )));
    }
    let flags = state
        .storage
        .decide_cluster_flags(
            FeatureFlagDecision {
                cluster_id: body.cluster_id,
                yantra_enabled: body.yantra_enabled,
                mazdoor_enabled: body.mazdoor_enabled,
                mac08_batching_enabled: body.mac08_batching_enabled,
                kill_switch_reason: body.kill_switch_reason,
                actor_id: actor.id,
            },
            Utc::now(),
        )
        .await?;
    Ok((StatusCode::OK, Json(flags)))
}

async fn record_telemetry(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(event): Json<UnitEconomicsEvent>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if actor.role != "OPS" {
        return Err(ApiError(DomainError::Forbidden(
            "only OPS may record telemetry events".to_string(),
        )));
    }
    state.storage.record_telemetry_event(&event).await?;
    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({ "event_id": event.event_id })),
    ))
}

#[derive(Debug, Deserialize)]
struct TelemetryQuery {
    fixed_overhead_paise: Option<i64>,
}

async fn get_unit_economics(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(cluster_id): Path<String>,
    Query(q): Query<TelemetryQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if actor.role != "OPS" {
        return Err(ApiError(DomainError::Forbidden(
            "only OPS may read cluster unit-economics telemetry".to_string(),
        )));
    }
    let fixed = q
        .fixed_overhead_paise
        .unwrap_or(DEFAULT_CLUSTER_FIXED_OVERHEAD_PAISE);
    let summary = state
        .storage
        .get_unit_economics_summary(&cluster_id, fixed)
        .await?;
    Ok((StatusCode::OK, Json(summary)))
}

async fn list_audit_events(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(aggregate_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let actor = extract_actor(&headers)?;
    if actor.role != "OPS" {
        return Err(ApiError(DomainError::Forbidden(
            "only OPS may inspect audit logs".to_string(),
        )));
    }
    let events = state.storage.list_audit_events(&aggregate_id).await?;
    Ok((StatusCode::OK, Json(events)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use chrono::TimeZone;
    use khetraah_domain::{AllocationMode, BatchJobRequest, ServiceCategory, TelemetryOutcome};
    use tower::ServiceExt;

    fn dt(hour: u32, min: u32) -> chrono::DateTime<Utc> {
        Utc.with_ymd_and_hms(2027, 1, 1, hour, min, 0).unwrap()
    }

    fn job(task_id: &str, farmer_id: &str, req_h: u32, latest_h: u32) -> BatchJobRequest {
        BatchJobRequest {
            task_id: task_id.to_string(),
            farmer_id: farmer_id.to_string(),
            farmer_name: format!("SecretName-{farmer_id}"),
            farmer_phone: format!("+9198765432{task_id}"),
            plot_location_exact: format!("18.8511,73.8822-{task_id}"),
            operation: "ROTAVATOR".to_string(),
            coarse_zone: "KHED_VILLAGE_1".to_string(),
            farmer_opt_in: true,
            requested_start: dt(req_h, 0),
            latest_finish: dt(latest_h, 0),
            duration_minutes: 60,
            setup_buffer_minutes: 10,
            base_machine_amount_paise: 205_000,
            operator_wage_paise: 40_000,
            min_operator_wage_paise: 35_000,
            platform_fee_paise: 5_000,
            fee_deducted_from_wage: false,
            weight: 1,
            cancellation_terms: "Free before provider acceptance".to_string(),
        }
    }

    async fn read_json(resp: Response) -> serde_json::Value {
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn end_to_end_batch_flow_privacy_withdrawal_and_kill_switch() {
        let storage = Storage::connect_in_memory().await.unwrap();
        let app = build_router(storage);

        // 1. Provider proposes a 3-job shared route batch (INR 450 = 45,000 paise dispatch).
        let solve_req = BatchSolveRequest {
            cluster_id: "khed-pune".to_string(),
            provider_id: "prov_a".to_string(),
            asset_id: "tractor_1".to_string(),
            operation: "ROTAVATOR".to_string(),
            coarse_zone: "KHED_VILLAGE_1".to_string(),
            shift_start: dt(6, 0),
            shift_end: dt(18, 0),
            depot_travel_minutes: 15,
            default_inter_job_travel_minutes: 15,
            travel_legs: vec![],
            total_dispatch_paise: 45_000,
            allocation_mode: AllocationMode::Equal,
            existing_claims: vec![],
            jobs: vec![
                job("t1", "f1", 7, 12),
                job("t2", "f2", 9, 14),
                job("t3", "f3", 11, 16),
            ],
        };

        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/batches")
                    .header("content-type", "application/json")
                    .header("x-actor-role", "PROVIDER")
                    .header("x-actor-id", "prov_a")
                    .body(Body::from(serde_json::to_string(&solve_req).unwrap()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::CREATED);
        let created = read_json(resp).await;
        let batch_id = created["batch_id"].as_str().unwrap().to_string();

        // 2. Propose quote to t1 via POST /api/v1/batches/:id/members/:task/propose
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/api/v1/batches/{batch_id}/members/t1/propose"))
                    .header("x-actor-role", "PROVIDER")
                    .header("x-actor-id", "prov_a")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let t1_quote = read_json(resp).await;
        assert_eq!(t1_quote["dispatch_share_paise"], 15_000);
        assert_eq!(t1_quote["total_quote_paise"], 225_000);

        // 3. Farmer f1 inspects GET /api/v1/batches/:id -> zero PII/plot leakage of f2/f3!
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/api/v1/batches/{batch_id}"))
                    .header("x-actor-role", "FARMER")
                    .header("x-actor-id", "f1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let f1_view_raw = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        let f1_view_str = String::from_utf8(f1_view_raw.to_vec()).unwrap();
        assert!(!f1_view_str.contains("SecretName-f2"));
        assert!(!f1_view_str.contains("SecretName-f3"));
        assert!(!f1_view_str.contains("+9198765432t2"));
        assert!(!f1_view_str.contains("18.8511,73.8822"));

        // 4. Farmer f1 confirms t1, then Provider accepts t1.
        let confirm_body = serde_json::json!({
            "expected_revision": t1_quote["quote_revision"],
            "terms_hash": t1_quote["terms_hash"],
            "acknowledged_total_paise": 225_000,
            "consent_id": "consent_f1_001"
        });
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/api/v1/batches/{batch_id}/members/t1/confirm"))
                    .header("content-type", "application/json")
                    .header("x-actor-role", "FARMER")
                    .header("x-actor-id", "f1")
                    .body(Body::from(confirm_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);

        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/api/v1/batches/{batch_id}/members/t1/accept"))
                    .header("x-actor-role", "PROVIDER")
                    .header("x-actor-id", "prov_a")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);

        // 5. Farmer f3 withdraws -> f1 confirmed price preserved, f2 repriced.
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/api/v1/batches/{batch_id}/members/t3/withdraw"))
                    .header("x-actor-role", "FARMER")
                    .header("x-actor-id", "f3")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let outcome = read_json(resp).await;
        assert_eq!(
            outcome["preserved_confirmed_tasks"],
            serde_json::json!(["t1"])
        );
        assert_eq!(
            outcome["repriced_unconfirmed_tasks"],
            serde_json::json!(["t2"])
        );

        // 6. Ops activates per-cluster kill switch -> new batch proposals rejected with 422.
        let ks_body = serde_json::json!({
            "cluster_id": "khed-pune",
            "yantra_enabled": true,
            "mazdoor_enabled": false,
            "mac08_batching_enabled": false,
            "kill_switch_reason": "elevated travel delays"
        });
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/ops/feature-flags/decide")
                    .header("content-type", "application/json")
                    .header("x-actor-role", "OPS")
                    .header("x-actor-id", "ops_1")
                    .body(Body::from(ks_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);

        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/batches")
                    .header("content-type", "application/json")
                    .header("x-actor-role", "PROVIDER")
                    .header("x-actor-id", "prov_a")
                    .body(Body::from(serde_json::to_string(&solve_req).unwrap()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let err = read_json(resp).await;
        assert_eq!(err["code"], "BATCHING_DISABLED_FOR_CLUSTER");

        // 7. Record Section 13.3 telemetry and query segmented unit economics.
        let te = UnitEconomicsEvent {
            event_id: Uuid::new_v4(),
            cluster_id: "khed-pune".to_string(),
            category: ServiceCategory::Yantra,
            is_batched: true,
            outcome: TelemetryOutcome::Completed,
            on_time_verified: Some(true),
            ticket_paise: 360_000,
            revenue_paise: 14_400,
            ai_messaging_cost_paise: 800,
            field_support_cost_paise: 2_000,
            payment_cost_paise: 900,
            cancellation_reserve_paise: 700,
            operator_wage_paise: 50_000,
            provider_net_earnings_paise: 250_000,
            machine_minutes: 120,
            predicted_travel_minutes: 15,
            actual_travel_minutes: 16,
            travel_idle_minutes: 16,
            occurred_at: dt(12, 0),
        };
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/ops/telemetry/events")
                    .header("content-type", "application/json")
                    .header("x-actor-role", "OPS")
                    .header("x-actor-id", "ops_1")
                    .body(Body::from(serde_json::to_string(&te).unwrap()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::CREATED);

        let resp = app
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/api/v1/ops/telemetry/unit-economics/khed-pune")
                    .header("x-actor-role", "OPS")
                    .header("x-actor-id", "ops_1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let summary = read_json(resp).await;
        assert_eq!(summary["positive_machinery_contribution"], true);
        assert_eq!(summary["yantra"]["net_contribution_paise"], 10_000);
        assert_eq!(summary["mazdoor"]["completed_jobs"], 0);
    }
}
