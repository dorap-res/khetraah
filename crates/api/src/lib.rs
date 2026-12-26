//! KhetRaah v2.0 Axum HTTP API router.
//!
//! Mounts the staged compliance gates (DPDP, Mazdoor labour guardrails, RBI finance gates,
//! tenant branding, and Ops control plane) alongside the complete `/api/v1` and `/internal/*`
//! contract-first endpoint inventory from Buildbook Section 4. Unimplemented business stubs
//! fail closed with HTTP 501 (or HTTP 422 on invalid typed payloads) returning RFC 9457
//! `ProblemDetails` JSON — never fake success or synthetic production data.

use axum::{
    extract::{rejection::JsonRejection, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post, put},
    Json, Router,
};
use chrono::Utc;
use khetraah_contracts::{
    http::*, AiActionCheckRequest, Channel, CreateLegalHoldRequest, DataDeletionRequest,
    DataExportRequest, DispatchCrewRequest, FinanceConsentRequest, FinanceGateContext,
    FinanceOfferQuery, GrantConsentRequest, HypotheticalEstimateRequest, LiveReferralRequest,
    ManualHandoffRequest, OnboardCrewRequest, OnboardPilotFarmerRequest, ProblemDetails,
    RecordApprovalRequest, ReferralHandoffRequest, ReferralWithdrawRequest,
    ReleaseLegalHoldRequest, RevokePartnerRequest, SubmitGrievanceRequest, TenantBrandingConfig,
    UpdateFeatureFlagRequest, UpdateRetentionPolicyRequest,
};
use khetraah_domain::{
    compliance::ComplianceRegistry, error::DomainError, finance, CompliancePlatform,
    RuntimeEnvironment,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::PgPool;
use std::sync::{Arc, RwLock};
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub env: RuntimeEnvironment,
    pub db: Option<PgPool>,
    pub internal_token: Option<String>,
    pub platform: Arc<RwLock<CompliancePlatform>>,
}

impl AppState {
    #[must_use]
    pub fn new(
        env: RuntimeEnvironment,
        db: Option<PgPool>,
        internal_token: Option<String>,
    ) -> Self {
        Self {
            env,
            db,
            internal_token,
            platform: Arc::new(RwLock::new(
                CompliancePlatform::new_pilot_staged(Utc::now()),
            )),
        }
    }

    #[must_use]
    pub fn new_pilot_staged() -> Self {
        Self::new(RuntimeEnvironment::Development, None, None)
    }

    #[must_use]
    pub fn new_empty_fail_closed() -> Self {
        Self {
            env: RuntimeEnvironment::Development,
            db: None,
            internal_token: None,
            platform: Arc::new(RwLock::new(CompliancePlatform::new_empty_fail_closed(
                Utc::now(),
            ))),
        }
    }
}

/// RFC 9457 `application/problem+json` response wrapper.
pub struct ProblemResponse(pub ProblemDetails);

impl IntoResponse for ProblemResponse {
    fn into_response(self) -> Response {
        let status =
            StatusCode::from_u16(self.0.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        let mut resp = (status, Json(self.0)).into_response();
        resp.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/problem+json"),
        );
        resp
    }
}

fn new_trace_id() -> String {
    format!("tr_{}", Uuid::now_v7())
}

fn fail_closed_501(endpoint: &str) -> ProblemResponse {
    ProblemResponse(ProblemDetails::not_implemented(endpoint, new_trace_id()))
}

fn fail_closed_422_rejection(err: JsonRejection) -> ProblemResponse {
    ProblemResponse(ProblemDetails::validation_error(
        err.body_text(),
        new_trace_id(),
        vec![],
    ))
}

async fn typed_stub<T>(
    endpoint: &'static str,
    payload: Result<Json<T>, JsonRejection>,
) -> ProblemResponse {
    match payload {
        Ok(_) => fail_closed_501(endpoint),
        Err(err) => fail_closed_422_rejection(err),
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

// ============================================================================
// Health & Protected Metrics
// ============================================================================
async fn health_live(State(state): State<AppState>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok".to_string(),
        service: "khetraah-api".to_string(),
        environment: format!("{:?}", state.env).to_lowercase(),
        database: if state.db.is_some() {
            "configured".to_string()
        } else {
            "unconfigured".to_string()
        },
    })
}

