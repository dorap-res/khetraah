use std::sync::{Arc, RwLock};

use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use chrono::Utc;
use khetraah_contracts::{
    AiActionCheckRequest, Channel, CreateLegalHoldRequest, DataDeletionRequest, DataExportRequest,
    DispatchCrewRequest, FinanceConsentRequest, FinanceGateContext, FinanceOfferQuery,
    GrantConsentRequest, HypotheticalEstimateRequest, LiveReferralRequest, ManualHandoffRequest,
    OnboardCrewRequest, OnboardPilotFarmerRequest, RecordApprovalRequest, ReferralHandoffRequest,
    ReferralWithdrawRequest, ReleaseLegalHoldRequest, RevokePartnerRequest, SubmitGrievanceRequest,
    TenantBrandingConfig, UpdateFeatureFlagRequest, UpdateRetentionPolicyRequest,
    WithdrawConsentRequest,
};
use khetraah_domain::{
    compliance::ComplianceRegistry, error::DomainError, finance, BatchSolveRequest,
    CompliancePlatform, UnitEconomicsEvent, DEFAULT_CLUSTER_FIXED_OVERHEAD_PAISE,
};
use khetraah_storage::{FeatureFlagDecision, MemberConfirmInput, Storage};
use serde::Deserialize;
use serde_json::{json, Value};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub platform: Arc<RwLock<CompliancePlatform>>,
    pub storage: Option<Storage>,
}

impl AppState {
    pub fn new_pilot_staged() -> Self {
        Self {
            platform: Arc::new(RwLock::new(
                CompliancePlatform::new_pilot_staged(Utc::now()),
            )),
            storage: None,
        }
    }

    pub fn new_empty_fail_closed() -> Self {
        Self {
            platform: Arc::new(RwLock::new(CompliancePlatform::new_empty_fail_closed(
                Utc::now(),
            ))),
            storage: None,
        }
    }

    pub fn with_storage(mut self, storage: Storage) -> Self {
        self.storage = Some(storage);
        self
    }

    fn require_storage(&self) -> Result<&Storage, ApiError> {
        self.storage.as_ref().ok_or_else(|| {
            ApiError(DomainError::Storage(
                "route batch storage is not configured".to_string(),
            ))
        })
    }
}

pub struct ApiError(pub DomainError);

