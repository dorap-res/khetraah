mod compliance_routes;

use std::collections::HashMap;
use std::sync::{Arc, RwLock};

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use khetraah_adapters::channel::{AdapterError, SafeResponsePayload};
use khetraah_adapters::registry::{ChannelAdapterRegistry, ChannelRuntimeConfig};
use khetraah_adapters::telegram::TelegramAdapter;
use khetraah_contracts::FinanceOfferQuery;
use khetraah_domain::flags::{Channel, GateError, SaathiDeskReferral, Vertical};
use khetraah_domain::identity::{
    FpoAssistedOnboardingRequest, FpoVerificationConfirmation, IdentityError,
};
use khetraah_domain::mazdoor::{ConfirmLabourQuoteRequest, CreateLabourQuoteRequest, MazdoorError};
use khetraah_domain::mitti::{AgronomistReviewRequest, MittiError, SubmitSoilCardRequest};
use khetraah_domain::settlement::{FpoReconcileRequest, RecordCashAckRequest, SettlementError};
use khetraah_domain::store::{PilotStore, StoreError};
use khetraah_domain::yantra::{ConfirmMachineQuoteRequest, CreateMachineQuoteRequest, YantraError};
use khetraah_domain::CompliancePlatform;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

pub struct AppState {
    pub store: PilotStore,
    pub adapters: ChannelAdapterRegistry,
    pub platform: Arc<RwLock<CompliancePlatform>>,
}

impl AppState {
    pub fn new_pilot_launch(telegram_webhook_secret: String) -> Result<Self, AdapterError> {
        let now = Utc::now();
        let store = PilotStore::new_pilot_launch(now);
        let adapters = ChannelAdapterRegistry::from_production_config(
            store.flags(),
            ChannelRuntimeConfig {
                telegram_webhook_secret,
                whatsapp_api_token: None,
                arattai_api_token: None,
            },
        )?;
        Ok(Self {
            store,
            adapters,
            platform: Arc::new(RwLock::new(CompliancePlatform::new_pilot_staged(now))),
        })
    }

    pub fn new_pilot_staged() -> Self {
        Self::new_pilot_launch("pilot-telegram-secret".to_string())
            .expect("default pilot channel adapter registry must initialize")
    }

    pub fn new_empty_fail_closed() -> Self {
        let now = Utc::now();
        let mut state = Self::new_pilot_staged();
        state.platform = Arc::new(RwLock::new(CompliancePlatform::new_empty_fail_closed(now)));
        state
    }
}

/// RFC 9457-style Problem Details error response (Buildbook Section 4).
#[derive(Debug, Serialize)]
struct ProblemDetails {
    #[serde(rename = "type")]
    problem_type: String,
    title: String,
    status: u16,
    code: String,
    detail: String,
    downstream_writes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    saathi_desk: Option<SaathiDeskReferral>,
}

struct ApiError {
    status: StatusCode,
    body: Box<ProblemDetails>,
}

impl ApiError {
    fn new(status: StatusCode, body: ProblemDetails) -> Self {
        Self {
            status,
            body: Box::new(body),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(self.body)).into_response()
    }
}

fn gate_error_response(err: GateError) -> ApiError {
    match err {
        GateError::VerticalDisabled {
            cluster_id,
            vertical,
            code,
            referral,
        } => ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            ProblemDetails {
                problem_type: "https://khetraah.invalid/problems/vertical-disabled".to_string(),
                title: format!("{} is unavailable in pilot", vertical.display_name()),
                status: StatusCode::SERVICE_UNAVAILABLE.as_u16(),
                code,
                detail: format!("{} (cluster: {})", referral.notice_en, cluster_id),
                downstream_writes: 0,
                saathi_desk: Some(*referral),
            },
        ),
        GateError::ChannelDisabled {
            cluster_id,
            channel,
            code,
            referral,
        } => ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            ProblemDetails {
                problem_type: "https://khetraah.invalid/problems/channel-disabled".to_string(),
                title: format!("{} channel is disabled in pilot", channel.code()),
                status: StatusCode::SERVICE_UNAVAILABLE.as_u16(),
                code,
                detail: format!("{} (cluster: {})", referral.notice_en, cluster_id),
                downstream_writes: 0,
                saathi_desk: Some(*referral),
            },
        ),
    }
}

