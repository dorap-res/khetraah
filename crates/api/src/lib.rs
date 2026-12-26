use axum::{
    extract::{Path, State},
    http::{Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{Duration, Utc};
use khetraah_contracts::*;
use khetraah_domain::*;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Arc, RwLock},
};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct ProblemDetails {
    pub status: u16,
    pub code: String,
    pub detail: String,
}

impl IntoResponse for ProblemDetails {
    fn into_response(self) -> Response {
        let status = StatusCode::from_u16(self.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        (status, Json(self)).into_response()
    }
}

fn map_domain_error(err: DomainError) -> ProblemDetails {
    match err {
        DomainError::Validation(msg) => ProblemDetails {
            status: 422,
            code: "VALIDATION_ERROR".into(),
            detail: msg,
        },
        DomainError::GuardrailViolation(msg) => ProblemDetails {
            status: 403,
            code: "GUARDRAIL_VIOLATION".into(),
            detail: msg,
        },
        DomainError::AiGateDenied(msg) => ProblemDetails {
            status: 422,
            code: "AI_GATE_DENIED".into(),
            detail: msg,
        },
        DomainError::SessionBudgetExceeded {
            requested_paise,
            remaining_paise,
        } => ProblemDetails {
            status: 429,
            code: "SESSION_AI_BUDGET_EXCEEDED".into(),
            detail: format!(
                "Requested {requested_paise} paise exceeds remaining session AI cap of {remaining_paise} paise. Switch to structured form or FPO-assisted intake."
            ),
        },
        DomainError::Conflict(msg) => ProblemDetails {
            status: 409,
            code: "CONFLICT".into(),
            detail: msg,
        },
        DomainError::NotFound(msg) => ProblemDetails {
            status: 404,
            code: "NOT_FOUND".into(),
            detail: msg,
        },
    }
}

pub struct Store {
    pub work_requests: Vec<WorkRequestRecord>,
    pub intake_idempotency: HashMap<String, WorkRequestRecord>,
    pub ai_budget_tracker: SessionAiBudgetTracker,
    pub python_ai_invocations_total: u64,
    pub cash_settlements: HashMap<Uuid, CashSettlementRecord>,
    pub psp_checkouts: HashMap<String, PspCheckoutResponse>,
    pub provider_invoices: Vec<ProviderFeeInvoice>,
    pub fpo_tickets: Vec<FpoOpsTicket>,
    pub telemetry_events: Vec<TelemetryEvent>,
    pub cluster_cost_models: HashMap<String, FpoClusterCostModel>,
}

impl Store {
    pub fn new_seeded_sandbox() -> Self {
        let now = Utc::now();
        let cluster_id = "khed-pune-01".to_string();

        // Lean FPO-hosted cluster fixed cost: INR 6,000 stipend + INR 2,500 shared infra = INR 8,500 (< INR 10,000 target)
        let khed_cost_model = build_lean_fpo_cost_model(
            &cluster_id,
            "Khed Krishi FPO (Sandbox Demo)",
            600_000, // INR 6,000 seasonal stipend for shared FPO field associate
            500,     // 5% completed-order revenue share
            250_000, // INR 2,500 shared infra & compliance allocation
        );
        let mut cluster_cost_models = HashMap::new();
        cluster_cost_models.insert(cluster_id.clone(), khed_cost_model);

        // Seed initial sample work orders (KR-001 style)
        let req_machine = StructuredIntakeRequest {
            idempotency_key: "seed-kr001-machine".into(),
            cluster_id: cluster_id.clone(),
            farmer_id: "farmer_a_demo".into(),
            plot_id: "east_field_demo".into(),
            plot_label: "East field".into(),
            area_acres_centi: 200,
            service_kind: ServiceKind::Machinery,
            operation: "ROTAVATOR".into(),
            preferred_window_start: now + Duration::hours(24),
            latest_finish: now + Duration::hours(30),
            quantity: 2,
            rate_basis: RateBasis::Hour,
            locale: "mr-IN".into(),
            preferred_payment_method: PaymentMethod::CashDualAck,
            assisted_by_fpo_id: None,
        };
        let req_labour = StructuredIntakeRequest {
            idempotency_key: "seed-kr001-labour".into(),
            cluster_id: cluster_id.clone(),
            farmer_id: "farmer_a_demo".into(),
            plot_id: "east_field_demo".into(),
            plot_label: "East field".into(),
            area_acres_centi: 200,
            service_kind: ServiceKind::Labour,
            operation: "MANUAL_CLEANUP".into(),
            preferred_window_start: now + Duration::hours(48),
            latest_finish: now + Duration::hours(56),
            quantity: 4,
            rate_basis: RateBasis::WorkerDay,
            locale: "mr-IN".into(),
            preferred_payment_method: PaymentMethod::CashDualAck,
            assisted_by_fpo_id: None,
        };

        let mut work_requests = Vec::new();
        let mut intake_idempotency = HashMap::new();
        let mut cash_settlements = HashMap::new();

        if let Ok(rec_m) = build_structured_work_request(&req_machine, now) {
            // Seed a pending single-party provider ack on the sample machine order to show dual-ack guardrail in UI
            if let Ok(settlement) = apply_cash_acknowledgement(
                None,
                &CashAckRequest {
                    idempotency_key: "seed-cash-m-prov".into(),
                    cluster_id: cluster_id.clone(),
                    work_request_id: rec_m.request_id,
                    provider_id: "provider_a_demo".into(),
                    party: SettlementParty::Provider,
                    actor_id: "provider_a_demo".into(),
                    actor_role: ActorRole::Provider,
                    paid_amount_paise: rec_m.quote.total_paise,
                    agreed_platform_fee_paise: rec_m.quote.platform_fee_paise,
                },
                now,
            ) {
                cash_settlements.insert(rec_m.request_id, settlement);
            }
            intake_idempotency.insert(req_machine.idempotency_key.clone(), rec_m.clone());
            work_requests.push(rec_m);
        }

        if let Ok(rec_l) = build_structured_work_request(&req_labour, now) {
            // Seed a fully dual-acknowledged cash settlement on sample labour order
            if let Ok(s1) = apply_cash_acknowledgement(
                None,
                &CashAckRequest {
                    idempotency_key: "seed-cash-l-prov".into(),
                    cluster_id: cluster_id.clone(),
                    work_request_id: rec_l.request_id,
                    provider_id: "crew_a_demo".into(),
                    party: SettlementParty::Provider,
                    actor_id: "crew_a_demo".into(),
                    actor_role: ActorRole::Provider,
                    paid_amount_paise: rec_l.quote.total_paise,
                    agreed_platform_fee_paise: rec_l.quote.platform_fee_paise,
                },
                now,
            ) {
                if let Ok(s2) = apply_cash_acknowledgement(
                    Some(s1),
                    &CashAckRequest {
                        idempotency_key: "seed-cash-l-farm".into(),
                        cluster_id: cluster_id.clone(),
                        work_request_id: rec_l.request_id,
                        provider_id: "crew_a_demo".into(),
                        party: SettlementParty::Farmer,
                        actor_id: "farmer_a_demo".into(),
                        actor_role: ActorRole::Farmer,
                        paid_amount_paise: rec_l.quote.total_paise,
                        agreed_platform_fee_paise: rec_l.quote.platform_fee_paise,
                    },
                    now,
                ) {
                    cash_settlements.insert(rec_l.request_id, s2);
                }
            }
            intake_idempotency.insert(req_labour.idempotency_key.clone(), rec_l.clone());
            work_requests.push(rec_l);
        }

        // Seed FPO-hosted ops desk deadline-ranked tickets
        let mut fpo_tickets = vec![
            create_fpo_ticket(
                &CreateFpoTicketRequest {
                    cluster_id: cluster_id.clone(),
                    related_request_id: work_requests.first().map(|r| r.request_id),
                    severity: TicketSeverity::S1Breakdown,
                    title: "Provider A rotavator breakdown — East field".into(),
                    summary: "Confirmed Fri slot disrupted; Provider B fits window (+INR 300). Farmer re-consent required; cleanup remains confirmed at risk.".into(),
                    assigned_fpo_associate: "fpo_saathi_khed_01".into(),
                    deadline_at: now + Duration::minutes(15),
                },
                now,
            ),
            create_fpo_ticket(
                &CreateFpoTicketRequest {
                    cluster_id: cluster_id.clone(),
                    related_request_id: None,
                    severity: TicketSeverity::S1Evidence,
                    title: "Soil Health Card P=18 unit unclear".into(),
                    summary: "Uploaded card has ambiguous phosphorus unit. Routed to qualified adviser; no dose generated.".into(),
                    assigned_fpo_associate: "fpo_saathi_khed_01".into(),
                    deadline_at: now + Duration::hours(6),
                },
                now,
            ),
            create_fpo_ticket(
                &CreateFpoTicketRequest {
                    cluster_id: cluster_id.clone(),
                    related_request_id: None,
                    severity: TicketSeverity::S2Routine,
                    title: "Shared-phone Marathi onboarding assist".into(),
                    summary: "Tier-1 onboarding readback for tenant operator at Chakan village.".into(),
                    assigned_fpo_associate: "fpo_saathi_khed_02".into(),
                    deadline_at: now + Duration::hours(18),
                },
                now,
            ),
        ];
        sort_fpo_ops_queue(&mut fpo_tickets);

        // Seed PRD Section 13.3 cluster telemetry (252 completed + 108 failed/ineligible requests,
        // reflecting 79% deterministic form-first intake & 79% dual-ack cash settlement).
        let mut telemetry_events = Vec::new();
        for _ in 0..200 {
            telemetry_events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: cluster_id.clone(),
                kind: TelemetryEventKind::StructuredFormOrderCompleted,
                ai_cost_paise: 0,
                messaging_cost_paise: 50,
                support_minutes: 0,
                support_cost_paise: 200,
                psp_fee_paise: 0,
                platform_revenue_paise: 8_800, // 4% of INR 2,200 = INR 88
                cancellation_reserve_paise: 700,
                payment_method: Some(PaymentMethod::CashDualAck),
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: None,
                recorded_at: now,
            });
        }
        for _ in 0..32 {
            telemetry_events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: cluster_id.clone(),
                kind: TelemetryEventKind::VoiceAssistedOrderCompleted,
                ai_cost_paise: 550, // Gated Sarvam STT + LLM + TTS
                messaging_cost_paise: 100,
                support_minutes: 3,
                support_cost_paise: 600,
                psp_fee_paise: 900, // Contracted PSP order
                platform_revenue_paise: 8_800,
                cancellation_reserve_paise: 700,
                payment_method: Some(PaymentMethod::ContractedPsp),
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: None,
                recorded_at: now,
            });
        }
        for _ in 0..20 {
            telemetry_events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: cluster_id.clone(),
                kind: TelemetryEventKind::FpoAssistedOrderCompleted,
                ai_cost_paise: 0,
                messaging_cost_paise: 50,
                support_minutes: 4,
                support_cost_paise: 800,
                psp_fee_paise: 900,
                platform_revenue_paise: 8_800,
                cancellation_reserve_paise: 700,
                payment_method: Some(PaymentMethod::ContractedPsp),
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: None,
                recorded_at: now,
            });
        }
        // Include 108 failed/ineligible requests per PRD 13.2
        for _ in 0..108 {
            telemetry_events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: cluster_id.clone(),
                kind: TelemetryEventKind::FailedOrIneligibleRequest,
                ai_cost_paise: 40,
                messaging_cost_paise: 25,
                support_minutes: 1,
                support_cost_paise: 250,
                psp_fee_paise: 0,
                platform_revenue_paise: 0,
                cancellation_reserve_paise: 0,
                payment_method: None,
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: None,
                recorded_at: now,
            });
        }
        // Voice comprehension holdout evaluation: 97 / 100 critical slots (>=95%)
        telemetry_events.push(TelemetryEvent {
            event_id: Uuid::new_v4(),
            cluster_id: cluster_id.clone(),
            kind: TelemetryEventKind::VoiceReadbackEvaluated,
            ai_cost_paise: 0,
            messaging_cost_paise: 0,
            support_minutes: 0,
            support_cost_paise: 0,
            psp_fee_paise: 0,
            platform_revenue_paise: 0,
            cancellation_reserve_paise: 0,
            payment_method: None,
            critical_slots_total: 100,
            critical_slots_correct: 97,
            sla_acknowledged_within_one_day: None,
            recorded_at: now,
        });
        // Support SLA: 19/20 complaints acknowledged within 1 working day (95% >= 90%)
        for i in 0..20 {
            telemetry_events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: cluster_id.clone(),
                kind: TelemetryEventKind::SupportCaseHandled,
                ai_cost_paise: 0,
                messaging_cost_paise: 0,
                support_minutes: 5,
                support_cost_paise: 0,
                psp_fee_paise: 0,
                platform_revenue_paise: 0,
                cancellation_reserve_paise: 0,
                payment_method: None,
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: Some(i < 19),
                recorded_at: now,
            });
        }

        let initial_settlements: Vec<CashSettlementRecord> =
            cash_settlements.values().cloned().collect();
        let provider_invoices =
            generate_periodic_provider_invoices(&cluster_id, "2026-W52", &initial_settlements, now);

        Self {
            work_requests,
            intake_idempotency,
            ai_budget_tracker: SessionAiBudgetTracker::new(DEFAULT_SESSION_AI_CAP_PAISE),
            python_ai_invocations_total: 0,
            cash_settlements,
            psp_checkouts: HashMap::new(),
            provider_invoices,
            fpo_tickets,
            telemetry_events,
            cluster_cost_models,
        }
    }
}