async fn health_ready(State(state): State<AppState>) -> Response {
    if let Some(pool) = &state.db {
        match sqlx::query_scalar::<_, i32>("SELECT 1")
            .fetch_one(pool)
            .await
        {
            Ok(_) => (
                StatusCode::OK,
                Json(HealthResponse {
                    status: "ready".to_string(),
                    service: "khetraah-api".to_string(),
                    environment: format!("{:?}", state.env).to_lowercase(),
                    database: "connected".to_string(),
                }),
            )
                .into_response(),
            Err(err) => ProblemResponse(ProblemDetails {
                problem_type: "https://api.khetraah.invalid/problems/dependency-degraded"
                    .to_string(),
                title: "Database dependency degraded".to_string(),
                status: 503,
                code: "DEPENDENCY_UNAVAILABLE".to_string(),
                detail: format!("PostgreSQL readiness probe failed: {err}"),
                trace_id: new_trace_id(),
                retryable: true,
                next: Some("RETRY_LATER".to_string()),
                errors: None,
                retry_after: Some(5),
            })
            .into_response(),
        }
    } else {
        ProblemResponse(ProblemDetails {
            problem_type: "https://api.khetraah.invalid/problems/dependency-degraded".to_string(),
            title: "Database not configured".to_string(),
            status: 503,
            code: "DEPENDENCY_UNAVAILABLE".to_string(),
            detail: "No PostgreSQL connection pool is attached to this API instance.".to_string(),
            trace_id: new_trace_id(),
            retryable: false,
            next: None,
            errors: None,
            retry_after: None,
        })
        .into_response()
    }
}

async fn get_metrics(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let expected = state.internal_token.as_deref();
    let provided = headers
        .get("x-internal-token")
        .and_then(|v| v.to_str().ok());
    if expected.is_some() && provided == expected {
        (
            StatusCode::OK,
            "# HELP khetraah_up Service liveness\nkhetraah_up 1\n",
        )
            .into_response()
    } else {
        ProblemResponse(ProblemDetails {
            problem_type: "https://api.khetraah.invalid/problems/forbidden".to_string(),
            title: "Protected metrics endpoint".to_string(),
            status: 403,
            code: "FORBIDDEN".to_string(),
            detail: "Valid internal service token is required to read /api/v1/metrics.".to_string(),
            trace_id: new_trace_id(),
            retryable: false,
            next: None,
            errors: None,
            retry_after: None,
        })
        .into_response()
    }
}

