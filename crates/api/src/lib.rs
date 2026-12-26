//! KhetRaah HTTP API (`crates/api`):
//! - Deterministic pre-qualification before Python AI or human support
//! - High-density 6+ contiguous village cluster polygon management
//! - OPS-07 FPO B2B subscription contract & billing status with ID-02 scoped delegation
//! - PRD Section 13.3 unit-economics telemetry & G5 cohort expansion gate readiness reports

use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::{get, post},
    Json, Router,
};
use chrono::Utc;
use khetraah_contracts::{
    EconomicsOutcomeKind, G5GateReadinessReport, PrequalifyDecision, PrequalifyRequest,
    ProblemDetails, SubscriptionBillingStatus,
};
use khetraah_domain::{
    cluster::ServiceZone,
    delegation::{ActorContext, ActorRole},
    economics::{OrderFeeTransparency, UnitEconomicsEvent},
    prequalification::{evaluate_prequalification, ProviderSupplyWindow},
    subscription::FpoSubscription,
};
use khetraah_storage::InMemoryRepository;
use khetraah_worker::EconomicsWorker;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const DASHBOARD_HTML: &str = include_str!("dashboard.html");

#[derive(Clone)]
pub struct AppState {
    pub repo: InMemoryRepository,
    pub worker: EconomicsWorker,
}

impl AppState {
    pub fn new(repo: InMemoryRepository) -> Self {
        let worker = EconomicsWorker::new(repo.clone());
        Self { repo, worker }
    }
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/health/live", get(health_live))
        .route("/health/ready", get(health_ready))
        .route("/ops/fpo-dashboard", get(ops_fpo_dashboard_html))
        .route("/api/v1/clusters", get(list_clusters).post(create_cluster))
        .route("/api/v1/clusters/{cluster_id}", get(get_cluster))
        .route("/api/v1/supply-windows", post(add_supply_window))
        .route("/api/v1/requests/prequalify", post(prequalify_request))
        .route(
            "/api/v1/ops/fpo/subscriptions",
            post(create_fpo_subscription),
        )
        .route(
            "/api/v1/ops/fpo/subscriptions/{subscription_id}/sign",
            post(sign_fpo_subscription),
        )
        .route(
            "/api/v1/ops/fpo/clusters/{cluster_id}/dashboard",
            get(get_ops_fpo_dashboard),
        )
        .route(
            "/api/v1/ops/fpo/clusters/{cluster_id}/farmers/export",
            get(export_cluster_farmers),
        )
        .route("/api/v1/telemetry/events", post(record_economics_event))
        .route(
            "/api/v1/telemetry/clusters/{cluster_id}/economics",
            get(get_cluster_economics),
        )
        .route("/api/v1/gates/g5/{cluster_id}", get(get_g5_gate_report))
        .with_state(state)
}

fn problem(
    status: StatusCode,
    code: &str,
    title: &str,
    detail: impl Into<String>,
) -> (StatusCode, Json<ProblemDetails>) {
    (
        status,
        Json(ProblemDetails {
            status: status.as_u16(),
            code: code.to_string(),
            title: title.to_string(),
            detail: detail.into(),
            trace_id: Uuid::new_v4().to_string(),
        }),
    )
}

async fn health_live() -> impl IntoResponse {
    (StatusCode::OK, Json(serde_json::json!({"status": "live"})))
}

async fn health_ready() -> impl IntoResponse {
    (StatusCode::OK, Json(serde_json::json!({"status": "ready"})))
}

async fn ops_fpo_dashboard_html() -> Html<&'static str> {
    Html(DASHBOARD_HTML)
}

async fn list_clusters(
    State(state): State<AppState>,
) -> Result<Json<Vec<ServiceZone>>, (StatusCode, Json<ProblemDetails>)> {
    let zones = state.repo.list_zones().map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "STORAGE_ERROR",
            "Storage error",
            e.to_string(),
        )
    })?;
    Ok(Json(zones))
}

async fn create_cluster(
    State(state): State<AppState>,
    Json(zone): Json<ServiceZone>,
) -> Result<(StatusCode, Json<ServiceZone>), (StatusCode, Json<ProblemDetails>)> {
    zone.validate().map_err(|e| {
        problem(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_CLUSTER_POLYGON",
            "Invalid cluster polygon",
            e.to_string(),
        )
    })?;
    let saved = state.repo.upsert_zone(zone).map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "STORAGE_ERROR",
            "Storage error",
            e.to_string(),
        )
    })?;
    Ok((StatusCode::CREATED, Json(saved)))
}