impl From<DomainError> for ApiError {
    fn from(value: DomainError) -> Self {
        Self(value)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let problem = self.0.to_problem_details();
        let status =
            StatusCode::from_u16(problem.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        (status, Json(problem)).into_response()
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

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/health/live", get(health_live))
        // MAC-08 Shared Route Batching & Yantra Wedge endpoints
        .route("/api/v1/batches", post(create_batch))
        .route("/api/v1/batches/{id}", get(get_batch))
        .route(
            "/api/v1/batches/{id}/members/{task}/propose",
            post(propose_batch_member),
        )
        .route(
            "/api/v1/batches/{id}/members/{task}/confirm",
            post(confirm_batch_member),
        )
        .route(
            "/api/v1/batches/{id}/members/{task}/accept",
            post(accept_batch_member),
        )
        .route(
            "/api/v1/batches/{id}/members/{task}/withdraw",
            post(withdraw_batch_member),
        )
        .route(
            "/api/v1/ops/feature-flags/{cluster_id}",
            get(get_cluster_feature_flags),
        )
        .route(
            "/api/v1/ops/feature-flags/decide",
            post(decide_cluster_feature_flags),
        )
        .route("/api/v1/ops/telemetry/events", post(record_telemetry))
        .route(
            "/api/v1/ops/telemetry/unit-economics/{cluster_id}",
            get(get_unit_economics),
        )
        .route(
            "/api/v1/ops/audit/{aggregate_id}",
            get(list_batch_audit_events),
        )
        // Tenant branding & pilot onboarding
        .route(
            "/api/v1/config/tenant",
            get(get_tenant_config).put(update_tenant_config),
        )
        .route("/api/v1/pilot/farmers/onboard", post(onboard_pilot_farmer))
        // Finance endpoints (FIN-01 through FIN-07 + truthful fallback)
        .route(
            "/api/v1/finance/consents",
            post(fin01_create_lender_consent),
        )
        .route("/api/v1/finance/checklist", get(fin02_get_checklist))
        .route(
            "/api/v1/finance/hypothetical-estimate",
            post(fin02_hypothetical_estimate),
        )
        .route("/api/v1/finance/manual-handoff", post(fin02_manual_handoff))
        .route("/api/v1/finance/offers", get(fin03_get_live_offers))
        .route(
            "/api/v1/finance/referrals",
            post(fin04_create_live_referral),
        )
        .route(
            "/api/v1/finance/referrals/{id}/handoff",
            post(fin05_partner_handoff),
        )
        .route(
            "/api/v1/finance/referrals/{id}/withdraw",
            post(fin06_withdraw_referral),
        )
        .route(
            "/api/v1/finance/reconciliation",
            get(fin07_get_reconciliation),
        )
        .route(
            "/api/v1/finance/reconciliation/sync",
            post(fin07_sync_reconciliation),
        )
        // Privacy, consent, data export, deletion propagation, legal holds (ID-03, OPS-06, OPS-10)
        .route("/api/v1/consents", get(list_consents).post(grant_consent))
        .route("/api/v1/consents/{id}/withdraw", post(withdraw_consent))
        .route("/api/v1/privacy/export", post(export_data))
        .route("/api/v1/privacy/deletions", post(request_deletion))
        // Labour (Mazdoor) onboarding, dispatch, and non-retaliatory grievances (LAB-01, LAB-06)
        .route("/api/v1/labour/crews", get(list_crews).post(onboard_crew))
        .route("/api/v1/labour/dispatch", post(dispatch_crew))
        .route(
            "/api/v1/labour/grievances",
            get(list_grievances).post(submit_grievance),
        )
        // AI Policy Guard
        .route("/api/v1/policy/ai-action/check", post(check_ai_action))
        // Ops Compliance Control Plane (runtime updates without code redeployment)
        .route("/api/v1/ops/compliance", get(get_compliance_snapshot))
        .route("/api/v1/ops/feature-flags", put(update_feature_flag))
        .route("/api/v1/ops/retention-policy", put(update_retention_policy))
        .route("/api/v1/ops/approvals", post(record_approval))
        .route("/api/v1/ops/partners/{id}/revoke", post(revoke_partner))
        .route("/api/v1/ops/sources/{id}/revoke", post(revoke_partner))
        .route("/api/v1/ops/legal-holds", post(create_legal_hold))
        .route(
            "/api/v1/ops/legal-holds/{id}/release",
            post(release_legal_hold),
        )
        .route("/api/v1/ops/audit", get(list_audit_events))
        .layer(cors)
        .with_state(state)
}

async fn health_live() -> impl IntoResponse {
    (StatusCode::OK, Json(json!({ "status": "ok" })))
}

// --- MAC-08 Shared Route Batching & Cluster Rollout endpoints ---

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
    let storage = state.require_storage()?;
    let batch = storage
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
    let storage = state.require_storage()?;
    let batch = storage.get_route_batch(id).await?;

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
    let storage = state.require_storage()?;
    let member = storage
        .propose_member_quote(id, &task, &actor.id, Utc::now())
        .await?;
    let batch = storage.get_route_batch(id).await?;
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
    let storage = state.require_storage()?;
    let _member = storage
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
    let batch = storage.get_route_batch(id).await?;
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
    let storage = state.require_storage()?;
    let (member, claim) = storage
        .accept_member_order(id, &task, &actor.id, Utc::now())
        .await?;
    Ok((
        StatusCode::OK,
        Json(json!({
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
    let storage = state.require_storage()?;
    let batch = storage.get_route_batch(id).await?;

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

    let (_updated, outcome) = storage
        .withdraw_member(id, &task, &actor.role, &actor.id, Utc::now())
        .await?;
    Ok((StatusCode::OK, Json(outcome)))
}

async fn get_cluster_feature_flags(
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
    let storage = state.require_storage()?;
    let flags = storage.get_cluster_flags(&cluster_id, Utc::now()).await?;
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

async fn decide_cluster_feature_flags(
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
    let storage = state.require_storage()?;
    let flags = storage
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
    let storage = state.require_storage()?;
    storage.record_telemetry_event(&event).await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "event_id": event.event_id })),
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
    let storage = state.require_storage()?;
    let fixed = q
        .fixed_overhead_paise
        .unwrap_or(DEFAULT_CLUSTER_FIXED_OVERHEAD_PAISE);
    let summary = storage
        .get_unit_economics_summary(&cluster_id, fixed)
        .await?;
    Ok((StatusCode::OK, Json(summary)))
}

async fn list_batch_audit_events(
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
    let storage = state.require_storage()?;
    let events = storage.list_audit_events(&aggregate_id).await?;
    Ok((StatusCode::OK, Json(events)))
}

// --- Tenant branding & pilot onboarding endpoints ---

async fn get_tenant_config(State(state): State<AppState>) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    Json(guard.registry.tenant.clone())
}

async fn update_tenant_config(
    State(state): State<AppState>,
    Json(req): Json<TenantBrandingConfig>,
) -> Result<Json<TenantBrandingConfig>, ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let updated = guard.registry.update_tenant_branding(req, now)?;
    guard.record_audit(
        now,
        "ops_admin",
        "tenant.branding_updated",
        "TENANT",
        &updated.tenant_brand_name,
        "ALLOWED",
        "Tenant branding updated within trademark compliance policy",
        json!({ "invite_only": updated.invite_only, "public_store_listing_enabled": updated.public_store_listing_enabled }),
    );
    Ok(Json(updated))
}

async fn onboard_pilot_farmer(
    State(state): State<AppState>,
    Json(req): Json<OnboardPilotFarmerRequest>,
) -> Result<
    (
        StatusCode,
        Json<khetraah_contracts::OnboardPilotFarmerResponse>,
    ),
    ApiError,
> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let res = guard.onboard_pilot_farmer(&req, now)?;
    Ok((StatusCode::CREATED, Json(res)))
}

// --- Finance endpoints (FIN-01..FIN-07) ---

async fn fin01_create_lender_consent(
    State(state): State<AppState>,
    Json(req): Json<FinanceConsentRequest>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    if let Err(err) =
        finance::enforce_live_finance_gate(&guard.registry, &req.context, "FIN-01", now)
    {
        guard.record_audit(
            now,
            &req.subject_id,
            "finance.fin01_consent_blocked",
            "FINANCE",
            &req.receipt_id,
            "BLOCKED_NO_OUTBOUND_REFERRAL",
            err.to_string(),
            json!({ "region": req.context.region, "channel": req.context.channel }),
        );
        return Err(ApiError(err));
    }
    Ok((
        StatusCode::CREATED,
        Json(json!({ "status": "FINANCE_CONSENT_RECORDED", "receipt_id": req.receipt_id })),
    ))
}

#[derive(Debug, Deserialize)]
struct ChecklistQuery {
    #[serde(default = "default_region")]
    region: String,
    #[serde(default = "default_channel")]
    channel: Channel,
}

fn default_region() -> String {
    khetraah_domain::compliance::DEFAULT_PILOT_REGION.to_string()
}

fn default_channel() -> Channel {
    Channel::Pwa
}

async fn fin02_get_checklist(
    State(state): State<AppState>,
    Query(q): Query<ChecklistQuery>,
) -> impl IntoResponse {
    let now = Utc::now();
    let guard = state.platform.read().unwrap();
    let res = finance::build_educational_checklist(&guard.registry, &q.region, q.channel, now);
    Json(res)
}

async fn fin02_hypothetical_estimate(
    Json(req): Json<HypotheticalEstimateRequest>,
) -> Result<Json<khetraah_contracts::HypotheticalEstimateResponse>, ApiError> {
    let res = finance::calculate_hypothetical_estimate(&req)?;
    Ok(Json(res))
}

async fn fin02_manual_handoff(
    State(state): State<AppState>,
    Json(req): Json<ManualHandoffRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::ManualHandoffReceipt>), ApiError> {
    let now = Utc::now();
    let receipt = finance::create_manual_handoff_receipt(&req, now)?;
    let mut guard = state.platform.write().unwrap();
    guard.record_audit(
        now,
        &req.subject_id,
        "finance.manual_handoff_generated",
        "FINANCE_FALLBACK",
        receipt.handoff_id.to_string(),
        "NOT_SUBMITTED",
        "Manual handoff receipt generated with zero outbound lender transmission",
        json!({ "commodity": receipt.commodity, "outbound_referral_sent": false }),
    );
    Ok((StatusCode::CREATED, Json(receipt)))
}

async fn fin03_get_live_offers(
    State(state): State<AppState>,
    Query(q): Query<FinanceOfferQuery>,
) -> Result<Json<Value>, ApiError> {
    let now = Utc::now();
    let ctx = FinanceGateContext {
        region: q.region,
        channel: q.channel,
        partner_id: q.partner_id,
    };
    let mut guard = state.platform.write().unwrap();
    if let Err(err) = finance::enforce_live_finance_gate(&guard.registry, &ctx, "FIN-03", now) {
        guard.record_audit(
            now,
            "system",
            "finance.fin03_offers_blocked",
            "FINANCE",
            &q.receipt_id,
            "BLOCKED_NO_OUTBOUND_REFERRAL",
            err.to_string(),
            json!({ "region": ctx.region, "channel": ctx.channel }),
        );
        return Err(ApiError(err));
    }
    Ok(Json(json!({ "receipt_id": q.receipt_id, "offers": [] })))
}

async fn fin04_create_live_referral(
    State(state): State<AppState>,
    Json(req): Json<LiveReferralRequest>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let now = Utc::now();
    finance::reject_financial_credentials(&req.extra_fields)?;
    let mut guard = state.platform.write().unwrap();
    if let Err(err) =
        finance::enforce_live_finance_gate(&guard.registry, &req.context, "FIN-04", now)
    {
        guard.record_audit(
            now,
            &req.subject_id,
            "finance.fin04_referral_blocked",
            "FINANCE",
            &req.receipt_id,
            "BLOCKED_NO_OUTBOUND_REFERRAL",
            err.to_string(),
            json!({ "partner_id": req.context.partner_id, "outbound_referrals": 0 }),
        );
        return Err(ApiError(err));
    }
    Ok((
        StatusCode::ACCEPTED,
        Json(json!({
            "referral_id": Uuid::new_v4(),
            "status": "SUBMISSION_PENDING",
            "partner_confirmed": false,
            "funds_handled_by_platform": false
        })),
    ))
}

async fn fin05_partner_handoff(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<ReferralHandoffRequest>,
) -> Result<Json<Value>, ApiError> {
    let now = Utc::now();
    finance::reject_financial_credentials(&req.payload)?;
    let mut guard = state.platform.write().unwrap();
    if let Err(err) =
        finance::enforce_live_finance_gate(&guard.registry, &req.context, "FIN-05", now)
    {
        guard.record_audit(
            now,
            &req.subject_id,
            "finance.fin05_handoff_blocked",
            "FINANCE",
            &id,
            "BLOCKED_NO_OUTBOUND_REFERRAL",
            err.to_string(),
            json!({ "partner_id": req.context.partner_id }),
        );
        return Err(ApiError(err));
    }
    Ok(Json(
        json!({ "referral_id": id, "status": "PARTNER_HANDOFF_READY" }),
    ))
}

async fn fin06_withdraw_referral(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<ReferralWithdrawRequest>,
) -> Result<Json<Value>, ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    if let Err(err) =
        finance::enforce_live_finance_gate(&guard.registry, &req.context, "FIN-06", now)
    {
        guard.record_audit(
            now,
            &req.actor_id,
            "finance.fin06_withdraw_blocked",
            "FINANCE",
            &id,
            "BLOCKED_NO_OUTBOUND_REFERRAL",
            err.to_string(),
            json!({ "reason": req.reason }),
        );
        return Err(ApiError(err));
    }
    Ok(Json(
        json!({ "referral_id": id, "status": "WITHDRAWAL_REQUESTED" }),
    ))
}

