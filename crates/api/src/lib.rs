pub mod auth;
pub mod idempotency;

use auth::{
    build_clear_session_cookie_header, build_session_cookie_header, resolve_pilot_invite_code,
    should_set_secure_cookie, sign_session_token, signing_secret, AuthRejection,
    AuthenticatedSession, OpsSession,
};
use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    middleware,
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use chrono::Utc;
use idempotency::{idempotency_middleware, IdempotencyStore};
use khetraah_contracts::{
    AiActionCheckRequest, Channel, CreateLegalHoldRequest, CreateSessionRequest,
    DataDeletionRequest, DataExportRequest, DispatchCrewRequest, FinanceConsentRequest,
    FinanceGateContext, FinanceOfferQuery, GrantConsentRequest, HypotheticalEstimateRequest,
    LiveReferralRequest, ManualHandoffRequest, OnboardCrewRequest, OnboardPilotFarmerRequest,
    RecordApprovalRequest, ReferralHandoffRequest, ReferralWithdrawRequest,
    ReleaseLegalHoldRequest, RevokePartnerRequest, SessionResponse, SessionRole,
    SubmitGrievanceRequest, TenantBrandingConfig, UpdateFeatureFlagRequest,
    UpdateRetentionPolicyRequest, WithdrawConsentRequest,
};
use khetraah_domain::{
    compliance::ComplianceRegistry, error::DomainError, finance, CompliancePlatform,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::{Arc, RwLock};
use tower_http::cors::{AllowOrigin, CorsLayer};
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub platform: Arc<RwLock<CompliancePlatform>>,
    pub idempotency: IdempotencyStore,
}

impl AppState {
    pub fn new_pilot_staged() -> Self {
        Self {
            platform: Arc::new(RwLock::new(
                CompliancePlatform::new_pilot_staged(Utc::now()),
            )),
            idempotency: IdempotencyStore::default(),
        }
    }

    pub fn new_empty_fail_closed() -> Self {
        Self {
            platform: Arc::new(RwLock::new(CompliancePlatform::new_empty_fail_closed(
                Utc::now(),
            ))),
            idempotency: IdempotencyStore::default(),
        }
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

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
            let Ok(o) = origin.to_str() else {
                return false;
            };
            if o.starts_with("http://127.0.0.1:")
                || o.starts_with("http://localhost:")
                || o == "http://127.0.0.1"
                || o == "http://localhost"
            {
                return true;
            }
            if let Ok(allowed) = std::env::var("ALLOWED_ORIGINS") {
                return allowed.split(',').map(str::trim).any(|a| a == o);
            }
            false
        }))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::CONTENT_TYPE,
            header::ACCEPT,
            header::AUTHORIZATION,
            header::COOKIE,
            header::HeaderName::from_static(idempotency::IDEMPOTENCY_KEY_HEADER),
        ])
        .allow_credentials(true);

    Router::new()
        .route("/health/live", get(health_live))
        // Session authentication (signed HTTP-only cookie)
        .route(
            "/api/v1/auth/session",
            post(create_session).get(get_session).delete(delete_session),
        )
        .route("/api/v1/auth/logout", post(delete_session))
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
        .route(
            "/api/v1/privacy/retention-policy",
            get(get_public_retention_policy),
        )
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
        // Ops Compliance Control Plane (runtime updates without code redeployment; OPS-only)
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
        .layer(middleware::from_fn_with_state(
            state.clone(),
            idempotency_middleware,
        ))
        .layer(cors)
        .with_state(state)
}

async fn health_live() -> impl IntoResponse {
    Json(json!({ "status": "ok" }))
}

// --- Session authentication endpoints ---

async fn create_session(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateSessionRequest>,
) -> Result<Response, AuthRejection> {
    let now = Utc::now();
    let identity = resolve_pilot_invite_code(&req.invite_code, now).ok_or_else(|| {
        AuthRejection::unauthorized(
            "Invalid pilot invite code. Check your FPO pilot invitation and try again.",
        )
    })?;

    let token = sign_session_token(&identity, &signing_secret());
    let secure = should_set_secure_cookie(&headers);
    let cookie = build_session_cookie_header(&token, secure);

    {
        let mut guard = state.platform.write().unwrap();
        guard.record_audit(
            now,
            &identity.actor_id,
            "auth.session_created",
            "SESSION",
            &identity.actor_id,
            "ALLOWED",
            "Signed pilot session issued",
            json!({ "role": identity.role }),
        );
    }

    let body = SessionResponse {
        authenticated: true,
        session: Some(identity),
    };
    let mut resp = (StatusCode::CREATED, Json(body)).into_response();
    resp.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie).expect("valid set-cookie header"),
    );
    Ok(resp)
}