async fn get_cluster(
    State(state): State<AppState>,
    Path(cluster_id): Path<Uuid>,
) -> Result<Json<ServiceZone>, (StatusCode, Json<ProblemDetails>)> {
    let zone = state.repo.get_zone(cluster_id).map_err(|e| {
        problem(
            StatusCode::NOT_FOUND,
            "CLUSTER_NOT_FOUND",
            "Cluster not found",
            e.to_string(),
        )
    })?;
    Ok(Json(zone))
}

async fn add_supply_window(
    State(state): State<AppState>,
    Json(window): Json<ProviderSupplyWindow>,
) -> Result<(StatusCode, Json<ProviderSupplyWindow>), (StatusCode, Json<ProblemDetails>)> {
    window.validate().map_err(|e| {
        problem(
            StatusCode::UNPROCESSABLE_ENTITY,
            "SUPPLY_POLICY_VIOLATION",
            "Supply policy violation",
            e.to_string(),
        )
    })?;
    let saved = state.repo.add_supply_window(window).map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "STORAGE_ERROR",
            "Storage error",
            e.to_string(),
        )
    })?;
    Ok((StatusCode::CREATED, Json(saved)))
}

/// Deterministic pre-qualification endpoint called BEFORE routing to Python AI or human support.
/// When rejected, immediately returns honest `NOT_AVAILABLE` (`ai_routed: false`, `support_queued: false`)
/// and records a zero-cost `INELIGIBLE_PREQUALIFIED_OUT` telemetry event for G5 denominator reporting.
async fn prequalify_request(
    State(state): State<AppState>,
    Json(req): Json<PrequalifyRequest>,
) -> Result<Json<PrequalifyDecision>, (StatusCode, Json<ProblemDetails>)> {
    let now = Utc::now();
    let zones = state.repo.list_zones().map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "STORAGE_ERROR",
            "Storage error",
            e.to_string(),
        )
    })?;
    let supply = state.repo.list_supply_windows().map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "STORAGE_ERROR",
            "Storage error",
            e.to_string(),
        )
    })?;

    let decision = evaluate_prequalification(&req, &zones, &supply, now).map_err(|e| {
        problem(
            StatusCode::UNPROCESSABLE_ENTITY,
            "PREQUALIFICATION_POLICY_ERROR",
            "Policy guardrail violation",
            e.to_string(),
        )
    })?;

    if !decision.eligible {
        if let Some(zone_id) = decision.zone_id {
            let reason_str = decision
                .reject_reason
                .map(|r| format!("{r:?}").to_uppercase())
                .unwrap_or_else(|| "INELIGIBLE".to_string());
            let ev = UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                zone_id,
                season_code: req.season_code.clone(),
                service_category: req.service_category,
                request_id: req.request_id,
                outcome_kind: EconomicsOutcomeKind::IneligiblePrequalifiedOut,
                ineligible_or_excluded_reason: Some(reason_str),
                completed_gmv_paise: 0,
                disbursed_lender_credit_paise: 0,
                provider_fee_revenue_paise: 0,
                fee_transparency: OrderFeeTransparency {
                    provider_contract_ref: None,
                    farmer_payable_paise: 0,
                    worker_wage_paise: 0,
                    provider_fee_paise: 0,
                    fee_hidden_in_wages: false,
                    fee_hidden_in_farmer_price: false,
                },
                ai_spend_paise: 0,
                stt_spend_paise: 0,
                tts_spend_paise: 0,
                ocr_spend_paise: 0,
                messaging_spend_paise: 0,
                support_minutes: 0,
                support_cost_paise: 0,
                psp_fee_paise: 0,
                loss_reserve_paise: 0,
                failed_request_direct_cost_paise: 0,
                occurred_at: now,
            };
            let _ = state.repo.enqueue_economics_event(ev);
            let _ = state.worker.process_outbox_once(now);
        }
    }

    Ok(Json(decision))
}

#[derive(Debug, Deserialize)]
struct CreateSubscriptionRequest {
    pub zone_id: Uuid,
    pub fpo_org_id: Uuid,
    pub fpo_name: String,
    pub season_code: String,
    pub plan_tier: String,
    pub proposed_seasonal_fee_paise: i64,
}

