use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use chrono::{Duration, Utc};
use khetraah_contracts::*;
use khetraah_domain::{
    compliance::ComplianceRegistry, error::DomainError, finance, CompliancePlatform, *,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, RwLock},
};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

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

#[derive(Clone)]
pub struct AppState {
    pub platform: Arc<RwLock<CompliancePlatform>>,
    pub store: Arc<RwLock<Store>>,
}

impl AppState {
    pub fn new_pilot_staged() -> Self {
        Self {
            platform: Arc::new(RwLock::new(
                CompliancePlatform::new_pilot_staged(Utc::now()),
            )),
            store: Arc::new(RwLock::new(Store::new_seeded_sandbox())),
        }
    }

    pub fn new_empty_fail_closed() -> Self {
        Self {
            platform: Arc::new(RwLock::new(CompliancePlatform::new_empty_fail_closed(
                Utc::now(),
            ))),
            store: Arc::new(RwLock::new(Store::new_seeded_sandbox())),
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
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/health/live", get(health_live))
        .route("/health/ready", get(health_ready))
        // Lean FPO-hosted ops desk, deterministic form-first intake, dual-ack cash settlement & Section 13.3 telemetry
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
        .route(
            "/api/v1/ops/fpo/assisted-draft",
            post(post_fpo_assisted_draft),
        )
        .route(
            "/api/v1/ops/fpo/farmer-finance",
            get(get_fpo_farmer_finance_guard),
        )
        .route(
            "/api/v1/telemetry/cluster/{cluster_id}",
            get(get_cluster_telemetry),
        )
        .route("/api/v1/telemetry/events", post(post_telemetry_event))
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
) -> Result<(StatusCode, Json<StructuredIntakeResponse>), ApiError> {
    let mut store = state.store.write().unwrap();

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
    let record = build_structured_work_request(&req, now)?;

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
    let store = state.store.read().unwrap();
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
) -> Result<(StatusCode, Json<AiGateResponse>), ApiError> {
    let mut store = state.store.write().unwrap();
    let resp = store.ai_budget_tracker.evaluate_and_charge(&req)?;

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
) -> Result<(StatusCode, Json<CashSettlementRecord>), ApiError> {
    let mut store = state.store.write().unwrap();
    let existing = store.cash_settlements.get(&req.work_request_id).cloned();
    let updated = apply_cash_acknowledgement(existing, &req, Utc::now())?;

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
) -> Result<(StatusCode, Json<PspCheckoutResponse>), ApiError> {
    let mut store = state.store.write().unwrap();
    if let Some(existing) = store.psp_checkouts.get(&req.idempotency_key) {
        let mut replay = existing.clone();
        replay.idempotent_replay = true;
        return Ok((StatusCode::OK, Json(replay)));
    }

    let resp = build_psp_checkout(&req, Utc::now())?;
    store
        .psp_checkouts
        .insert(req.idempotency_key.clone(), resp.clone());
    Ok((StatusCode::CREATED, Json(resp)))
}

async fn get_settlements(State(state): State<AppState>) -> Json<SettlementsListResponse> {
    let store = state.store.read().unwrap();
    Json(SettlementsListResponse {
        cash_settlements: store.cash_settlements.values().cloned().collect(),
        psp_checkouts: store.psp_checkouts.values().cloned().collect(),
    })
}

async fn post_generate_provider_invoices(
    State(state): State<AppState>,
    Json(req): Json<GenerateProviderInvoicesRequest>,
) -> Json<Vec<ProviderFeeInvoice>> {
    let mut store = state.store.write().unwrap();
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
    let store = state.store.read().unwrap();
    Json(store.provider_invoices.clone())
}

/// Requirement 3: Lean FPO-hosted ops desk deadline-ranked exception queue.
async fn get_fpo_queue(State(state): State<AppState>) -> Json<FpoQueueResponse> {
    let store = state.store.read().unwrap();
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
    let mut store = state.store.write().unwrap();
    let ticket = create_fpo_ticket(&req, Utc::now());
    store.fpo_tickets.push(ticket.clone());
    sort_fpo_ops_queue(&mut store.fpo_tickets);
    (StatusCode::CREATED, Json(ticket))
}

async fn post_acknowledge_ticket(
    State(state): State<AppState>,
    Path(ticket_id): Path<Uuid>,
    Json(req): Json<AcknowledgeTicketRequest>,
) -> Result<Json<FpoOpsTicket>, ApiError> {
    let mut store = state.store.write().unwrap();
    let now = Utc::now();
    let ticket = store
        .fpo_tickets
        .iter_mut()
        .find(|t| t.ticket_id == ticket_id)
        .ok_or_else(|| DomainError::NotFound("ticket not found".into()))?;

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
) -> Result<(StatusCode, Json<FpoAssistedDraftResponse>), ApiError> {
    let resp = validate_fpo_assisted_draft(&req, Utc::now())?;
    let mut store = state.store.write().unwrap();
    store.work_requests.insert(0, resp.draft.clone());
    Ok((StatusCode::CREATED, Json(resp)))
}

/// Guardrail endpoint verifying FPO field associates are strictly forbidden from viewing unpermitted farmer financial data.
async fn get_fpo_farmer_finance_guard(
    Query(query): Query<FpoFinanceProbeQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    match query.actor_role {
        Some(ActorRole::Farmer) | Some(ActorRole::FinanceOps) => Ok(Json(serde_json::json!({
            "allowed": true,
            "scope": "AUTHORIZED_FINANCE_VIEW",
            "records": []
        }))),
        _ => Err(ApiError(DomainError::GuardrailViolation(
            "ID-02 violation: FPO field associates cannot view unpermitted farmer financial data"
                .into(),
        ))),
    }
}

/// Requirement 5: PRD Section 13.3 cluster telemetry summary in integer paise.
async fn get_cluster_telemetry(
    State(state): State<AppState>,
    Path(cluster_id): Path<String>,
) -> Json<ClusterTelemetrySummary> {
    let store = state.store.read().unwrap();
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
    let mut store = state.store.write().unwrap();
    store.telemetry_events.push(ev.clone());
    (StatusCode::CREATED, Json(ev))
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
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn test_app() -> Router {
        build_router(AppState::new_pilot_staged())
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