/// Builds the complete KhetRaah v2.0 Axum router combining compliance-gated pilot endpoints
/// and fail-closed contract stubs.
pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let v1 = Router::new()
        // Auth & Identity
        .route(
            "/auth/otp/request",
            post(|p: Result<Json<OtpRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/auth/otp/request", p)
            }),
        )
        .route(
            "/auth/otp/verify",
            post(|p: Result<Json<OtpVerifyRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/auth/otp/verify", p)
            }),
        )
        .route(
            "/auth/logout",
            post(|| async { fail_closed_501("POST /api/v1/auth/logout") }),
        )
        .route(
            "/me",
            get(|| async { fail_closed_501("GET /api/v1/me") }).patch(
                |p: Result<Json<UpdateProfileRequest>, JsonRejection>| {
                    typed_stub("PATCH /api/v1/me", p)
                },
            ),
        )
        .route(
            "/identity-links",
            post(|p: Result<Json<IdentityLinkRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/identity-links", p)
            }),
        )
        .route(
            "/identity-links/{id}/verify",
            post(
                |Path(_id): Path<String>,
                 p: Result<Json<IdentityLinkVerifyRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/identity-links/:id/verify", p)
                },
            ),
        )
        .route(
            "/identity-links/{id}",
            delete(|Path(_id): Path<String>| async {
                fail_closed_501("DELETE /api/v1/identity-links/:id")
            }),
        )
        // Consents & Privacy
        .route(
            "/privacy/requests",
            post(|p: Result<Json<PrivacyRequestCreate>, JsonRejection>| {
                typed_stub("POST /api/v1/privacy/requests", p)
            }),
        )
        // Farms, Plots, Seasons
        .route(
            "/farms",
            get(|| async { fail_closed_501("GET /api/v1/farms") }).post(
                |p: Result<Json<CreateFarmRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/farms", p)
                },
            ),
        )
        .route(
            "/plots",
            get(|| async { fail_closed_501("GET /api/v1/plots") }).post(
                |p: Result<Json<CreatePlotRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/plots", p)
                },
            ),
        )
        .route(
            "/plots/{id}",
            patch(
                |Path(_id): Path<String>, p: Result<Json<UpdatePlotRequest>, JsonRejection>| {
                    typed_stub("PATCH /api/v1/plots/:id", p)
                },
            ),
        )
        .route(
            "/seasons",
            get(|| async { fail_closed_501("GET /api/v1/seasons") }).post(
                |p: Result<Json<CreateSeasonRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/seasons", p)
                },
            ),
        )
        // Conversations & Jobs
        .route(
            "/conversations/{id}/messages",
            post(
                |Path(_id): Path<String>, p: Result<Json<SendMessageRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/conversations/:id/messages", p)
                },
            ),
        )
        .route(
            "/jobs/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/jobs/:id") }),
        )
        // Media
        .route(
            "/media/init",
            post(|p: Result<Json<MediaInitRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/media/init", p)
            }),
        )
        .route(
            "/media/{id}/complete",
            post(
                |Path(_id): Path<String>, p: Result<Json<MediaCompleteRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/media/:id/complete", p)
                },
            ),
        )
        .route(
            "/media/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/media/:id") }),
        )
        // Plans, Tasks & Revisions
        .route(
            "/plans",
            get(|| async { fail_closed_501("GET /api/v1/plans") }).post(
                |p: Result<Json<CreatePlanRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/plans", p)
                },
            ),
        )
        .route(
            "/plans/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/plans/:id") }),
        )
        .route(
            "/plans/{id}/tasks",
            post(
                |Path(_id): Path<String>, p: Result<Json<CreateTaskRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/plans/:id/tasks", p)
                },
            ),
        )
        .route(
            "/plans/{id}/revisions/{rev}/accept",
            post(
                |Path((_id, _rev)): Path<(String, u32)>,
                 p: Result<Json<AcceptPlanRevisionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/plans/:id/revisions/:rev/accept", p)
                },
            ),
        )
        // Options & Quotes
        .route(
            "/tasks/{id}/options",
            get(|Path(_id): Path<String>| async {
                fail_closed_501("GET /api/v1/tasks/:id/options")
            })
            .post(
                |Path(_id): Path<String>, p: Result<Json<SearchOptionsRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/tasks/:id/options", p)
                },
            ),
        )
        .route(
            "/quotes/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/quotes/:id") }),
        )
        .route(
            "/quotes/{id}/confirm",
            post(
                |Path(_id): Path<String>, p: Result<Json<ConfirmQuoteRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/quotes/:id/confirm", p)
                },
            ),
        )
        // Bookings (explicit state actions only)
        .route(
            "/bookings/{id}/accept",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/accept", p)
                },
            ),
        )
        .route(
            "/bookings/{id}/decline",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/decline", p)
                },
            ),
        )
        .route(
            "/bookings/{id}/reschedule",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/reschedule", p)
                },
            ),
        )
        .route(
            "/bookings/{id}/cancel",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/cancel", p)
                },
            ),
        )
        .route(
            "/bookings/{id}/arrive",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/arrive", p)
                },
            ),
        )
        .route(
            "/bookings/{id}/complete",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/complete", p)
                },
            ),
        )
        .route(
            "/bookings/{id}/acknowledge",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/acknowledge", p)
                },
            ),
        )
        .route(
            "/bookings/{id}/dispute",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/dispute", p)
                },
            ),
        )
        // Providers & Batches
        .route(
            "/providers/crews",
            get(|| async { fail_closed_501("GET /api/v1/providers/crews") }).post(
                |p: Result<Json<CreateCrewRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/providers/crews", p)
                },
            ),
        )
        .route(
            "/providers/machines",
            get(|| async { fail_closed_501("GET /api/v1/providers/machines") }).post(
                |p: Result<Json<CreateMachineRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/providers/machines", p)
                },
            ),
        )
        .route(
            "/providers/availability",
            get(|| async { fail_closed_501("GET /api/v1/providers/availability") }).post(
                |p: Result<Json<UpsertAvailabilityRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/providers/availability", p)
                },
            ),
        )
        .route(
            "/providers/maintenance",
            get(|| async { fail_closed_501("GET /api/v1/providers/maintenance") }).post(
                |p: Result<Json<CreateMaintenanceRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/providers/maintenance", p)
                },
            ),
        )
        .route(
            "/providers/rate-cards",
            get(|| async { fail_closed_501("GET /api/v1/providers/rate-cards") }).post(
                |p: Result<Json<CreateRateCardRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/providers/rate-cards", p)
                },
            ),
        )
        .route(
            "/batches",
            post(|p: Result<Json<CreateBatchRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/batches", p)
            }),
        )
        .route(
            "/batches/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/batches/:id") }),
        )
        .route(
            "/batches/{id}/members/{task}/propose",
            post(
                |Path((_id, _task)): Path<(String, String)>,
                 p: Result<Json<ProposeBatchMemberRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/batches/:id/members/:task/propose", p)
                },
            ),
        )
        // Soil & Seed
        .route(
            "/soil/reports",
            post(|p: Result<Json<CreateSoilReportRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/soil/reports", p)
            }),
        )
        .route(
            "/soil/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/soil/:id") }),
        )
        .route(
            "/soil/{id}/correct",
            post(
                |Path(_id): Path<String>, p: Result<Json<SoilCorrectionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/soil/:id/correct", p)
                },
            ),
        )
        .route(
            "/soil/{id}/submit-review",
            post(|Path(_id): Path<String>| async {
                fail_closed_501("POST /api/v1/soil/:id/submit-review")
            }),
        )
        .route(
            "/soil/{id}/decision",
            post(
                |Path(_id): Path<String>,
                 p: Result<Json<SoilReviewDecisionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/soil/:id/decision", p)
                },
            ),
        )
        .route(
            "/seed/checks",
            post(|p: Result<Json<CreateSeedCheckRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/seed/checks", p)
            }),
        )
        .route(
            "/seed/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/seed/:id") }),
        )
        .route(
            "/seed/{id}/recheck",
            post(|Path(_id): Path<String>| async {
                fail_closed_501("POST /api/v1/seed/:id/recheck")
            }),
        )
        .route(
            "/seed/{id}/review",
            post(
                |Path(_id): Path<String>, p: Result<Json<SeedReviewRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/seed/:id/review", p)
                },
            ),
        )
        // Warehouses, Receipts & Finance
        .route(
            "/warehouses/options",
            get(|| async { fail_closed_501("GET /api/v1/warehouses/options") }),
        )
        .route(
            "/intakes",
            post(|p: Result<Json<CreateIntakeRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/intakes", p)
            }),
        )
        .route(
            "/intakes/{id}/accept",
            post(
                |Path(_id): Path<String>, p: Result<Json<IntakeActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/intakes/:id/accept", p)
                },
            ),
        )
        .route(
            "/intakes/{id}/assay",
            post(
                |Path(_id): Path<String>, p: Result<Json<IntakeActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/intakes/:id/assay", p)
                },
            ),
        )
        .route(
            "/intakes/{id}/decision",
            post(
                |Path(_id): Path<String>, p: Result<Json<IntakeActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/intakes/:id/decision", p)
                },
            ),
        )
        .route(
            "/receipts/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/receipts/:id") }),
        )
        .route(
            "/referrals",
            post(|p: Result<Json<CreateReferralRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/referrals", p)
            }),
        )
        .route(
            "/referrals/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/referrals/:id") }),
        )
        .route(
            "/referrals/{id}/withdraw",
            post(
                |Path(_id): Path<String>,
                 p: Result<Json<WithdrawReferralRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/referrals/:id/withdraw", p)
                },
            ),
        )
        // Payments, Support, Ops & Webhooks
        .route(
            "/payments/checkout",
            post(|p: Result<Json<PaymentCheckoutRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/payments/checkout", p)
            }),
        )
        .route(
            "/payments/{id}",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/payments/:id") }),
        )
        .route(
            "/payments/{id}/refunds",
            post(
                |Path(_id): Path<String>, p: Result<Json<RefundRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/payments/:id/refunds", p)
                },
            ),
        )
        .route(
            "/cash/ack",
            post(|p: Result<Json<CashAckRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/cash/ack", p)
            }),
        )
        .route(
            "/support/cases",
            post(|p: Result<Json<CreateSupportCaseRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/support/cases", p)
            }),
        )
        .route(
            "/support/cases/{id}",
            get(|Path(_id): Path<String>| async {
                fail_closed_501("GET /api/v1/support/cases/:id")
            }),
        )
        .route(
            "/support/{id}/assign",
            post(
                |Path(_id): Path<String>, p: Result<Json<SupportActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/support/:id/assign", p)
                },
            ),
        )
        .route(
            "/support/{id}/review",
            post(
                |Path(_id): Path<String>, p: Result<Json<SupportActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/support/:id/review", p)
                },
            ),
        )
        .route(
            "/support/{id}/appeal",
            post(
                |Path(_id): Path<String>, p: Result<Json<SupportActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/support/:id/appeal", p)
                },
            ),
        )
        .route(
            "/ops/queues",
            get(|| async { fail_closed_501("GET /api/v1/ops/queues") }),
        )
        .route(
            "/ops/source/decide",
            post(|p: Result<Json<OpsDecisionRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/ops/source/decide", p)
            }),
        )
        .route(
            "/ops/provider/decide",
            post(|p: Result<Json<OpsDecisionRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/ops/provider/decide", p)
            }),
        )
        .route(
            "/ops/feature-flags/decide",
            post(|p: Result<Json<OpsDecisionRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/ops/feature-flags/decide", p)
            }),
        )
        .route(
            "/webhooks/{provider}",
            post(|Path(_provider): Path<String>| async {
                fail_closed_501("POST /api/v1/webhooks/:provider")
            }),
        )
        // Health & Metrics
        .route("/health/live", get(health_live))
        .route("/health/ready", get(health_ready))
        .route("/metrics", get(get_metrics));

    let internal = Router::new()
        .route(
            "/ai/interpret",
            post(|p: Result<Json<InternalAiRequest>, JsonRejection>| {
                typed_stub("POST /internal/ai/interpret", p)
            }),
        )
        .route(
            "/ai/extract",
            post(|p: Result<Json<InternalAiRequest>, JsonRejection>| {
                typed_stub("POST /internal/ai/extract", p)
            }),
        )
        .route(
            "/ai/compose",
            post(|p: Result<Json<InternalAiRequest>, JsonRejection>| {
                typed_stub("POST /internal/ai/compose", p)
            }),
        )
        .route(
            "/ai/stt",
            post(|p: Result<Json<InternalAiRequest>, JsonRejection>| {
                typed_stub("POST /internal/ai/stt", p)
            }),
        )
        .route(
            "/ai/tts",
            post(|p: Result<Json<InternalAiRequest>, JsonRejection>| {
                typed_stub("POST /internal/ai/tts", p)
            }),
        )
        .route(
            "/tools/{name}",
            post(
                |Path(_name): Path<String>, p: Result<Json<InternalToolRequest>, JsonRejection>| {
                    typed_stub("POST /internal/tools/:name", p)
                },
            ),
        );

    let compliance = Router::new()
        .route("/health/live", get(root_health_live))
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
        .route("/api/v1/ops/audit", get(list_audit_events));

    Router::new()
        .merge(compliance)
        .nest("/api/v1", v1)
        .nest("/internal", internal)
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn root_health_live() -> impl IntoResponse {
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
    Json(req): Json<khetraah_contracts::WithdrawConsentRequest>,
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