fn map_store_error(err: StoreError) -> ApiError {
    match err {
        StoreError::Gate(g) => gate_error_response(g),
        StoreError::Identity(e) => {
            let (status, code) = match e {
                IdentityError::AccountNotFound(_) => (StatusCode::NOT_FOUND, "ACCOUNT_NOT_FOUND"),
                IdentityError::DuplicateChannelSubject => {
                    (StatusCode::CONFLICT, "CHANNEL_SUBJECT_ALREADY_LINKED")
                }
                IdentityError::ChannelDisabled(_) => {
                    (StatusCode::SERVICE_UNAVAILABLE, "CHANNEL_DISABLED")
                }
                _ => (
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "IDENTITY_VALIDATION_ERROR",
                ),
            };
            ApiError::new(
                status,
                ProblemDetails {
                    problem_type: "https://khetraah.invalid/problems/identity".to_string(),
                    title: "Identity error".to_string(),
                    status: status.as_u16(),
                    code: code.to_string(),
                    detail: e.to_string(),
                    downstream_writes: 0,
                    saathi_desk: None,
                },
            )
        }
        StoreError::Yantra(e) => {
            let (status, code) = match e {
                YantraError::SlotConflict => (StatusCode::CONFLICT, "SLOT_CONFLICT"),
                YantraError::IdempotencyKeyReused => {
                    (StatusCode::CONFLICT, "IDEMPOTENCY_KEY_REUSED")
                }
                YantraError::QuoteNotFound(_) | YantraError::BookingNotFound(_) => {
                    (StatusCode::NOT_FOUND, "NOT_FOUND")
                }
                _ => (StatusCode::UNPROCESSABLE_ENTITY, "YANTRA_VALIDATION_ERROR"),
            };
            ApiError::new(
                status,
                ProblemDetails {
                    problem_type: "https://khetraah.invalid/problems/yantra".to_string(),
                    title: "Machinery booking error".to_string(),
                    status: status.as_u16(),
                    code: code.to_string(),
                    detail: e.to_string(),
                    downstream_writes: 0,
                    saathi_desk: None,
                },
            )
        }
        StoreError::Mazdoor(e) => {
            let (status, code) = match e {
                MazdoorError::InsufficientCapacity { .. } => {
                    (StatusCode::CONFLICT, "INSUFFICIENT_CREW_CAPACITY")
                }
                MazdoorError::IdempotencyKeyReused => {
                    (StatusCode::CONFLICT, "IDEMPOTENCY_KEY_REUSED")
                }
                MazdoorError::QuoteNotFound(_) | MazdoorError::BookingNotFound(_) => {
                    (StatusCode::NOT_FOUND, "NOT_FOUND")
                }
                _ => (StatusCode::UNPROCESSABLE_ENTITY, "MAZDOOR_VALIDATION_ERROR"),
            };
            ApiError::new(
                status,
                ProblemDetails {
                    problem_type: "https://khetraah.invalid/problems/mazdoor".to_string(),
                    title: "Labour booking error".to_string(),
                    status: status.as_u16(),
                    code: code.to_string(),
                    detail: e.to_string(),
                    downstream_writes: 0,
                    saathi_desk: None,
                },
            )
        }
        StoreError::Mitti(e) => {
            let (status, code) = match e {
                MittiError::ReportNotFound(_) => (StatusCode::NOT_FOUND, "SOIL_REPORT_NOT_FOUND"),
                MittiError::DoseGuidanceBlockedByUnclearEvidence => {
                    (StatusCode::UNPROCESSABLE_ENTITY, "DOSE_GUIDANCE_ABSTAINED")
                }
                MittiError::AgronomistNotEligible(_) => {
                    (StatusCode::FORBIDDEN, "AGRONOMIST_NOT_ELIGIBLE")
                }
            };
            ApiError::new(
                status,
                ProblemDetails {
                    problem_type: "https://khetraah.invalid/problems/mitti".to_string(),
                    title: "Soil review error".to_string(),
                    status: status.as_u16(),
                    code: code.to_string(),
                    detail: e.to_string(),
                    downstream_writes: 0,
                    saathi_desk: None,
                },
            )
        }
        StoreError::Settlement(e) => {
            let (status, code) = match e {
                SettlementError::NotFound(_) => (StatusCode::NOT_FOUND, "SETTLEMENT_NOT_FOUND"),
                SettlementError::AlreadyReconciled(_) => {
                    (StatusCode::CONFLICT, "ALREADY_RECONCILED")
                }
                _ => (
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "SETTLEMENT_VALIDATION_ERROR",
                ),
            };
            ApiError::new(
                status,
                ProblemDetails {
                    problem_type: "https://khetraah.invalid/problems/settlement".to_string(),
                    title: "Settlement error".to_string(),
                    status: status.as_u16(),
                    code: code.to_string(),
                    detail: e.to_string(),
                    downstream_writes: 0,
                    saathi_desk: None,
                },
            )
        }
        StoreError::SandboxFixtureRefused => ApiError::new(
            StatusCode::FORBIDDEN,
            ProblemDetails {
                problem_type: "https://khetraah.invalid/problems/sandbox-refused".to_string(),
                title: "Sandbox fixture refused in production".to_string(),
                status: StatusCode::FORBIDDEN.as_u16(),
                code: "SANDBOX_FIXTURE_REFUSED".to_string(),
                detail: "sandbox_only fixtures cannot be loaded in production".to_string(),
                downstream_writes: 0,
                saathi_desk: None,
            },
        ),
    }
}