async fn get_session(AuthenticatedSession(session): AuthenticatedSession) -> impl IntoResponse {
    Json(SessionResponse {
        authenticated: true,
        session: Some(session),
    })
}

async fn delete_session(headers: HeaderMap) -> Response {
    let secure = should_set_secure_cookie(&headers);
    let cookie = build_clear_session_cookie_header(secure);
    let mut resp = (
        StatusCode::OK,
        Json(SessionResponse {
            authenticated: false,
            session: None,
        }),
    )
        .into_response();
    resp.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie).expect("valid clear-cookie header"),
    );
    resp
}

async fn get_tenant_config(State(state): State<AppState>) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    Json(guard.registry.tenant.clone())
}

async fn update_tenant_config(
    OpsSession(session): OpsSession,
    State(state): State<AppState>,
    Json(req): Json<TenantBrandingConfig>,
) -> Result<Json<TenantBrandingConfig>, ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let updated = guard.registry.update_tenant_branding(req, now)?;
    guard.record_audit(
        now,
        &session.actor_id,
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

fn finance_gate_context_from_query(q: &FinanceOfferQuery) -> FinanceGateContext {
    FinanceGateContext {
        region: q.region.clone(),
        channel: q.channel,
        partner_id: q.partner_id.clone(),
    }
}

fn enforce_live_finance_gate_with_audit(
    state: &AppState,
    ctx: &FinanceGateContext,
    requirement_id: &str,
    actor: &str,
    action: &str,
    entity_id: &str,
    metadata: Value,
) -> Result<(), ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    if let Err(err) = finance::enforce_live_finance_gate(&guard.registry, ctx, requirement_id, now)
    {
        guard.record_audit(
            now,
            actor,
            action,
            "FINANCE",
            entity_id,
            "BLOCKED_NO_OUTBOUND_REFERRAL",
            err.to_string(),
            metadata,
        );
        return Err(ApiError(err));
    }
    Ok(())
}

async fn fin01_create_lender_consent(
    State(state): State<AppState>,
    Json(req): Json<FinanceConsentRequest>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    enforce_live_finance_gate_with_audit(
        &state,
        &req.context,
        "FIN-01",
        &req.subject_id,
        "finance.fin01_consent_blocked",
        &req.receipt_id,
        json!({ "region": req.context.region, "channel": req.context.channel }),
    )?;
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
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(mut req): Json<ManualHandoffRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::ManualHandoffReceipt>), ApiError> {
    let now = Utc::now();
    if let Some(session) = auth::extract_verified_session(&headers, now) {
        if session.role == SessionRole::Farmer || req.subject_id.trim().is_empty() {
            req.subject_id = session.actor_id;
        }
    }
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
    let ctx = finance_gate_context_from_query(&q);
    enforce_live_finance_gate_with_audit(
        &state,
        &ctx,
        "FIN-03",
        "system",
        "finance.fin03_offers_blocked",
        &q.receipt_id,
        json!({ "region": ctx.region, "channel": ctx.channel }),
    )?;
    Ok(Json(json!({ "receipt_id": q.receipt_id, "offers": [] })))
}

async fn fin04_create_live_referral(
    State(state): State<AppState>,
    Json(req): Json<LiveReferralRequest>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    finance::reject_financial_credentials(&req.extra_fields)?;
    enforce_live_finance_gate_with_audit(
        &state,
        &req.context,
        "FIN-04",
        &req.subject_id,
        "finance.fin04_referral_blocked",
        &req.receipt_id,
        json!({ "partner_id": req.context.partner_id, "outbound_referrals": 0 }),
    )?;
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
    finance::reject_financial_credentials(&req.payload)?;
    enforce_live_finance_gate_with_audit(
        &state,
        &req.context,
        "FIN-05",
        &req.subject_id,
        "finance.fin05_handoff_blocked",
        &id,
        json!({ "partner_id": req.context.partner_id }),
    )?;
    Ok(Json(
        json!({ "referral_id": id, "status": "PARTNER_HANDOFF_READY" }),
    ))
}

