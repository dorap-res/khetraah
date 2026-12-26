pub mod routes;
pub mod state;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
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
    compliance::ComplianceRegistry, error::DomainError, finance, CompliancePlatform,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::{Arc, RwLock};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub platform: Arc<RwLock<CompliancePlatform>>,
}

impl AppState {
    pub fn new_pilot_staged() -> Self {
        Self {
            platform: Arc::new(RwLock::new(
                CompliancePlatform::new_pilot_staged(Utc::now()),
            )),
        }
    }

    pub fn new_empty_fail_closed() -> Self {
        Self {
            platform: Arc::new(RwLock::new(CompliancePlatform::new_empty_fail_closed(
                Utc::now(),
            ))),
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
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/health/live", get(health_live))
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
    Json(json!({ "status": "ok" }))
}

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
mod integration_tests {
    use crate::routes::build_router;
    use crate::state::AppState;
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use serde_json::{json, Value};
    use tower::ServiceExt;

    async fn post_json(app: &axum::Router, uri: &str, payload: Value) -> (StatusCode, Value) {
        let req = Request::builder()
            .method("POST")
            .uri(uri)
            .header("content-type", "application/json")
            .body(Body::from(payload.to_string()))
            .unwrap();
        let resp = app.clone().oneshot(req).await.unwrap();
        let status = resp.status();
        let bytes = axum::body::to_bytes(resp.into_body(), 1024 * 1024)
            .await
            .unwrap();
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        (status, body)
    }

    async fn get_json(app: &axum::Router, uri: &str) -> (StatusCode, Value) {
        let req = Request::builder()
            .method("GET")
            .uri(uri)
            .body(Body::empty())
            .unwrap();
        let resp = app.clone().oneshot(req).await.unwrap();
        let status = resp.status();
        let bytes = axum::body::to_bytes(resp.into_body(), 1024 * 1024)
            .await
            .unwrap();
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        (status, body)
    }

    #[tokio::test]
    async fn farmer_completes_all_five_verticals_on_pwa_and_telegram_with_zero_unapproved_calls() {
        let state = AppState::new("khed-pune-mh", None, "tg-staging-secret");
        let app = build_router(state.clone(), None);

        // 1. Yantra (Machinery) on PWA
        let (st, mach) = post_json(
            &app,
            "/api/v1/workflows/machinery",
            json!({
                "cluster_id": "khed-pune-mh",
                "farmer_id": "farmer_a",
                "channel": "pwa",
                "operation": "ROTAVATOR",
                "plot_area_literal": "2 acre",
                "desired_window": "Friday 09:00-11:00 IST",
                "local_contracted_provider": "Khed CHC Provider A"
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(mach["provenance"]["mode"], "MANUAL_FALLBACK");
        assert_eq!(mach["provenance"]["verified_badge"], false);
        assert!(mach["provenance"]["ticket_id"].as_str().is_some());

        // 2. Mazdoor (Labour) on PWA
        let (st, lab) = post_json(
            &app,
            "/api/v1/workflows/labour",
            json!({
                "cluster_id": "khed-pune-mh",
                "farmer_id": "farmer_a",
                "channel": "pwa",
                "task": "MANUAL_CLEANUP",
                "worker_count": 4,
                "shift_window": "Saturday 08:00-16:00 IST",
                "daily_wage_paise": 50000
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(lab["estimated_wage_total_paise"], 200000);
        assert_eq!(lab["partner_confirmation_required"], true);

        // 3. Mitti (Soil review) on PWA
        let (st, soil) = post_json(
            &app,
            "/api/v1/workflows/soil",
            json!({
                "cluster_id": "khed-pune-mh",
                "farmer_id": "farmer_a",
                "channel": "pwa",
                "plot_label": "East field",
                "crop_declared": "WHEAT",
                "phosphorus_literal": "18",
                "phosphorus_unit": null,
                "nitrogen_label": "LOW_ON_LABEL"
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(soil["review_state"], "NEEDS_CORRECTION");
        assert_eq!(soil["dosage_prescribed"], false);

        // 4. Beej (Seed trace fallback) on PWA with untrusted QR link
        let (st, seed) = post_json(
            &app,
            "/api/v1/workflows/seed",
            json!({
                "cluster_id": "khed-pune-mh",
                "farmer_id": "farmer_a",
                "channel": "pwa",
                "lot_label": "SB-4421",
                "variety_label": "Pusa Basmati 1121",
                "raw_qr_payload": "https://untrusted.example/seed?lot=SB-4421",
                "declared_germination_percent": 92
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(seed["seed_state"], "SOURCE_UNAVAILABLE");
        assert_eq!(seed["positive_verification_badge"], false);
        assert_eq!(seed["untrusted_payload_neutralized"], true);

        // 5. Bhandar (Warehouse inquiry + blocked lender referral) on PWA
        let (st, wh) = post_json(
            &app,
            "/api/v1/workflows/warehouse",
            json!({
                "cluster_id": "khed-pune-mh",
                "farmer_id": "farmer_a",
                "channel": "pwa",
                "commodity": "Wheat",
                "declared_quantity_value": 20,
                "declared_quantity_unit": "quintal",
                "storage_duration_days": 90,
                "request_finance_referral": true
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(wh["intake_state"], "INQUIRY_ONLY");
        assert_eq!(wh["normalized_kg"], 2000);
        assert_eq!(wh["receipt_issued"], false);
        assert_eq!(wh["finance_referral_status"], "NO_OUTBOUND_REFERRAL");

        // 6. Telegram channel intake for seed trace
        let tg_req = Request::builder()
            .method("POST")
            .uri("/api/v1/channels/telegram/webhook")
            .header("content-type", "application/json")
            .header("x-telegram-bot-api-secret-token", "tg-staging-secret")
            .body(Body::from(
                json!({
                    "update_id": 1001,
                    "message": { "from": { "id": 55001 }, "text": "check seed SB-4421" }
                })
                .to_string(),
            ))
            .unwrap();
        let tg_resp = app.clone().oneshot(tg_req).await.unwrap();
        assert_eq!(tg_resp.status(), StatusCode::OK);
        let tg_body: Value = serde_json::from_slice(
            &axum::body::to_bytes(tg_resp.into_body(), 1024 * 1024)
                .await
                .unwrap(),
        )
        .unwrap();
        assert_eq!(tg_body["provenance"]["source_status"], "SOURCE_UNAVAILABLE");
        assert_eq!(tg_body["provenance"]["verified_badge"], false);

        // 7. WhatsApp outbound notification blocked -> routed to PWA with 0 WhatsApp outbound calls
        let (st, wa_notify) = post_json(
            &app,
            "/api/v1/channels/notify",
            json!({
                "cluster_id": "khed-pune-mh",
                "channel": "whatsapp",
                "account_id": "farmer_a",
                "text": "Storage inquiry queued",
                "case_id": "KR-1045"
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(wa_notify["outcome"]["fell_back_to_pwa"], true);
        assert_eq!(wa_notify["outcome"]["delivered_channel"], "pwa");

        // 8. FPO Operations Desk: list, assign, and resolve a fallback ticket with full audit trail
        let (st, tickets_resp) = get_json(&app, "/api/v1/fpo/tickets").await;
        assert_eq!(st, StatusCode::OK);
        let tickets = tickets_resp["tickets"].as_array().unwrap();
        assert_eq!(tickets.len(), 6); // 5 PWA verticals + 1 Telegram intake
        let ticket_id = tickets[0]["id"].as_str().unwrap();

        let (st, assigned) = post_json(
            &app,
            &format!("/api/v1/fpo/tickets/{ticket_id}/assign"),
            json!({ "coordinator_id": "fpo_coord_asha", "actor_id": "fpo_lead" }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(assigned["ticket"]["status"], "ASSIGNED");

        let (st, resolved) = post_json(
            &app,
            &format!("/api/v1/fpo/tickets/{ticket_id}/resolve"),
            json!({
                "actor_id": "fpo_coord_asha",
                "resolution_note": "Verified manually with partner and informed farmer on PWA.",
                "outcome_label": "Resolved · FPO manual verification completed"
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(resolved["ticket"]["status"], "RESOLVED");
        assert_eq!(
            resolved["ticket"]["audit_trail"].as_array().unwrap().len(),
            3
        );

        // 9. Verify zero unauthorized external calls across all 8 connectors + WA + Arattai
        let (st, health) = get_json(&app, "/api/v1/health").await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(health["external_outbound_calls_total"], 0);
        assert_eq!(health["whatsapp_outbound_calls"], 0);
        assert_eq!(health["arattai_outbound_calls"], 0);
    }

    #[tokio::test]
    async fn api_rejects_unapproved_production_promotion_and_accepts_dual_signoff() {
        let state = AppState::new("khed-pune-mh", None, "tg-staging-secret");
        let app = build_router(state, None);

        // Fail closed without approval reference
        let (st, body) = post_json(
            &app,
            "/api/v1/capabilities/promote",
            json!({
                "cluster_id": "khed-pune-mh",
                "target": { "kind": "connector", "connector": "sathi_seed" },
                "target_mode": "PRODUCTION",
                "approval": null,
                "reason": "Attempt unapproved flip"
            }),
        )
        .await;
        assert_eq!(st, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["fail_closed"], true);

        // Succeed with distinct dual sign-off + approval reference + passing contract tests
        let (st, body) = post_json(
            &app,
            "/api/v1/capabilities/promote",
            json!({
                "cluster_id": "khed-pune-mh",
                "target": { "kind": "connector", "connector": "sathi_seed" },
                "target_mode": "PRODUCTION",
                "approval": {
                    "approval_reference": "SATHI-SIGNED-2026-09",
                    "compliance_signoff": {
                        "approver_id": "compliance.lead",
                        "signed_at": "2026-12-26T00:00:00Z",
                        "reason": "Written SATHI API permission verified"
                    },
                    "engineering_signoff": {
                        "approver_id": "eng.lead",
                        "signed_at": "2026-12-26T00:00:00Z",
                        "reason": "SATHI contract suite passed"
                    },
                    "contract_tests_passed": true,
                    "contract_test_run_id": "sathi-ct-009"
                },
                "reason": "Enable SATHI live API for Khed pilot"
            }),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["ok"], true);
        assert_eq!(
            body["cluster"]["connectors"]["sathi_seed"]["mode"],
            "PRODUCTION"
        );
    }
}