pub fn build_router(state: impl Into<Arc<AppState>>) -> Router {
    let state: Arc<AppState> = state.into();
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/health/live", get(health_live))
        .route("/api/v1/cluster/capabilities", get(cluster_capabilities))
        .route("/api/v1/audit/write-count", get(audit_write_count))
        .route("/api/v1/guest/info", get(guest_info))
        // Identity (FPO-assisted onboarding without OTP)
        .route("/api/v1/accounts/fpo-onboard", post(fpo_onboard))
        .route("/api/v1/accounts/{id}/fpo-verify", post(fpo_verify))
        // Local supply directory (verified pilot providers)
        .route("/api/v1/providers/machinery", get(list_machinery_providers))
        .route("/api/v1/providers/crews", get(list_crew_leads))
        .route("/api/v1/providers/agronomists", get(list_agronomists))
        // Yantra (Machinery)
        .route("/api/v1/yantra/quotes", post(create_machine_quote))
        .route(
            "/api/v1/yantra/quotes/{id}/confirm",
            post(confirm_machine_quote),
        )
        .route(
            "/api/v1/yantra/bookings/{id}/accept",
            post(accept_machine_booking),
        )
        .route(
            "/api/v1/yantra/bookings/{id}/complete",
            post(complete_machine_booking),
        )
        .route("/api/v1/yantra/bookings", get(list_machine_bookings))
        // Mazdoor (Labour)
        .route("/api/v1/mazdoor/quotes", post(create_labour_quote))
        .route(
            "/api/v1/mazdoor/quotes/{id}/confirm",
            post(confirm_labour_quote),
        )
        .route(
            "/api/v1/mazdoor/bookings/{id}/accept",
            post(accept_labour_booking),
        )
        .route(
            "/api/v1/mazdoor/bookings/{id}/complete",
            post(complete_labour_booking),
        )
        .route("/api/v1/mazdoor/bookings", get(list_labour_bookings))
        // Mitti (Agronomist-reviewed Soil Health Card)
        .route(
            "/api/v1/mitti/reports",
            post(submit_soil_report).get(list_soil_reports),
        )
        .route("/api/v1/mitti/reports/{id}", get(get_soil_report))
        .route(
            "/api/v1/mitti/reports/{id}/review",
            post(review_soil_report),
        )
        // Cash acknowledgement & manual FPO reconciliation (no PSP required)
        .route("/api/v1/settlements/cash-ack", post(record_cash_ack))
        .route("/api/v1/settlements/reconcile", post(reconcile_cash_ack))
        .route("/api/v1/settlements", get(list_settlements))
        // Active Telegram channel webhook
        .route("/api/v1/webhooks/telegram", post(telegram_webhook))
        // Hard-disabled verticals: zero downstream writes
        .route("/api/v1/seed/checks", post(gated_beej).get(gated_beej))
        .route("/api/v1/seed/{id}", get(gated_beej))
        .route("/api/v1/warehouses/options", get(gated_bhandar))
        .route("/api/v1/intakes", post(gated_bhandar).get(gated_bhandar))
        .route("/api/v1/finance/offers", get(finance_offers_handler))
        .route("/api/v1/referrals", post(gated_finance).get(gated_finance))
        // Hard-disabled channels: zero downstream writes, no credentials loaded
        .route("/api/v1/webhooks/whatsapp", post(gated_whatsapp))
        .route("/api/v1/webhooks/arattai", post(gated_arattai))
        .merge(compliance_routes::compliance_router())
        .layer(cors)
        .with_state(state)
}