pub type AppState = Arc<RwLock<Store>>;

#[derive(Debug, Serialize)]
struct HealthResponse {
    status: &'static str,
    service: &'static str,
    sandbox_demo: bool,
}

#[derive(Debug, Serialize)]
struct RequestsListResponse {
    requests: Vec<WorkRequestRecord>,
    python_ai_invocations_total: u64,
}

#[derive(Debug, Serialize)]
struct SettlementsListResponse {
    cash_settlements: Vec<CashSettlementRecord>,
    psp_checkouts: Vec<PspCheckoutResponse>,
}

#[derive(Debug, Serialize)]
struct FpoQueueResponse {
    tickets: Vec<FpoOpsTicket>,
    cost_model: Option<FpoClusterCostModel>,
}

#[derive(Debug, Deserialize)]
struct FpoFinanceProbeQuery {
    actor_role: Option<ActorRole>,
}

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers(Any);

    Router::new()
        .route("/health/live", get(health_live))
        .route("/health/ready", get(health_ready))
        .route("/api/v1/intake/structured", post(post_structured_intake))
        .route("/api/v1/intake/requests", get(get_intake_requests))
        .route("/api/v1/ai/gate", post(post_ai_gate))
        .route("/api/v1/settlements/cash/ack", post(post_cash_ack))
        .route("/api/v1/settlements/psp/checkout", post(post_psp_checkout))
        .route("/api/v1/settlements", get(get_settlements))
        .route(
            "/api/v1/billing/provider-invoices/generate",
            post(post_generate_provider_invoices),
        )
        .route(
            "/api/v1/billing/provider-invoices",
            get(get_provider_invoices),
        )
        .route("/api/v1/ops/fpo/queue", get(get_fpo_queue))
        .route("/api/v1/ops/fpo/tickets", post(post_fpo_ticket))
        .route(
            "/api/v1/ops/fpo/tickets/{ticket_id}/acknowledge",
            post(post_acknowledge_ticket),
        )
        .route("/api/v1/ops/fpo/assisted-draft", post(post_fpo_assisted_draft))
        .route(
            "/api/v1/ops/fpo/farmer-finance",
            get(get_fpo_farmer_finance_guard),
        )
        .route(
            "/api/v1/telemetry/cluster/{cluster_id}",
            get(get_cluster_telemetry),
        )
        .route("/api/v1/telemetry/events", post(post_telemetry_event))
        .layer(cors)
        .with_state(state)
}