async fn create_fpo_subscription(
    State(state): State<AppState>,
    Json(req): Json<CreateSubscriptionRequest>,
) -> Result<(StatusCode, Json<FpoSubscription>), (StatusCode, Json<ProblemDetails>)> {
    let now = Utc::now();
    state.repo.get_zone(req.zone_id).map_err(|e| {
        problem(
            StatusCode::NOT_FOUND,
            "CLUSTER_NOT_FOUND",
            "Cluster not found",
            e.to_string(),
        )
    })?;

    let sub = FpoSubscription::new_pilot(
        req.zone_id,
        req.fpo_org_id,
        req.fpo_name,
        req.season_code.clone(),
        req.plan_tier,
        req.proposed_seasonal_fee_paise,
        now,
    )
    .map_err(|e| {
        problem(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_SUBSCRIPTION",
            "Invalid subscription",
            e.to_string(),
        )
    })?;

    let saved = state.repo.upsert_subscription(sub).map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "STORAGE_ERROR",
            "Storage error",
            e.to_string(),
        )
    })?;
    let _ = state
        .worker
        .recompute_cluster_g5_report(req.zone_id, &req.season_code, now);

    Ok((StatusCode::CREATED, Json(saved)))
}

#[derive(Debug, Deserialize)]
struct SignSubscriptionRequest {
    pub signed_contract_ref: String,
    pub billing_status: SubscriptionBillingStatus,
}

async fn sign_fpo_subscription(
    State(state): State<AppState>,
    Path(subscription_id): Path<Uuid>,
    Json(req): Json<SignSubscriptionRequest>,
) -> Result<Json<FpoSubscription>, (StatusCode, Json<ProblemDetails>)> {
    let now = Utc::now();
    let mut sub = state.repo.get_subscription(subscription_id).map_err(|e| {
        problem(
            StatusCode::NOT_FOUND,
            "SUBSCRIPTION_NOT_FOUND",
            "Subscription not found",
            e.to_string(),
        )
    })?;

    sub.sign_written_contract(req.signed_contract_ref, req.billing_status, now)
        .map_err(|e| {
            problem(
                StatusCode::UNPROCESSABLE_ENTITY,
                "CONTRACT_SIGNING_ERROR",
                "Cannot sign contract",
                e.to_string(),
            )
        })?;

    let saved = state.repo.upsert_subscription(sub.clone()).map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "STORAGE_ERROR",
            "Storage error",
            e.to_string(),
        )
    })?;
    let _ = state
        .worker
        .recompute_cluster_g5_report(saved.zone_id, &saved.season_code, now);

    Ok(Json(saved))
}

#[derive(Debug, Deserialize)]
struct SeasonQuery {
    #[serde(default = "default_season")]
    pub season_code: String,
}

fn default_season() -> String {
    "RABI-2026".to_string()
}

#[derive(Debug, Serialize)]
struct OpsFpoDashboardResponse {
    pub cluster: ServiceZone,
    pub subscriptions: Vec<FpoSubscription>,
    pub g5_readiness: G5GateReadinessReport,
    pub delegation_scope_notice: String,
}

fn extract_actor_context(
    headers: &HeaderMap,
    repo: &InMemoryRepository,
) -> Result<ActorContext, (StatusCode, Json<ProblemDetails>)> {
    let role_hdr = headers
        .get("x-actor-role")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("PRODUCT_FINANCE_AUDITOR");
    let role = match role_hdr {
        "FPO_COORDINATOR" => ActorRole::FpoCoordinator,
        "PRODUCT_FINANCE_AUDITOR" => ActorRole::ProductFinanceAuditor,
        "SYSTEM_ADMIN" => ActorRole::SystemAdmin,
        other => {
            return Err(problem(
                StatusCode::UNAUTHORIZED,
                "INVALID_ACTOR_ROLE",
                "Invalid actor role",
                format!("Unsupported actor role header: {other}"),
            ));
        }
    };

    let actor_id = headers
        .get("x-actor-id")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| Uuid::parse_str(s).ok())
        .unwrap_or_else(Uuid::new_v4);

    let delegation = if role == ActorRole::FpoCoordinator {
        repo.get_delegation_for_coordinator(actor_id).map_err(|e| {
            problem(
                StatusCode::INTERNAL_SERVER_ERROR,
                "STORAGE_ERROR",
                "Storage error",
                e.to_string(),
            )
        })?
    } else {
        None
    };

    Ok(ActorContext {
        actor_id,
        role,
        delegation,
    })
}