async fn fin07_get_reconciliation(
    State(state): State<AppState>,
    Query(q): Query<FinanceOfferQuery>,
) -> Result<Json<Value>, ApiError> {
    let now = Utc::now();
    let ctx = FinanceGateContext {
        region: q.region,
        channel: q.channel,
        partner_id: q.partner_id,
    };
    let mut guard = state.platform.write().unwrap();
    if let Err(err) = finance::enforce_live_finance_gate(&guard.registry, &ctx, "FIN-07", now) {
        guard.record_audit(
            now,
            "ops_finance",
            "finance.fin07_reconciliation_blocked",
            "FINANCE",
            &ctx.partner_id,
            "BLOCKED_NO_OUTBOUND_REFERRAL",
            err.to_string(),
            json!({}),
        );
        return Err(ApiError(err));
    }
    Ok(Json(json!({ "partner_id": ctx.partner_id, "records": [] })))
}

async fn fin07_sync_reconciliation(
    State(state): State<AppState>,
    Json(ctx): Json<FinanceGateContext>,
) -> Result<Json<Value>, ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    if let Err(err) = finance::enforce_live_finance_gate(&guard.registry, &ctx, "FIN-07", now) {
        guard.record_audit(
            now,
            "ops_finance",
            "finance.fin07_sync_blocked",
            "FINANCE",
            &ctx.partner_id,
            "BLOCKED_NO_OUTBOUND_REFERRAL",
            err.to_string(),
            json!({}),
        );
        return Err(ApiError(err));
    }
    Ok(Json(
        json!({ "partner_id": ctx.partner_id, "synced": true }),
    ))
}