async fn health_live() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: "khetraah-api",
        sandbox_demo: true,
    })
}

async fn health_ready() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ready",
        service: "khetraah-api",
        sandbox_demo: true,
    })
}

/// Requirement 1: Deterministic form-first intake directly in Rust.
/// Guaranteed ZERO Python AI or STT/TTS calls.
async fn post_structured_intake(
    State(state): State<AppState>,
    Json(req): Json<StructuredIntakeRequest>,
) -> Result<(StatusCode, Json<StructuredIntakeResponse>), ProblemDetails> {
    let mut store = state.write().unwrap();

    if let Some(existing) = store.intake_idempotency.get(&req.idempotency_key) {
        return Ok((
            StatusCode::OK,
            Json(StructuredIntakeResponse {
                record: existing.clone(),
                idempotent_replay: true,
                python_ai_calls_made: 0,
                stt_tts_calls_made: 0,
            }),
        ));
    }

    let now = Utc::now();
    let record = build_structured_work_request(&req, now).map_err(map_domain_error)?;

    // Record telemetry event with exact 0 paise AI cost
    store.telemetry_events.push(TelemetryEvent {
        event_id: Uuid::new_v4(),
        cluster_id: record.cluster_id.clone(),
        kind: TelemetryEventKind::StructuredFormOrderCompleted,
        ai_cost_paise: 0,
        messaging_cost_paise: 50,
        support_minutes: 0,
        support_cost_paise: 200,
        psp_fee_paise: match record.preferred_payment_method {
            PaymentMethod::CashDualAck => 0,
            PaymentMethod::ContractedPsp => 900,
        },
        platform_revenue_paise: record.quote.platform_fee_paise,
        cancellation_reserve_paise: 700,
        payment_method: Some(record.preferred_payment_method),
        critical_slots_total: 0,
        critical_slots_correct: 0,
        sla_acknowledged_within_one_day: None,
        recorded_at: now,
    });

    store
        .intake_idempotency
        .insert(req.idempotency_key.clone(), record.clone());
    store.work_requests.insert(0, record.clone());

    Ok((
        StatusCode::CREATED,
        Json(StructuredIntakeResponse {
            record,
            idempotent_replay: false,
            python_ai_calls_made: 0,
            stt_tts_calls_made: 0,
        }),
    ))
}