async fn get_ops_fpo_dashboard(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(cluster_id): Path<Uuid>,
    Query(query): Query<SeasonQuery>,
) -> Result<Json<OpsFpoDashboardResponse>, (StatusCode, Json<ProblemDetails>)> {
    let now = Utc::now();
    let actor = extract_actor_context(&headers, &state.repo)?;
    actor
        .authorize_cluster_dashboard(cluster_id, now)
        .map_err(|e| {
            problem(
                StatusCode::FORBIDDEN,
                "ID02_DELEGATION_DENIED",
                "Scoped delegation denied",
                e.to_string(),
            )
        })?;

    let cluster = state.repo.get_zone(cluster_id).map_err(|e| {
        problem(
            StatusCode::NOT_FOUND,
            "CLUSTER_NOT_FOUND",
            "Cluster not found",
            e.to_string(),
        )
    })?;
    let subscriptions = state
        .repo
        .list_subscriptions_for_zone(cluster_id)
        .map_err(|e| {
            problem(
                StatusCode::INTERNAL_SERVER_ERROR,
                "STORAGE_ERROR",
                "Storage error",
                e.to_string(),
            )
        })?;
    let g5_readiness = state
        .worker
        .recompute_cluster_g5_report(cluster_id, &query.season_code, now)
        .map_err(|e| {
            problem(
                StatusCode::INTERNAL_SERVER_ERROR,
                "WORKER_ERROR",
                "Worker error",
                e.to_string(),
            )
        })?;

    Ok(Json(OpsFpoDashboardResponse {
        cluster,
        subscriptions,
        g5_readiness,
        delegation_scope_notice:
            "ID-02/OPS-07 enforced: aggregated cluster metrics and assigned tasks only; raw farmer PII export disabled."
                .to_string(),
    }))
}

async fn export_cluster_farmers(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(_cluster_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<ProblemDetails>)> {
    let actor = extract_actor_context(&headers, &state.repo)?;
    actor.authorize_farmer_pii_export().map_err(|e| {
        problem(
            StatusCode::FORBIDDEN,
            "OPS07_FARMER_PII_EXPORT_FORBIDDEN",
            "Farmer PII export prohibited",
            e.to_string(),
        )
    })?;
    Ok(Json(serde_json::json!({
        "status": "authorized_admin_audit_only",
        "records": []
    })))
}

async fn record_economics_event(
    State(state): State<AppState>,
    Json(event): Json<UnitEconomicsEvent>,
) -> Result<(StatusCode, Json<G5GateReadinessReport>), (StatusCode, Json<ProblemDetails>)> {
    let now = Utc::now();
    event.validate().map_err(|e| {
        problem(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_ECONOMICS_EVENT",
            "Invalid unit-economics event",
            e.to_string(),
        )
    })?;

    let zone_id = event.zone_id;
    let season_code = event.season_code.clone();

    state.repo.get_zone(zone_id).map_err(|e| {
        problem(
            StatusCode::NOT_FOUND,
            "CLUSTER_NOT_FOUND",
            "Cluster not found",
            e.to_string(),
        )
    })?;
    state.repo.enqueue_economics_event(event).map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "STORAGE_ERROR",
            "Storage error",
            e.to_string(),
        )
    })?;

    let _ = state.worker.process_outbox_once(now).map_err(|e| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "WORKER_ERROR",
            "Worker error",
            e.to_string(),
        )
    })?;

    let report = state
        .worker
        .recompute_cluster_g5_report(zone_id, &season_code, now)
        .map_err(|e| {
            problem(
                StatusCode::INTERNAL_SERVER_ERROR,
                "WORKER_ERROR",
                "Worker error",
                e.to_string(),
            )
        })?;

    Ok((StatusCode::ACCEPTED, Json(report)))
}

async fn get_cluster_economics(
    State(state): State<AppState>,
    Path(cluster_id): Path<Uuid>,
    Query(query): Query<SeasonQuery>,
) -> Result<Json<G5GateReadinessReport>, (StatusCode, Json<ProblemDetails>)> {
    let now = Utc::now();
    let report = state
        .worker
        .recompute_cluster_g5_report(cluster_id, &query.season_code, now)
        .map_err(|e| {
            problem(
                StatusCode::NOT_FOUND,
                "CLUSTER_NOT_FOUND",
                "Cluster not found",
                e.to_string(),
            )
        })?;
    Ok(Json(report))
}