// --- Privacy & Data Rights endpoints ---

#[derive(Debug, Deserialize)]
struct SubjectFilter {
    subject_id: Option<String>,
}

async fn list_consents(
    State(state): State<AppState>,
    Query(filter): Query<SubjectFilter>,
) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    let list: Vec<_> = guard
        .privacy
        .consents
        .values()
        .filter(|c| {
            filter
                .subject_id
                .as_ref()
                .map(|s| &c.subject_id == s)
                .unwrap_or(true)
        })
        .cloned()
        .collect();
    Json(list)
}

async fn grant_consent(
    State(state): State<AppState>,
    Json(req): Json<GrantConsentRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::ConsentRecord>), ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let consent = guard.privacy.grant_consent(req, now)?;
    guard.record_audit(
        now,
        &consent.actor_id,
        "consent.granted",
        "CONSENT",
        consent.consent_id.to_string(),
        "ALLOWED",
        format!(
            "Consent granted for purpose '{}' to '{}'",
            consent.purpose, consent.recipient
        ),
        json!({ "subject_id": consent.subject_id, "policy_version": consent.policy_version }),
    );
    Ok((StatusCode::CREATED, Json(consent)))
}

async fn withdraw_consent(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(req): Json<WithdrawConsentRequest>,
) -> Result<Json<khetraah_contracts::WithdrawConsentResponse>, ApiError> {
    let now = Utc::now();
    let actor = req.actor_id.clone();
    let reason = req.reason.clone();
    let mut guard = state.platform.write().unwrap();
    let resp = guard.privacy.withdraw_consent(id, req, now)?;
    guard.record_audit(
        now,
        actor,
        "consent.withdrawn",
        "CONSENT",
        id.to_string(),
        "SHARING_BLOCKED",
        reason,
        json!({
            "rights_event_id": resp.rights_event_id,
            "future_sharing_blocked": resp.future_sharing_blocked,
            "external_erasure_promised": resp.external_erasure_promised,
            "active_legal_holds_count": resp.active_legal_holds.len()
        }),
    );
    Ok(Json(resp))
}