async fn get_intake_requests(State(state): State<AppState>) -> Json<RequestsListResponse> {
    let store = state.read().unwrap();
    Json(RequestsListResponse {
        requests: store.work_requests.clone(),
        python_ai_invocations_total: store.python_ai_invocations_total,
    })
}

/// Requirement 2: Gate Python AI, Sarvam STT/TTS, and Document AI OCR behind explicit user actions
/// with per-session cost caps.
async fn post_ai_gate(
    State(state): State<AppState>,
    Json(req): Json<AiGateRequest>,
) -> Result<(StatusCode, Json<AiGateResponse>), ProblemDetails> {
    let mut store = state.write().unwrap();
    let resp = store
        .ai_budget_tracker
        .evaluate_and_charge(&req)
        .map_err(map_domain_error)?;

    store.python_ai_invocations_total += 1;
    store.telemetry_events.push(TelemetryEvent {
        event_id: Uuid::new_v4(),
        cluster_id: req.cluster_id,
        kind: TelemetryEventKind::AiInvocation,
        ai_cost_paise: resp.charged_paise,
        messaging_cost_paise: 0,
        support_minutes: 0,
        support_cost_paise: 0,
        psp_fee_paise: 0,
        platform_revenue_paise: 0,
        cancellation_reserve_paise: 0,
        payment_method: None,
        critical_slots_total: 0,
        critical_slots_correct: 0,
        sla_acknowledged_within_one_day: None,
        recorded_at: Utc::now(),
    });

    Ok((StatusCode::OK, Json(resp)))
}