async fn health_live(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(json!({
        "status": "ok",
        "cluster_id": state.store.flags().cluster_id,
        "active_channels": state.adapters.active_channels(),
        "adapters": state.adapters.health_report(),
    }))
}

async fn cluster_capabilities(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let now = Utc::now();
    Json(json!({
        "flags": state.store.flags(),
        "supply_readiness": state.store.supply_readiness(now),
        "active_channels": state.adapters.active_channels(),
        "loaded_credential_channels": state.adapters.loaded_credential_channels(),
        "saathi_desk": SaathiDeskReferral::for_vertical(Vertical::Yantra),
    }))
}

async fn audit_write_count(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(json!({
        "downstream_write_count": state.store.downstream_write_count(),
    }))
}

async fn guest_info(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.store.guest_general_info())
}

async fn fpo_onboard(
    State(state): State<Arc<AppState>>,
    Json(req): Json<FpoAssistedOnboardingRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let account = state
        .store
        .fpo_onboard_account(req, Utc::now())
        .map_err(map_store_error)?;
    Ok((StatusCode::CREATED, Json(account)))
}

async fn fpo_verify(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<FpoVerificationConfirmation>,
) -> Result<impl IntoResponse, ApiError> {
    let account = state
        .store
        .fpo_verify_account(id, req, Utc::now())
        .map_err(map_store_error)?;
    Ok(Json(account))
}

async fn list_machinery_providers(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.store.supply_registry().machinery_providers.clone())
}

async fn list_crew_leads(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.store.supply_registry().crew_leads.clone())
}

async fn list_agronomists(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.store.supply_registry().agronomists.clone())
}

async fn create_machine_quote(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateMachineQuoteRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let quote = state
        .store
        .create_machine_quote(req, Utc::now())
        .map_err(map_store_error)?;
    Ok((StatusCode::CREATED, Json(quote)))
}

async fn confirm_machine_quote(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<ConfirmMachineQuoteRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let booking = state
        .store
        .confirm_machine_quote(id, req, Utc::now())
        .map_err(map_store_error)?;
    Ok((StatusCode::CREATED, Json(booking)))
}

#[derive(Deserialize)]
struct ProviderAcceptPayload {
    provider_id: String,
}

async fn accept_machine_booking(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<ProviderAcceptPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let booking = state
        .store
        .accept_machine_booking(id, &req.provider_id, Utc::now())
        .map_err(map_store_error)?;
    Ok(Json(booking))
}

#[derive(Deserialize)]
struct TwoPartyCompletePayload {
    farmer_ack: bool,
    provider_ack: bool,
}

async fn complete_machine_booking(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<TwoPartyCompletePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let booking = state
        .store
        .complete_machine_booking(id, req.farmer_ack, req.provider_ack, Utc::now())
        .map_err(map_store_error)?;
    Ok(Json(booking))
}

async fn list_machine_bookings(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.store.list_machine_bookings())
}