async fn export_data(
    State(state): State<AppState>,
    Json(req): Json<DataExportRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let bundle = guard.privacy.export_subject_data(&req, now);
    guard.record_audit(
        now,
        &req.actor_id,
        "data_rights.export_generated",
        "SUBJECT",
        &req.subject_id,
        "ALLOWED",
        "Scoped time-limited DPDP data export generated",
        json!({ "export_id": bundle.export_id, "expires_at": bundle.expires_at }),
    );
    Json(bundle)
}

async fn request_deletion(
    State(state): State<AppState>,
    Json(req): Json<DataDeletionRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let report = guard.privacy.execute_deletion(&req);
    guard.record_audit(
        now,
        &req.actor_id,
        "data_rights.deletion_processed",
        "SUBJECT",
        &req.subject_id,
        "PROCESSED",
        &req.reason,
        json!({
            "rights_case_id": report.rights_case_id,
            "purged_object_storage": report.purged_object_storage_ids.len(),
            "purged_search_index": report.purged_search_index_ids.len(),
            "purged_cache": report.purged_cache_ids.len(),
            "preserved_under_legal_hold": report.preserved_under_legal_hold_ids.len()
        }),
    );
    Json(report)
}

// --- Labour (Mazdoor) endpoints ---

async fn list_crews(State(state): State<AppState>) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    let crews: Vec<_> = guard.labour.crews.values().cloned().collect();
    Json(crews)
}