/// Requirement 4: Dual-acknowledged cash settlement (prevents unilateral completion claims).
async fn post_cash_ack(
    State(state): State<AppState>,
    Json(req): Json<CashAckRequest>,
) -> Result<(StatusCode, Json<CashSettlementRecord>), ProblemDetails> {
    let mut store = state.write().unwrap();
    let existing = store.cash_settlements.get(&req.work_request_id).cloned();
    let updated =
        apply_cash_acknowledgement(existing, &req, Utc::now()).map_err(map_domain_error)?;

    // Update work request state if reconciled or disputed
    if let Some(wr) = store
        .work_requests
        .iter_mut()
        .find(|w| w.request_id == req.work_request_id)
    {
        wr.state = match updated.status {
            CashSettlementStatus::AwaitingCounterpartyAck => WorkOrderState::CompletionPending,
            CashSettlementStatus::ReconciledCash => WorkOrderState::Completed,
            CashSettlementStatus::AmountMismatchDisputed => WorkOrderState::Disputed,
        };
    }

    store
        .cash_settlements
        .insert(req.work_request_id, updated.clone());
    Ok((StatusCode::OK, Json(updated)))
}

/// Requirement 4: Contracted PSP checkout alongside cash settlement.
async fn post_psp_checkout(
    State(state): State<AppState>,
    Json(req): Json<PspCheckoutRequest>,
) -> Result<(StatusCode, Json<PspCheckoutResponse>), ProblemDetails> {
    let mut store = state.write().unwrap();
    if let Some(existing) = store.psp_checkouts.get(&req.idempotency_key) {
        let mut replay = existing.clone();
        replay.idempotent_replay = true;
        return Ok((StatusCode::OK, Json(replay)));
    }

    let resp = build_psp_checkout(&req, Utc::now()).map_err(map_domain_error)?;
    store
        .psp_checkouts
        .insert(req.idempotency_key.clone(), resp.clone());
    Ok((StatusCode::CREATED, Json(resp)))
}