async fn create_labour_quote(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateLabourQuoteRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let quote = state
        .store
        .create_labour_quote(req, Utc::now())
        .map_err(map_store_error)?;
    Ok((StatusCode::CREATED, Json(quote)))
}

async fn confirm_labour_quote(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<ConfirmLabourQuoteRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let booking = state
        .store
        .confirm_labour_quote(id, req, Utc::now())
        .map_err(map_store_error)?;
    Ok((StatusCode::CREATED, Json(booking)))
}

#[derive(Deserialize)]
struct CrewAcceptPayload {
    crew_id: String,
}

async fn accept_labour_booking(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<CrewAcceptPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let booking = state
        .store
        .accept_labour_booking(id, &req.crew_id, Utc::now())
        .map_err(map_store_error)?;
    Ok(Json(booking))
}

async fn complete_labour_booking(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<TwoPartyCompletePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let booking = state
        .store
        .complete_labour_booking(id, req.farmer_ack, req.provider_ack, Utc::now())
        .map_err(map_store_error)?;
    Ok(Json(booking))
}

async fn list_labour_bookings(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.store.list_labour_bookings())
}

async fn submit_soil_report(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SubmitSoilCardRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let report = state
        .store
        .submit_soil_report(req, Utc::now())
        .map_err(map_store_error)?;
    Ok((StatusCode::CREATED, Json(report)))
}

async fn get_soil_report(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, ApiError> {
    let report = state.store.get_soil_report(id).map_err(map_store_error)?;
    Ok(Json(report))
}

async fn list_soil_reports(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.store.list_soil_reports())
}

async fn review_soil_report(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<AgronomistReviewRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let report = state
        .store
        .review_soil_report(id, req, Utc::now())
        .map_err(map_store_error)?;
    Ok(Json(report))
}

async fn record_cash_ack(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RecordCashAckRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let ack = state
        .store
        .record_cash_acknowledgement(req, Utc::now())
        .map_err(map_store_error)?;
    Ok((StatusCode::CREATED, Json(ack)))
}

async fn reconcile_cash_ack(
    State(state): State<Arc<AppState>>,
    Json(req): Json<FpoReconcileRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let ack = state
        .store
        .reconcile_cash_acknowledgement(req, Utc::now())
        .map_err(map_store_error)?;
    Ok(Json(ack))
}

async fn list_settlements(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.store.list_cash_acknowledgements())
}