async fn fin06_withdraw_referral(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<ReferralWithdrawRequest>,
) -> Result<Json<Value>, ApiError> {
    enforce_live_finance_gate_with_audit(
        &state,
        &req.context,
        "FIN-06",
        &req.actor_id,
        "finance.fin06_withdraw_blocked",
        &id,
        json!({ "reason": req.reason }),
    )?;
    Ok(Json(
        json!({ "referral_id": id, "status": "WITHDRAWAL_REQUESTED" }),
    ))
}

async fn fin07_get_reconciliation(
    State(state): State<AppState>,
    Query(q): Query<FinanceOfferQuery>,
) -> Result<Json<Value>, ApiError> {
    let ctx = finance_gate_context_from_query(&q);
    enforce_live_finance_gate_with_audit(
        &state,
        &ctx,
        "FIN-07",
        "ops_finance",
        "finance.fin07_reconciliation_blocked",
        &ctx.partner_id,
        json!({}),
    )?;
    Ok(Json(json!({ "partner_id": ctx.partner_id, "records": [] })))
}

async fn fin07_sync_reconciliation(
    State(state): State<AppState>,
    Json(ctx): Json<FinanceGateContext>,
) -> Result<Json<Value>, ApiError> {
    enforce_live_finance_gate_with_audit(
        &state,
        &ctx,
        "FIN-07",
        "ops_finance",
        "finance.fin07_sync_blocked",
        &ctx.partner_id,
        json!({}),
    )?;
    Ok(Json(
        json!({ "partner_id": ctx.partner_id, "synced": true }),
    ))
}

// --- Privacy & Data Rights endpoints ---

#[derive(Debug, Deserialize)]
struct SubjectFilter {
    subject_id: Option<String>,
}

async fn get_public_retention_policy(
    AuthenticatedSession(_session): AuthenticatedSession,
    State(state): State<AppState>,
) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    Json(guard.privacy.retention_policy.clone())
}

async fn list_consents(
    AuthenticatedSession(session): AuthenticatedSession,
    State(state): State<AppState>,
    Query(filter): Query<SubjectFilter>,
) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    let target_subject = match session.role {
        SessionRole::Farmer => Some(session.actor_id),
        SessionRole::Ops => filter.subject_id,
    };
    let list: Vec<_> = guard
        .privacy
        .consents
        .values()
        .filter(|c| {
            target_subject
                .as_ref()
                .map(|s| &c.subject_id == s)
                .unwrap_or(true)
        })
        .cloned()
        .collect();
    Json(list)
}

async fn grant_consent(
    AuthenticatedSession(session): AuthenticatedSession,
    State(state): State<AppState>,
    Json(mut req): Json<GrantConsentRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::ConsentRecord>), ApiError> {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    if session.role == SessionRole::Farmer || req.subject_id.trim().is_empty() {
        req.subject_id = session.actor_id;
    }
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
    AuthenticatedSession(session): AuthenticatedSession,
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(mut req): Json<WithdrawConsentRequest>,
) -> Result<Json<khetraah_contracts::WithdrawConsentResponse>, Response> {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    let actor = session.actor_id.clone();
    let reason = req.reason.clone();
    let mut guard = state.platform.write().unwrap();
    if session.role == SessionRole::Farmer {
        if let Some(existing) = guard.privacy.consents.get(&id) {
            if existing.subject_id != session.actor_id {
                return Err(AuthRejection::forbidden(
                    "Farmers may only withdraw their own consent records.",
                )
                .into_response());
            }
        }
    }
    let resp = guard
        .privacy
        .withdraw_consent(id, req, now)
        .map_err(|e| ApiError(e).into_response())?;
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
    AuthenticatedSession(session): AuthenticatedSession,
    State(state): State<AppState>,
    Json(mut req): Json<DataExportRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    if session.role == SessionRole::Farmer || req.subject_id.trim().is_empty() {
        req.subject_id = session.actor_id;
    }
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
    AuthenticatedSession(session): AuthenticatedSession,
    State(state): State<AppState>,
    Json(mut req): Json<DataDeletionRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    if session.role == SessionRole::Farmer || req.subject_id.trim().is_empty() {
        req.subject_id = session.actor_id;
    }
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

async fn list_crews(
    AuthenticatedSession(_session): AuthenticatedSession,
    State(state): State<AppState>,
) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    let crews: Vec<_> = guard.labour.crews.values().cloned().collect();
    Json(crews)
}