async fn get_settlements(State(state): State<AppState>) -> Json<SettlementsListResponse> {
    let store = state.read().unwrap();
    Json(SettlementsListResponse {
        cash_settlements: store.cash_settlements.values().cloned().collect(),
        psp_checkouts: store.psp_checkouts.values().cloned().collect(),
    })
}

async fn post_generate_provider_invoices(
    State(state): State<AppState>,
    Json(req): Json<GenerateProviderInvoicesRequest>,
) -> Json<Vec<ProviderFeeInvoice>> {
    let mut store = state.write().unwrap();
    let settlements: Vec<CashSettlementRecord> = store.cash_settlements.values().cloned().collect();
    let invoices = generate_periodic_provider_invoices(
        &req.cluster_id,
        &req.billing_period_label,
        &settlements,
        Utc::now(),
    );
    store.provider_invoices = invoices.clone();
    Json(invoices)
}

async fn get_provider_invoices(State(state): State<AppState>) -> Json<Vec<ProviderFeeInvoice>> {
    let store = state.read().unwrap();
    Json(store.provider_invoices.clone())
}

/// Requirement 3: Lean FPO-hosted ops desk deadline-ranked exception queue.
async fn get_fpo_queue(State(state): State<AppState>) -> Json<FpoQueueResponse> {
    let store = state.read().unwrap();
    let mut tickets = store.fpo_tickets.clone();
    sort_fpo_ops_queue(&mut tickets);
    let cost_model = store.cluster_cost_models.get("khed-pune-01").cloned();
    Json(FpoQueueResponse {
        tickets,
        cost_model,
    })
}

async fn post_fpo_ticket(
    State(state): State<AppState>,
    Json(req): Json<CreateFpoTicketRequest>,
) -> (StatusCode, Json<FpoOpsTicket>) {
    let mut store = state.write().unwrap();
    let ticket = create_fpo_ticket(&req, Utc::now());
    store.fpo_tickets.push(ticket.clone());
    sort_fpo_ops_queue(&mut store.fpo_tickets);
    (StatusCode::CREATED, Json(ticket))
}