async fn telegram_webhook(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, ApiError> {
    let adapter = state.adapters.get(Channel::Telegram).map_err(|e| match e {
        AdapterError::Gate(g) => gate_error_response(g),
        other => ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            ProblemDetails {
                problem_type: "https://khetraah.invalid/problems/channel".to_string(),
                title: "Telegram adapter unavailable".to_string(),
                status: StatusCode::SERVICE_UNAVAILABLE.as_u16(),
                code: "CHANNEL_UNAVAILABLE".to_string(),
                detail: other.to_string(),
                downstream_writes: 0,
                saathi_desk: None,
            },
        ),
    })?;

    let mut header_map = HashMap::new();
    for (k, v) in headers.iter() {
        if let Ok(val) = v.to_str() {
            header_map.insert(k.as_str().to_lowercase(), val.to_string());
        }
    }

    let validated = adapter.validate(&body, &header_map).map_err(|e| {
        ApiError::new(
            StatusCode::UNAUTHORIZED,
            ProblemDetails {
                problem_type: "https://khetraah.invalid/problems/telegram-auth".to_string(),
                title: "Invalid Telegram webhook".to_string(),
                status: StatusCode::UNAUTHORIZED.as_u16(),
                code: "INVALID_WEBHOOK_SECRET".to_string(),
                detail: e.to_string(),
                downstream_writes: 0,
                saathi_desk: None,
            },
        )
    })?;

    let event = adapter.normalize(validated);
    let lower = event.text.to_lowercase();
    let flags = state.store.flags();

    let (status_code, payload) =
        if lower.contains("seed") || lower.contains("beej") || lower.contains("बियाणे")
        {
            let referral = SaathiDeskReferral::for_vertical(Vertical::Beej);
            (
                StatusCode::OK,
                SafeResponsePayload {
                    title: "Beej (Seed verification) · Unavailable in pilot".to_string(),
                    body_en: referral.notice_en.clone(),
                    body_mr: referral.notice_mr.clone(),
                    menu_items: TelegramAdapter::pilot_menu(&flags).menu_items,
                    saathi_desk: Some(referral),
                },
            )
        } else if lower.contains("warehouse")
            || lower.contains("bhandar")
            || lower.contains("storage")
            || lower.contains("गोदाम")
        {
            let referral = SaathiDeskReferral::for_vertical(Vertical::Bhandar);
            (
                StatusCode::OK,
                SafeResponsePayload {
                    title: "Bhandar (Warehouse) · Unavailable in pilot".to_string(),
                    body_en: referral.notice_en.clone(),
                    body_mr: referral.notice_mr.clone(),
                    menu_items: TelegramAdapter::pilot_menu(&flags).menu_items,
                    saathi_desk: Some(referral),
                },
            )
        } else if lower.contains("loan") || lower.contains("finance") || lower.contains("कर्ज")
        {
            let referral = SaathiDeskReferral::for_vertical(Vertical::Finance);
            (
                StatusCode::OK,
                SafeResponsePayload {
                    title: "Finance (Pledge loan) · Unavailable in pilot".to_string(),
                    body_en: referral.notice_en.clone(),
                    body_mr: referral.notice_mr.clone(),
                    menu_items: TelegramAdapter::pilot_menu(&flags).menu_items,
                    saathi_desk: Some(referral),
                },
            )
        } else {
            (StatusCode::OK, TelegramAdapter::pilot_menu(&flags))
        };

    let rendered = adapter.render(&event.external_subject_id, &payload);
    Ok((
        status_code,
        Json(json!({
            "event_id": event.event_id,
            "channel": "TELEGRAM",
            "downstream_writes": 0,
            "rendered": rendered,
        })),
    ))
}

async fn gated_beej(State(state): State<Arc<AppState>>) -> Result<impl IntoResponse, ApiError> {
    state
        .store
        .check_vertical_gate(Vertical::Beej)
        .map_err(map_store_error)?;
    Ok(StatusCode::OK)
}

async fn gated_bhandar(State(state): State<Arc<AppState>>) -> Result<impl IntoResponse, ApiError> {
    state
        .store
        .check_vertical_gate(Vertical::Bhandar)
        .map_err(map_store_error)?;
    Ok(StatusCode::OK)
}

async fn gated_finance(State(state): State<Arc<AppState>>) -> Result<impl IntoResponse, ApiError> {
    state
        .store
        .check_vertical_gate(Vertical::Finance)
        .map_err(map_store_error)?;
    Ok(StatusCode::OK)
}

async fn gated_whatsapp(State(state): State<Arc<AppState>>) -> Result<impl IntoResponse, ApiError> {
    state
        .store
        .check_channel_gate(Channel::WhatsApp)
        .map_err(map_store_error)?;
    Ok(StatusCode::OK)
}

async fn gated_arattai(State(state): State<Arc<AppState>>) -> Result<impl IntoResponse, ApiError> {
    state
        .store
        .check_channel_gate(Channel::Arattai)
        .map_err(map_store_error)?;
    Ok(StatusCode::OK)
}

#[derive(Debug, Deserialize)]
struct OptionalLiveOffersQuery {
    region: Option<String>,
    channel: Option<khetraah_contracts::Channel>,
    partner_id: Option<String>,
    receipt_id: Option<String>,
}

async fn finance_offers_handler(
    State(state): State<Arc<AppState>>,
    Query(q): Query<OptionalLiveOffersQuery>,
) -> Response {
    if let (Some(region), Some(channel), Some(partner_id), Some(receipt_id)) =
        (q.region, q.channel, q.partner_id, q.receipt_id)
    {
        return compliance_routes::fin03_get_live_offers(
            State(state),
            Query(FinanceOfferQuery {
                region,
                channel,
                partner_id,
                receipt_id,
            }),
        )
        .await
        .into_response();
    }
    gated_finance(State(state)).await.into_response()
}