async fn onboard_crew(
    OpsSession(session): OpsSession,
    State(state): State<AppState>,
    Json(mut req): Json<OnboardCrewRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::CrewProfile>), ApiError> {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    let actor = session.actor_id;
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
    AuthenticatedSession(session): AuthenticatedSession,
    State(state): State<AppState>,
    Json(mut req): Json<DispatchCrewRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::DispatchConfirmation>), ApiError> {
    let now = Utc::now();
    if session.role == SessionRole::Farmer || req.farmer_id.trim().is_empty() {
        req.farmer_id = session.actor_id;
    }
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

async fn list_grievances(
    AuthenticatedSession(session): AuthenticatedSession,
    State(state): State<AppState>,
) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    let list: Vec<_> = match session.role {
        SessionRole::Ops => guard.labour.grievances.clone(),
        SessionRole::Farmer => guard
            .labour
            .grievances
            .iter()
            .filter(|g| g.reporter_id == session.actor_id)
            .cloned()
            .collect(),
    };
    Json(list)
}

async fn submit_grievance(
    AuthenticatedSession(session): AuthenticatedSession,
    State(state): State<AppState>,
    Json(mut req): Json<SubmitGrievanceRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::GrievanceRecord>), ApiError> {
    let now = Utc::now();
    req.reporter_id = session.actor_id;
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

// --- Ops Compliance Control Plane endpoints (OPS role required) ---

async fn get_compliance_snapshot(
    OpsSession(_session): OpsSession,
    State(state): State<AppState>,
) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    Json(guard.compliance_snapshot())
}

async fn update_feature_flag(
    OpsSession(session): OpsSession,
    State(state): State<AppState>,
    Json(mut req): Json<UpdateFeatureFlagRequest>,
) -> Result<Json<khetraah_contracts::FeatureFlagEntry>, ApiError> {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    let actor = session.actor_id;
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
    OpsSession(session): OpsSession,
    State(state): State<AppState>,
    Json(mut req): Json<UpdateRetentionPolicyRequest>,
) -> Result<Json<khetraah_contracts::DpdpRetentionPolicy>, ApiError> {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    let actor = session.actor_id;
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
    OpsSession(session): OpsSession,
    State(state): State<AppState>,
    Json(mut req): Json<RecordApprovalRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    let actor = session.actor_id;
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
    OpsSession(session): OpsSession,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<RevokePartnerRequest>,
) -> Result<Json<khetraah_contracts::PartnerApprovalRecord>, ApiError> {
    let now = Utc::now();
    let mut guard = state.platform.write().unwrap();
    let partner = guard.registry.revoke_partner(&id, req.reason.clone())?;
    guard.record_audit(
        now,
        &session.actor_id,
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
    OpsSession(session): OpsSession,
    State(state): State<AppState>,
    Json(mut req): Json<CreateLegalHoldRequest>,
) -> Result<(StatusCode, Json<khetraah_contracts::LegalHoldRecord>), ApiError> {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    let actor = session.actor_id;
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
    OpsSession(session): OpsSession,
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(mut req): Json<ReleaseLegalHoldRequest>,
) -> Result<Json<khetraah_contracts::LegalHoldRecord>, ApiError> {
    let now = Utc::now();
    req.actor_id = session.actor_id.clone();
    let actor = session.actor_id;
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

async fn list_audit_events(
    OpsSession(_session): OpsSession,
    State(state): State<AppState>,
) -> impl IntoResponse {
    let guard = state.platform.read().unwrap();
    let mut events = guard.audit_log.clone();
    events.reverse();
    Json(events)
}