async fn get_g5_gate_report(
    State(state): State<AppState>,
    Path(cluster_id): Path<Uuid>,
    Query(query): Query<SeasonQuery>,
) -> Result<Json<G5GateReadinessReport>, (StatusCode, Json<ProblemDetails>)> {
    get_cluster_economics(State(state), Path(cluster_id), Query(query)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use chrono::Duration;
    use khetraah_contracts::{PrequalificationRejectReason, ServiceCategory};
    use tower::ServiceExt;

    #[tokio::test]
    async fn end_to_end_prequalification_ops07_delegation_and_g5_gate_api() {
        let now = Utc::now();
        let repo = InMemoryRepository::new();
        let (baseline_id, anchor_id) = repo.seed_sandbox_demo(now).unwrap();
        let state = AppState::new(repo.clone());
        let _ = state.worker.process_outbox_once(now).unwrap();
        let app = build_router(state);

        // 1. Out-of-zone pre-qualification rejects immediately without invoking AI or support
        let preq_body = serde_json::to_string(&PrequalifyRequest {
            request_id: Uuid::new_v4(),
            village_code: "UNKNOWN-VILLAGE-99".into(),
            service_category: ServiceCategory::Machinery,
            requested_start: now + Duration::hours(2),
            requested_end: now + Duration::hours(4),
            season_code: "RABI-2026".into(),
            farmer_fee_paise: 0,
        })
        .unwrap();

        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/requests/prequalify")
                    .header("content-type", "application/json")
                    .body(Body::from(preq_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        let decision: PrequalifyDecision = serde_json::from_slice(&bytes).unwrap();
        assert!(!decision.eligible);
        assert!(!decision.ai_routed);
        assert!(!decision.support_queued);
        assert_eq!(
            decision.reject_reason,
            Some(PrequalificationRejectReason::OutOfServiceZone)
        );

        // 2. Baseline cluster G5 gate is automatically BLOCKED by negative seasonal margin
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!(
                        "/api/v1/gates/g5/{baseline_id}?season_code=RABI-2026"
                    ))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        let baseline_report: G5GateReadinessReport = serde_json::from_slice(&bytes).unwrap();
        assert!(!baseline_report.g5_expansion_allowed);
        assert_eq!(baseline_report.net_seasonal_margin_paise, -1_082_000);

        // 3. Anchor 6-village cluster G5 gate PASSES with positive margin & signed FPO subscription
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!(
                        "/api/v1/gates/g5/{anchor_id}?season_code=RABI-2026"
                    ))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        let anchor_report: G5GateReadinessReport = serde_json::from_slice(&bytes).unwrap();
        assert!(anchor_report.g5_expansion_allowed);
        assert_eq!(anchor_report.net_seasonal_margin_paise, 1_274_000);
        assert_eq!(anchor_report.village_count, 6);

        // 4. ID-02 delegation guardrail: FPO coordinator can view own cluster dashboard,
        //    is DENIED cross-cluster dashboard, and is FORBIDDEN from farmer PII export.
        let anchor_zone = repo.get_zone(anchor_id).unwrap();
        let coord_id = anchor_zone.roster.lead_coordinator_id;

        let ok_dash = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!(
                        "/api/v1/ops/fpo/clusters/{anchor_id}/dashboard?season_code=RABI-2026"
                    ))
                    .header("x-actor-role", "FPO_COORDINATOR")
                    .header("x-actor-id", coord_id.to_string())
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ok_dash.status(), StatusCode::OK);

        let cross_cluster_dash = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!(
                        "/api/v1/ops/fpo/clusters/{baseline_id}/dashboard?season_code=RABI-2026"
                    ))
                    .header("x-actor-role", "FPO_COORDINATOR")
                    .header("x-actor-id", coord_id.to_string())
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(cross_cluster_dash.status(), StatusCode::FORBIDDEN);

        let pii_export = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!(
                        "/api/v1/ops/fpo/clusters/{anchor_id}/farmers/export"
                    ))
                    .header("x-actor-role", "FPO_COORDINATOR")
                    .header("x-actor-id", coord_id.to_string())
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(pii_export.status(), StatusCode::FORBIDDEN);

        // 5. Pilot-to-paid FPO subscription lifecycle via HTTP API:
        //    Unsigned pilot does NOT count toward G5 break-even; signing written contract activates it.
        let pilot_body = serde_json::json!({
            "zone_id": baseline_id,
            "fpo_org_id": Uuid::new_v4(),
            "fpo_name": "Khed South FPO",
            "season_code": "RABI-2026",
            "plan_tier": "ANCHOR_CLUSTER_OPS",
            "proposed_seasonal_fee_paise": 1_200_000
        })
        .to_string();
        let create_sub_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/ops/fpo/subscriptions")
                    .header("content-type", "application/json")
                    .body(Body::from(pilot_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(create_sub_resp.status(), StatusCode::CREATED);
        let sub_bytes = axum::body::to_bytes(create_sub_resp.into_body(), usize::MAX)
            .await
            .unwrap();
        let pilot_sub: FpoSubscription = serde_json::from_slice(&sub_bytes).unwrap();
        assert!(!pilot_sub.written_contract_signed);

        // Unsigned pilot must be in unsigned_fpo_pipeline_paise, NOT signed_fpo_subscription_revenue_paise
        let g5_before_sign = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!(
                        "/api/v1/gates/g5/{baseline_id}?season_code=RABI-2026"
                    ))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let g5_bytes = axum::body::to_bytes(g5_before_sign.into_body(), usize::MAX)
            .await
            .unwrap();
        let report_before_sign: G5GateReadinessReport = serde_json::from_slice(&g5_bytes).unwrap();
        assert_eq!(report_before_sign.signed_fpo_subscription_revenue_paise, 0);
        assert_eq!(report_before_sign.unsigned_fpo_pipeline_paise, 1_200_000);

        // Sign written contract -> now counted in signed_fpo_subscription_revenue_paise
        let sign_body = serde_json::json!({
            "signed_contract_ref": "FPO-SOUTH-2026-SIGNED",
            "billing_status": "PAID"
        })
        .to_string();
        let sign_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!(
                        "/api/v1/ops/fpo/subscriptions/{}/sign",
                        pilot_sub.subscription_id
                    ))
                    .header("content-type", "application/json")
                    .body(Body::from(sign_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sign_resp.status(), StatusCode::OK);

        let g5_after_sign = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!(
                        "/api/v1/gates/g5/{baseline_id}?season_code=RABI-2026"
                    ))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let g5_bytes = axum::body::to_bytes(g5_after_sign.into_body(), usize::MAX)
            .await
            .unwrap();
        let report_after_sign: G5GateReadinessReport = serde_json::from_slice(&g5_bytes).unwrap();
        assert_eq!(
            report_after_sign.signed_fpo_subscription_revenue_paise,
            1_200_000
        );
        assert_eq!(report_after_sign.unsigned_fpo_pipeline_paise, 0);

        // 6. Guardrail: hidden provider fee in worker wages rejected with 422
        let hidden_fee_event = serde_json::to_string(&UnitEconomicsEvent {
            event_id: Uuid::new_v4(),
            zone_id: anchor_id,
            season_code: "RABI-2026".into(),
            service_category: ServiceCategory::Labour,
            request_id: Uuid::new_v4(),
            outcome_kind: EconomicsOutcomeKind::CompletedOrder,
            ineligible_or_excluded_reason: None,
            completed_gmv_paise: 200_000,
            disbursed_lender_credit_paise: 0,
            provider_fee_revenue_paise: 8_000,
            fee_transparency: OrderFeeTransparency {
                provider_contract_ref: Some("PROV-01".into()),
                farmer_payable_paise: 200_000,
                worker_wage_paise: 192_000,
                provider_fee_paise: 8_000,
                fee_hidden_in_wages: true,
                fee_hidden_in_farmer_price: false,
            },
            ai_spend_paise: 0,
            stt_spend_paise: 0,
            tts_spend_paise: 0,
            ocr_spend_paise: 0,
            messaging_spend_paise: 0,
            support_minutes: 0,
            support_cost_paise: 0,
            psp_fee_paise: 0,
            loss_reserve_paise: 0,
            failed_request_direct_cost_paise: 0,
            occurred_at: now,
        })
        .unwrap();
        let hidden_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/telemetry/events")
                    .header("content-type", "application/json")
                    .body(Body::from(hidden_fee_event))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(hidden_resp.status(), StatusCode::UNPROCESSABLE_ENTITY);

        // 7. Guardrail: provider exclusivity lock-in rejected with 422
        let excl_supply = serde_json::to_string(&ProviderSupplyWindow {
            supply_window_id: Uuid::new_v4(),
            provider_id: Uuid::new_v4(),
            zone_id: anchor_id,
            service_category: ServiceCategory::Machinery,
            available_start: now + Duration::hours(1),
            available_end: now + Duration::hours(5),
            verified: true,
            verification_expires_at: now + Duration::days(30),
            exclusivity_lock_in: true,
            active: true,
        })
        .unwrap();
        let excl_resp = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/supply-windows")
                    .header("content-type", "application/json")
                    .body(Body::from(excl_supply))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(excl_resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    }
}