async fn onboard_crew(
    State(state): State<AppState>,
    Json(req): Json<OnboardCrewRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::CrewProfile>), ApiError> {
    let now = Utc::now();
    let actor = req.actor_id.clone();
    let mut guard = state.platform.write().unwrap();
    let registry_snapshot = guard.registry.clone();
    let profile = guard.labour.onboard_crew(&registry_snapshot, req, now)?;
    guard.record_audit(
        now,
        actor,
        "labour.crew_onboarded",
        "CREW",
        profile.crew_id.to_string(),
        "ALLOWED",
        "Crew passed counsel labour terms, adult verification, lawful wage, and no-surveillance checks",
        json!({ "wage_paise": profile.wage_paise, "region": profile.region }),
    );
    Ok((StatusCode::CREATED, Json(profile)))
}

async fn dispatch_crew(
    State(state): State<AppState>,
    Json(req): Json<DispatchCrewRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::DispatchConfirmation>), ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let confirmation = guard
        .labour
        .dispatch_crew(&guard.registry, &guard.privacy, &req, now)?;
    guard.record_audit(
        now,
        &req.farmer_id,
        "labour.crew_dispatched",
        "DISPATCH",
        confirmation.dispatch_id.to_string(),
        "ALLOWED",
        "Dispatch authorized with active DPDP consent, labour disclaimer, and zero worker surveillance",
        json!({ "crew_id": confirmation.crew_id, "total_wage_paise": confirmation.total_wage_paise }),
    );
    Ok((StatusCode::CREATED, Json(confirmation)))
}

async fn list_grievances(State(state): State<AppState>) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    Json(guard.labour.grievances.clone())
}

async fn submit_grievance(
    State(state): State<AppState>,
    Json(req): Json<SubmitGrievanceRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::GrievanceRecord>), ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let record = guard.labour.submit_grievance(req, now)?;
    guard.record_audit(
        now,
        &record.reporter_id,
        "labour.grievance_submitted",
        "GRIEVANCE",
        record.grievance_id.to_string(),
        "OPEN_ANTI_RETALIATION",
        "Non-retaliatory worker/service grievance logged",
        json!({ "reporter_role": record.reporter_role, "anti_retaliation_protected": true }),
    );
    Ok((StatusCode::CREATED, Json(record)))
}

// --- AI Policy Guard endpoint ---

async fn check_ai_action(
    Json(req): Json<AiActionCheckRequest>,
) -> Result<Json<khetraah_contracts::AiActionCheckResponse>, ApiError> {
    let res = ComplianceRegistry::evaluate_ai_action_policy(&req)?;
    Ok(Json(res))
}

// --- Ops Compliance Control Plane endpoints ---

async fn get_compliance_snapshot(State(state): State<AppState>) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    Json(guard.compliance_snapshot())
}

async fn update_feature_flag(
    State(state): State<AppState>,
    Json(req): Json<UpdateFeatureFlagRequest>,
) -> Result<Json<khetraah_contracts::FeatureFlagEntry>, ApiError> {
    let now = Utc::now();
    let actor = req.actor_id.clone();
    let reason = req.reason.clone();
    let mut guard = state.platform.write().unwrap();
    let entry = guard.registry.set_feature_flag(req, now)?;
    guard.record_audit(
        now,
        actor,
        "ops.feature_flag_updated",
        "FEATURE_FLAG",
        format!(
            "{}:{:?}:{:?}",
            entry.key.region, entry.key.category, entry.key.channel
        ),
        if entry.enabled { "ENABLED" } else { "DISABLED" },
        reason,
        json!({ "enabled": entry.enabled }),
    );
    Ok(Json(entry))
}