async fn post_acknowledge_ticket(
    State(state): State<AppState>,
    Path(ticket_id): Path<Uuid>,
    Json(req): Json<AcknowledgeTicketRequest>,
) -> Result<Json<FpoOpsTicket>, ProblemDetails> {
    let mut store = state.write().unwrap();
    let now = Utc::now();
    let ticket = store
        .fpo_tickets
        .iter_mut()
        .find(|t| t.ticket_id == ticket_id)
        .ok_or_else(|| map_domain_error(DomainError::NotFound("ticket not found".into())))?;

    ticket.acknowledged_at = Some(now);
    ticket.support_minutes_logged += req.support_minutes;
    if ticket.status == TicketStatus::Open {
        ticket.status = TicketStatus::Acknowledged;
    }
    let within_one_day = (now - ticket.created_at) <= Duration::hours(24);
    let cluster_id = ticket.cluster_id.clone();
    let cloned = ticket.clone();

    store.telemetry_events.push(TelemetryEvent {
        event_id: Uuid::new_v4(),
        cluster_id,
        kind: TelemetryEventKind::SupportCaseHandled,
        ai_cost_paise: 0,
        messaging_cost_paise: 0,
        support_minutes: req.support_minutes,
        support_cost_paise: (req.support_minutes as Paise) * 150, // INR 1.50/min lean FPO associate rate
        psp_fee_paise: 0,
        platform_revenue_paise: 0,
        cancellation_reserve_paise: 0,
        payment_method: None,
        critical_slots_total: 0,
        critical_slots_correct: 0,
        sla_acknowledged_within_one_day: Some(within_one_day),
        recorded_at: now,
    });

    Ok(Json(cloned))
}

/// Requirement 3 + ID-02 Guardrail: FPO field associate assisted draft (never impersonates farmer consent).
async fn post_fpo_assisted_draft(
    State(state): State<AppState>,
    Json(req): Json<FpoAssistedDraftRequest>,
) -> Result<(StatusCode, Json<FpoAssistedDraftResponse>), ProblemDetails> {
    let resp = validate_fpo_assisted_draft(&req, Utc::now()).map_err(map_domain_error)?;
    let mut store = state.write().unwrap();
    store.work_requests.insert(0, resp.draft.clone());
    Ok((StatusCode::CREATED, Json(resp)))
}

/// Guardrail endpoint verifying FPO field associates are strictly forbidden from viewing unpermitted farmer financial data.
async fn get_fpo_farmer_finance_guard(
    axum::extract::Query(query): axum::extract::Query<FpoFinanceProbeQuery>,
) -> Result<Json<serde_json::Value>, ProblemDetails> {
    match query.actor_role {
        Some(ActorRole::Farmer) | Some(ActorRole::FinanceOps) => Ok(Json(serde_json::json!({
            "allowed": true,
            "scope": "AUTHORIZED_FINANCE_VIEW",
            "records": []
        }))),
        _ => Err(map_domain_error(DomainError::GuardrailViolation(
            "ID-02 violation: FPO field associates cannot view unpermitted farmer financial data".into(),
        ))),
    }
}

/// Requirement 5: PRD Section 13.3 cluster telemetry summary in integer paise.
async fn get_cluster_telemetry(
    State(state): State<AppState>,
    Path(cluster_id): Path<String>,
) -> Json<ClusterTelemetrySummary> {
    let store = state.read().unwrap();
    let cost_model = store
        .cluster_cost_models
        .get(&cluster_id)
        .cloned()
        .unwrap_or_else(|| {
            build_lean_fpo_cost_model(&cluster_id, "Default Lean FPO", 600_000, 500, 250_000)
        });
    let summary = compute_cluster_telemetry(&cluster_id, &store.telemetry_events, cost_model);
    Json(summary)
}

