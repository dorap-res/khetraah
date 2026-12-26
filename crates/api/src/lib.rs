//! KhetRaah v2.0 Axum HTTP API router.
//!
//! Mounts the complete `/api/v1` and `/internal/*` endpoint inventory from Buildbook Section 4.
//! All business route stubs fail closed with HTTP 501 (or HTTP 422 on invalid typed payloads)
//! returning RFC 9457 `ProblemDetails` JSON — never fake success or synthetic production data.

use axum::{
    extract::{rejection::JsonRejection, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post},
    Json, Router,
};
use khetraah_contracts::{http::*, ProblemDetails};
use khetraah_domain::RuntimeEnvironment;
use serde::Deserialize;
use sqlx::PgPool;
use std::sync::Arc;
use tower_http::trace::TraceLayer;
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub env: RuntimeEnvironment,
    pub db: Option<PgPool>,
    pub internal_token: Option<String>,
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

// ============================================================================
// Health & Protected Metrics
// ============================================================================
async fn health_live(State(state): State<Arc<AppState>>) -> Json<HealthResponse> {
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

async fn health_ready(State(state): State<Arc<AppState>>) -> Response {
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

async fn get_metrics(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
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

#[derive(Deserialize)]
struct FinanceOffersQuery {
    #[allow(dead_code)]
    receipt_id: Option<String>,
}

// ============================================================================
// Complete Buildbook Section 4 Router
// ============================================================================
pub fn build_router(state: AppState) -> Router {
    let shared = Arc::new(state);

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
            "/identity-links/:id/verify",
            post(
                |Path(_id): Path<String>,
                 p: Result<Json<IdentityLinkVerifyRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/identity-links/:id/verify", p)
                },
            ),
        )
        .route(
            "/identity-links/:id",
            delete(|Path(_id): Path<String>| async {
                fail_closed_501("DELETE /api/v1/identity-links/:id")
            }),
        )
        // Consents & Privacy
        .route(
            "/consents",
            get(|| async { fail_closed_501("GET /api/v1/consents") }).post(
                |p: Result<Json<CreateConsentRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/consents", p)
                },
            ),
        )
        .route(
            "/consents/:id/withdraw",
            post(
                |Path(_id): Path<String>,
                 p: Result<Json<WithdrawConsentRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/consents/:id/withdraw", p)
                },
            ),
        )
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
            "/plots/:id",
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
            "/conversations/:id/messages",
            post(
                |Path(_id): Path<String>, p: Result<Json<SendMessageRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/conversations/:id/messages", p)
                },
            ),
        )
        .route(
            "/jobs/:id",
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
            "/media/:id/complete",
            post(
                |Path(_id): Path<String>, p: Result<Json<MediaCompleteRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/media/:id/complete", p)
                },
            ),
        )
        .route(
            "/media/:id",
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
            "/plans/:id",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/plans/:id") }),
        )
        .route(
            "/plans/:id/tasks",
            post(
                |Path(_id): Path<String>, p: Result<Json<CreateTaskRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/plans/:id/tasks", p)
                },
            ),
        )
        .route(
            "/plans/:id/revisions/:rev/accept",
            post(
                |Path((_id, _rev)): Path<(String, u32)>,
                 p: Result<Json<AcceptPlanRevisionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/plans/:id/revisions/:rev/accept", p)
                },
            ),
        )
        // Options & Quotes
        .route(
            "/tasks/:id/options",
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
            "/quotes/:id",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/quotes/:id") }),
        )
        .route(
            "/quotes/:id/confirm",
            post(
                |Path(_id): Path<String>, p: Result<Json<ConfirmQuoteRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/quotes/:id/confirm", p)
                },
            ),
        )
        // Bookings (explicit state actions only)
        .route(
            "/bookings/:id/accept",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/accept", p)
                },
            ),
        )
        .route(
            "/bookings/:id/decline",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/decline", p)
                },
            ),
        )
        .route(
            "/bookings/:id/reschedule",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/reschedule", p)
                },
            ),
        )
        .route(
            "/bookings/:id/cancel",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/cancel", p)
                },
            ),
        )
        .route(
            "/bookings/:id/arrive",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/arrive", p)
                },
            ),
        )
        .route(
            "/bookings/:id/complete",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/complete", p)
                },
            ),
        )
        .route(
            "/bookings/:id/acknowledge",
            post(
                |Path(_id): Path<String>, p: Result<Json<BookingActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/bookings/:id/acknowledge", p)
                },
            ),
        )
        .route(
            "/bookings/:id/dispute",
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
            "/batches/:id",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/batches/:id") }),
        )
        .route(
            "/batches/:id/members/:task/propose",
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
            "/soil/:id",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/soil/:id") }),
        )
        .route(
            "/soil/:id/correct",
            post(
                |Path(_id): Path<String>, p: Result<Json<SoilCorrectionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/soil/:id/correct", p)
                },
            ),
        )
        .route(
            "/soil/:id/submit-review",
            post(|Path(_id): Path<String>| async {
                fail_closed_501("POST /api/v1/soil/:id/submit-review")
            }),
        )
        .route(
            "/soil/:id/decision",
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
            "/seed/:id",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/seed/:id") }),
        )
        .route(
            "/seed/:id/recheck",
            post(|Path(_id): Path<String>| async {
                fail_closed_501("POST /api/v1/seed/:id/recheck")
            }),
        )
        .route(
            "/seed/:id/review",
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
            "/intakes/:id/accept",
            post(
                |Path(_id): Path<String>, p: Result<Json<IntakeActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/intakes/:id/accept", p)
                },
            ),
        )
        .route(
            "/intakes/:id/assay",
            post(
                |Path(_id): Path<String>, p: Result<Json<IntakeActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/intakes/:id/assay", p)
                },
            ),
        )
        .route(
            "/intakes/:id/decision",
            post(
                |Path(_id): Path<String>, p: Result<Json<IntakeActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/intakes/:id/decision", p)
                },
            ),
        )
        .route(
            "/receipts/:id",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/receipts/:id") }),
        )
        .route(
            "/finance/offers",
            get(|Query(_q): Query<FinanceOffersQuery>| async {
                fail_closed_501("GET /api/v1/finance/offers")
            }),
        )
        .route(
            "/referrals",
            post(|p: Result<Json<CreateReferralRequest>, JsonRejection>| {
                typed_stub("POST /api/v1/referrals", p)
            }),
        )
        .route(
            "/referrals/:id",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/referrals/:id") }),
        )
        .route(
            "/referrals/:id/withdraw",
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
            "/payments/:id",
            get(|Path(_id): Path<String>| async { fail_closed_501("GET /api/v1/payments/:id") }),
        )
        .route(
            "/payments/:id/refunds",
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
            "/support/cases/:id",
            get(|Path(_id): Path<String>| async {
                fail_closed_501("GET /api/v1/support/cases/:id")
            }),
        )
        .route(
            "/support/:id/assign",
            post(
                |Path(_id): Path<String>, p: Result<Json<SupportActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/support/:id/assign", p)
                },
            ),
        )
        .route(
            "/support/:id/review",
            post(
                |Path(_id): Path<String>, p: Result<Json<SupportActionRequest>, JsonRejection>| {
                    typed_stub("POST /api/v1/support/:id/review", p)
                },
            ),
        )
        .route(
            "/support/:id/appeal",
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
            "/ops/audit",
            get(|| async { fail_closed_501("GET /api/v1/ops/audit") }),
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
            "/webhooks/:provider",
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
            "/tools/:name",
            post(
                |Path(_name): Path<String>, p: Result<Json<InternalToolRequest>, JsonRejection>| {
                    typed_stub("POST /internal/tools/:name", p)
                },
            ),
        );

    Router::new()
        .nest("/api/v1", v1)
        .nest("/internal", internal)
        .with_state(shared)
        .layer(TraceLayer::new_for_http())
}