async fn update_retention_policy(
    State(state): State<AppState>,
    Json(req): Json<UpdateRetentionPolicyRequest>,
) -> Result<Json<khetraah_contracts::DpdpRetentionPolicy>, ApiError> {
    let now = Utc::now();
    let actor = req.actor_id.clone();
    let reason = req.reason.clone();
    let mut guard = state.platform.write().unwrap();
    let policy = guard.privacy.update_retention_policy(req, now)?;
    guard.record_audit(
        now,
        actor,
        "ops.retention_policy_updated",
        "DPDP_RETENTION",
        format!("v{}", policy.policy_version),
        "UPDATED",
        reason,
        json!({
            "raw_media_days": policy.raw_media_days,
            "unverified_drafts_days": policy.unverified_drafts_days,
            "transcripts_days": policy.transcripts_days
        }),
    );
    Ok(Json(policy))
}

async fn record_approval(
    State(state): State<AppState>,
    Json(req): Json<RecordApprovalRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let actor = req.actor_id.clone();
    let doc_ref = req.document_ref.clone();
    let mut guard = state.platform.write().unwrap();
    let rec = guard.registry.record_approval(req, now);
    guard.record_audit(
        now,
        actor,
        "ops.approval_recorded",
        "COMPLIANCE_APPROVAL",
        format!("{:?}", rec.gate_key),
        format!("{:?}", rec.status),
        format!("Recorded approval reference {}", doc_ref),
        json!({ "approver": rec.approver_name, "expires_at": rec.expires_at }),
    );
    (StatusCode::CREATED, Json(rec))
}

async fn revoke_partner(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<RevokePartnerRequest>,
) -> Result<Json<khetraah_contracts::PartnerApprovalRecord>, ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let partner = guard.registry.revoke_partner(&id, req.reason.clone())?;
    guard.record_audit(
        now,
        &req.actor_id,
        "ops.partner_or_source_revoked",
        "PARTNER",
        &partner.partner_id,
        "REVOKED",
        req.reason,
        json!({ "kind": partner.kind }),
    );
    Ok(Json(partner))
}

async fn create_legal_hold(
    State(state): State<AppState>,
    Json(req): Json<CreateLegalHoldRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::LegalHoldRecord>), ApiError> {
    let now = Utc::now();
    let actor = req.actor_id.clone();
    let basis = req.legal_basis.clone();
    let mut guard = state.platform.write().unwrap();
    let hold = guard.privacy.place_legal_hold(req, now)?;
    guard.record_audit(
        now,
        actor,
        "ops.legal_hold_placed",
        "LEGAL_HOLD",
        hold.hold_id.to_string(),
        "ACTIVE",
        basis,
        json!({ "subject_id": hold.subject_id, "resource_scope": hold.resource_scope }),
    );
    Ok((StatusCode::CREATED, Json(hold)))
}

async fn release_legal_hold(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(req): Json<ReleaseLegalHoldRequest>,
) -> Result<Json<khetraah_contracts::LegalHoldRecord>, ApiError> {
    let now = Utc::now();
    let actor = req.actor_id.clone();
    let reason = req.reason.clone();
    let mut guard = state.platform.write().unwrap();
    let hold = guard.privacy.release_legal_hold(id, req, now)?;
    guard.record_audit(
        now,
        actor,
        "ops.legal_hold_released",
        "LEGAL_HOLD",
        hold.hold_id.to_string(),
        "RELEASED",
        reason,
        json!({ "subject_id": hold.subject_id }),
    );
    Ok(Json(hold))
}

async fn list_audit_events(State(state): State<AppState>) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    let mut events = guard.audit_log.clone();
    events.reverse();
    Json(events)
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
        let app = build_router(AppState::new_pilot_staged().with_storage(storage));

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

        // 2. Propose quote to t1 via POST /api/v1/batches/{id}/members/{task}/propose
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

        // 3. Farmer f1 inspects GET /api/v1/batches/{id} -> zero PII/plot leakage of f2/f3!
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