async fn post_telemetry_event(
    State(state): State<AppState>,
    Json(ev): Json<TelemetryEvent>,
) -> (StatusCode, Json<TelemetryEvent>) {
    let mut store = state.write().unwrap();
    store.telemetry_events.push(ev.clone());
    (StatusCode::CREATED, Json(ev))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn test_app() -> Router {
        let state = Arc::new(RwLock::new(Store::new_seeded_sandbox()));
        build_router(state)
    }

    #[tokio::test]
    async fn structured_intake_completes_in_rust_with_zero_ai_calls() {
        let app = test_app();
        let now = Utc::now();
        let payload = StructuredIntakeRequest {
            idempotency_key: "test-direct-001".into(),
            cluster_id: "khed-pune-01".into(),
            farmer_id: "farmer_a_demo".into(),
            plot_id: "east_field_demo".into(),
            plot_label: "East field".into(),
            area_acres_centi: 200,
            service_kind: ServiceKind::Machinery,
            operation: "ROTAVATOR".into(),
            preferred_window_start: now + Duration::hours(24),
            latest_finish: now + Duration::hours(30),
            quantity: 2,
            rate_basis: RateBasis::Hour,
            locale: "mr-IN".into(),
            preferred_payment_method: PaymentMethod::CashDualAck,
            assisted_by_fpo_id: None,
        };

        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/intake/structured")
                    .header("content-type", "application/json")
                    .body(Body::from(serde_json::to_vec(&payload).unwrap()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::CREATED);
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        let parsed: StructuredIntakeResponse = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(parsed.python_ai_calls_made, 0);
        assert_eq!(parsed.stt_tts_calls_made, 0);
        assert!(!parsed.record.python_ai_invoked);
        assert_eq!(parsed.record.ai_cost_paise, 0);
        assert_eq!(parsed.record.quote.total_paise, 240_000);
    }

    #[tokio::test]
    async fn fpo_associate_blocked_from_finance_and_consent_impersonation() {
        let app = test_app();

        // 1. Finance probe as FPO_FIELD_ASSOCIATE -> 403
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/api/v1/ops/fpo/farmer-finance?actor_role=FPO_FIELD_ASSOCIATE")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::FORBIDDEN);

        // 2. Assisted draft attempting to confirm as farmer -> 403
        let now = Utc::now();
        let bad_draft = FpoAssistedDraftRequest {
            fpo_associate_id: "fpo_saathi_01".into(),
            actor_role: ActorRole::FpoFieldAssociate,
            farmer_id: "farmer_a_demo".into(),
            attempt_confirm_as_farmer: true,
            request_farmer_finance_history: false,
            includes_farmer_credential: false,
            intake: StructuredIntakeRequest {
                idempotency_key: "fpo-bad-01".into(),
                cluster_id: "khed-pune-01".into(),
                farmer_id: "farmer_a_demo".into(),
                plot_id: "east_field_demo".into(),
                plot_label: "East field".into(),
                area_acres_centi: 200,
                service_kind: ServiceKind::Labour,
                operation: "MANUAL_CLEANUP".into(),
                preferred_window_start: now + Duration::hours(24),
                latest_finish: now + Duration::hours(32),
                quantity: 4,
                rate_basis: RateBasis::WorkerDay,
                locale: "mr-IN".into(),
                preferred_payment_method: PaymentMethod::CashDualAck,
                assisted_by_fpo_id: Some("fpo_saathi_01".into()),
            },
        };
        let resp2 = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/ops/fpo/assisted-draft")
                    .header("content-type", "application/json")
                    .body(Body::from(serde_json::to_vec(&bad_draft).unwrap()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp2.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn telemetry_endpoint_reports_integer_paise_and_passing_g5_gate() {
        let app = test_app();
        let resp = app
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/api/v1/telemetry/cluster/khed-pune-01")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        let summary: ClusterTelemetrySummary = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(summary.completed_orders, 252);
        assert_eq!(summary.failed_or_ineligible_requests, 108);
        assert!(summary.variable_cost_reduction_vs_baseline_percent_x100 >= 4_000);
        assert!(summary.fixed_cluster_cost_paise < TARGET_MAX_LEAN_FIXED_COST_PAISE);
        assert!(summary.net_cluster_margin_paise >= 0);
        assert!(summary.g5_economics_gate_passed);
    }
}
