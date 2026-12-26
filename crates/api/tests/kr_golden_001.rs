use std::collections::HashMap;
use std::str::FromStr;
use std::sync::{Arc, OnceLock};

fn worker_clock_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use chrono::{DateTime, Duration, Utc};
use http::header::CONTENT_TYPE;
use khetraah_adapters::RecordingOutboxDispatcher;
use khetraah_api::{build_router, AppState};
use khetraah_contracts::dto::{
    BookingActionRequest, BookingActionResponse, ConfirmQuoteRequest, ConfirmQuoteResponse,
    ConsentResponse, CreateConsentRequest, FinanceReferralRequest, FinanceReferralResponse,
    InboundEventAck, InboundEventRequest, PlanSummaryResponse, QuoteLineDto, SeedEvaluateRequest,
    SeedEvaluateResponse, SoilEvaluateRequest, SoilEvaluateResponse, WarehouseEvaluateRequest,
    WarehouseEvaluateResponse,
};
use khetraah_contracts::{
    acre_to_ha_exact, acre_to_ha_numeric_18_6, BreakdownReportedPayload, Clock, DomainError,
    ErrorCode, GoldenScenarioFixture, InjectedClock, ProblemDetails, RuntimeEnvironment,
};
use khetraah_domain::{validate_quote_totals, MachineClaimState};
use khetraah_storage::capacity::{create_machine_claim_in_tx, release_labour_allocations_in_tx};
use khetraah_storage::{connect_pool, run_migrations};
use khetraah_worker::WorkerEngine;
use rust_decimal::Decimal;
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use tower::ServiceExt;
use uuid::Uuid;

fn test_database_url() -> String {
    std::env::var("TEST_DATABASE_URL")
        .or_else(|_| std::env::var("DATABASE_URL"))
        .unwrap_or_else(|_| "postgres://khetraah:khetraah@localhost:5432/khetraah_test".to_string())
}

fn load_kr001_fixture() -> GoldenScenarioFixture {
    let raw =
        include_str!("../../../tests/fixtures/synthetic/KhetRaah_Golden_Scenario_KR-001.json");

    // Guardrail: Production environment MUST refuse sandbox_only fixtures.
    let prod_err = GoldenScenarioFixture::load_from_str(raw, RuntimeEnvironment::Production)
        .expect_err("production must refuse sandbox_only fixture");
    assert!(matches!(prod_err, DomainError::SandboxRefusedInProd(_)));

    GoldenScenarioFixture::load_from_str(raw, RuntimeEnvironment::Test)
        .expect("load KR-GOLDEN-001 fixture in test env")
}

async fn send_json(
    app: &axum::Router,
    method: Method,
    uri: &str,
    idem_key: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(key) = idem_key {
        builder = builder.header("Idempotency-Key", key);
    }
    let req = if let Some(json_body) = body {
        builder
            .header(CONTENT_TYPE, "application/json")
            .body(Body::from(serde_json::to_vec(&json_body).unwrap()))
            .unwrap()
    } else {
        builder.body(Body::empty()).unwrap()
    };

    let resp = app.clone().oneshot(req).await.expect("oneshot request");
    let status = resp.status();
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .expect("read body");
    let val: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, val)
}

struct SeededScenario {
    farmer_id: Uuid,
    plan_id: Uuid,
    quote_ids: HashMap<String, Uuid>,
    quote_terms: HashMap<String, (i32, String, i64)>,
    crew_id: Uuid,
    equipment_ids: HashMap<String, Uuid>,
    provider_ids: HashMap<String, Uuid>,
}

async fn seed_kr001_into_db(
    pool: &PgPool,
    fixture: &GoldenScenarioFixture,
    now: DateTime<Utc>,
) -> SeededScenario {
    let ns = Uuid::now_v7();
    let farmer_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO accounts (id, external_key, status, locale, display_name) VALUES ($1, $2, 'ACTIVE', 'mr-IN', 'Synthetic Farmer A')",
    )
    .bind(farmer_id)
    .bind(format!("{}_{}", fixture.farm.operator, ns))
    .execute(pool)
    .await
    .unwrap();

    let farm_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO farms (id, external_key, owner_account_id, operator_account_id, location_precision) VALUES ($1, $2, $3, $3, $4)",
    )
    .bind(farm_id)
    .bind(format!("{}_{}", fixture.farm.id, ns))
    .bind(farmer_id)
    .bind(&fixture.farm.location_precision)
    .execute(pool)
    .await
    .unwrap();

    // Validate exact and NUMERIC(18,6) unit conversions against fixture.
    let area_orig = Decimal::from_str(&fixture.farm.plot.area_original.value).unwrap();
    let area_ha_exact = acre_to_ha_exact(area_orig).unwrap();
    assert_eq!(area_ha_exact.to_string(), fixture.farm.plot.area_ha);
    let area_ha_6 = acre_to_ha_numeric_18_6(area_orig).unwrap();

    let plot_id = Uuid::now_v7();
    sqlx::query(
        r#"
        INSERT INTO plots (
            id, external_key, farm_id, label, area_original_value, area_original_unit,
            area_ha, area_ha_exact, conversion_version, location_precision
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'v1', $9)
        "#,
    )
    .bind(plot_id)
    .bind(format!("{}_{}", fixture.farm.plot.id, ns))
    .bind(farm_id)
    .bind(&fixture.farm.plot.label)
    .bind(area_orig)
    .bind(&fixture.farm.plot.area_original.unit)
    .bind(area_ha_6)
    .bind(area_ha_exact.to_string())
    .bind(&fixture.farm.location_precision)
    .execute(pool)
    .await
    .unwrap();

    let season_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO seasons (id, farm_id, plot_id, season_code, crop_declared, budget_paise) VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(season_id)
    .bind(farm_id)
    .bind(plot_id)
    .bind(&fixture.farm.season)
    .bind(&fixture.farm.crop_declared)
    .bind(fixture.farm.budget_paise)
    .execute(pool)
    .await
    .unwrap();

    let plan_id = Uuid::now_v7();
    sqlx::query(
        r#"
        INSERT INTO work_plans (
            id, external_key, farm_id, plot_id, season_id, operator_account_id,
            status, current_revision_number, budget_paise
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'VALIDATED', 1, $7)
        "#,
    )
    .bind(plan_id)
    .bind(format!("plan_{ns}"))
    .bind(farm_id)
    .bind(plot_id)
    .bind(season_id)
    .bind(farmer_id)
    .bind(fixture.farm.budget_paise)
    .execute(pool)
    .await
    .unwrap();

    let mut task_ids = HashMap::new();
    for t in &fixture.tasks {
        let tid = Uuid::now_v7();
        let initial_state = if t.skill == "SOIL" {
            "REVIEW_PENDING"
        } else {
            "AWAITING_FARMER"
        };
        let initial_risk = if t.skill == "SOIL" {
            "SOURCE_UNCERTAIN"
        } else {
            "NONE"
        };
        sqlx::query(
            r#"
            INSERT INTO tasks (
                id, work_plan_id, external_key, skill, operation, state, risk_overlay,
                desired_start, desired_end, latest_finish, duration_minutes, worker_count, must_precede
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
            "#,
        )
        .bind(tid)
        .bind(plan_id)
        .bind(&t.id)
        .bind(&t.skill)
        .bind(&t.operation)
        .bind(initial_state)
        .bind(initial_risk)
        .bind(t.desired_start)
        .bind(t.desired_end)
        .bind(t.latest_finish)
        .bind(t.duration_minutes)
        .bind(t.worker_count)
        .bind(&t.must_precede)
        .execute(pool)
        .await
        .unwrap();
        task_ids.insert(t.id.clone(), tid);
    }

    for dep in &fixture.dependencies {
        sqlx::query(
            r#"
            INSERT INTO task_dependencies (
                id, work_plan_id, predecessor_task_id, successor_task_id, kind, source
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            "#,
        )
        .bind(Uuid::now_v7())
        .bind(plan_id)
        .bind(task_ids[&dep.predecessor])
        .bind(task_ids[&dep.successor])
        .bind(&dep.kind)
        .bind(&dep.source)
        .execute(pool)
        .await
        .unwrap();
    }

    let mut provider_ids = HashMap::new();
    let mut equipment_ids = HashMap::new();
    let mut crew_id = Uuid::nil();

    for p in &fixture.providers {
        let pid = Uuid::now_v7();
        sqlx::query(
            "INSERT INTO providers (id, external_key, service_category, verification_status) VALUES ($1, $2, $3, $4)",
        )
        .bind(pid)
        .bind(format!("{}_{}", p.id, ns))
        .bind(&p.service)
        .bind(&p.status)
        .execute(pool)
        .await
        .unwrap();
        provider_ids.insert(p.id.clone(), pid);

        if let Some(asset) = &p.asset {
            let eq_id = Uuid::now_v7();
            sqlx::query(
                "INSERT INTO equipment (id, provider_id, external_key, operation, status) VALUES ($1, $2, $3, 'ROTAVATOR', 'ACTIVE')",
            )
            .bind(eq_id)
            .bind(pid)
            .bind(format!("{asset}_{ns}"))
            .execute(pool)
            .await
            .unwrap();
            equipment_ids.insert(p.id.clone(), eq_id);
        }

        if let Some(cap) = p.capacity {
            crew_id = Uuid::now_v7();
            sqlx::query(
                "INSERT INTO crews (id, provider_id, external_key, name, default_capacity, status) VALUES ($1, $2, $3, 'Synthetic Crew A', $4, 'ACTIVE')",
            )
            .bind(crew_id)
            .bind(pid)
            .bind(format!("{}_{}", p.id, ns))
            .bind(cap)
            .execute(pool)
            .await
            .unwrap();

            // Create canonical shift slot covering the labour task window.
            let shift_start: DateTime<Utc> = "2027-01-02T02:30:00Z".parse().unwrap();
            let shift_end: DateTime<Utc> = "2027-01-02T10:30:00Z".parse().unwrap();
            sqlx::query(
                r#"
                INSERT INTO crew_capacity_slots (slot_id, crew_id, shift_start, shift_end, capacity, reserved)
                VALUES ($1, $2, $3, $4, $5, 0)
                "#,
            )
            .bind(Uuid::now_v7())
            .bind(crew_id)
            .bind(shift_start)
            .bind(shift_end)
            .bind(cap)
            .execute(pool)
            .await
            .unwrap();
        }
    }

    let mut quote_ids = HashMap::new();
    let mut quote_terms = HashMap::new();

    for q in &fixture.quotes {
        let qid = Uuid::now_v7();
        let is_labour = q.provider == "crew_a";
        let task_id = if is_labour {
            task_ids["task_labour"]
        } else {
            task_ids["task_machine"]
        };
        let provider_id = provider_ids[&q.provider];
        let eq_id = equipment_ids.get(&q.provider).copied();
        let cid = if is_labour { Some(crew_id) } else { None };
        let worker_count = if is_labour { Some(4) } else { None };
        let price_type = q.price_type.as_deref().unwrap_or("ESTIMATE");
        let total_paise = q.total_paise.unwrap_or(250_000);
        let terms_hash = format!("terms_hash_{}", q.id);
        let scope_hash = format!("scope_hash_{}", q.id);

        if !q.lines.is_empty() {
            let line_dtos: Vec<QuoteLineDto> = q
                .lines
                .iter()
                .map(|l| QuoteLineDto {
                    kind: l.kind.clone(),
                    rate_paise: l.rate_paise,
                    quantity: l.quantity.as_deref().map(|s| Decimal::from_str(s).unwrap()),
                    basis: l.basis.clone(),
                    amount_paise: l.amount_paise,
                })
                .collect();
            validate_quote_totals(&line_dtos, total_paise)
                .expect("fixture quote lines must match total_paise");
        }

        let expires_at = if q.id == "quote_machine_b" {
            fixture.clock.replacement_offer_expiry
        } else {
            now + Duration::days(3)
        };

        sqlx::query(
            r#"
            INSERT INTO quotes (
                id, external_key, work_plan_id, task_id, provider_id, equipment_id, crew_id,
                revision, state, price_type, window_start, window_end, worker_count,
                total_paise, currency, terms_version, terms_hash, scope_hash, expires_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'OFFERED', $9, $10, $11, $12, $13, 'INR', 'terms-v1', $14, $15, $16)
            "#,
        )
        .bind(qid)
        .bind(format!("{}_{}", q.id, ns))
        .bind(plan_id)
        .bind(task_id)
        .bind(provider_id)
        .bind(eq_id)
        .bind(cid)
        .bind(q.revision)
        .bind(price_type)
        .bind(q.start)
        .bind(q.end)
        .bind(worker_count)
        .bind(total_paise)
        .bind(&terms_hash)
        .bind(&scope_hash)
        .bind(expires_at)
        .execute(pool)
        .await
        .unwrap();

        for (idx, l) in q.lines.iter().enumerate() {
            let qty = l.quantity.as_deref().map(|s| Decimal::from_str(s).unwrap());
            sqlx::query(
                r#"
                INSERT INTO quote_lines (id, quote_id, line_order, kind, rate_paise, quantity, basis, amount_paise)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                "#,
            )
            .bind(Uuid::now_v7())
            .bind(qid)
            .bind(idx as i32)
            .bind(&l.kind)
            .bind(l.rate_paise)
            .bind(qty)
            .bind(&l.basis)
            .bind(l.amount_paise)
            .execute(pool)
            .await
            .unwrap();
        }

        quote_ids.insert(q.id.clone(), qid);
        quote_terms.insert(q.id.clone(), (q.revision, terms_hash, total_paise));
    }

    SeededScenario {
        farmer_id,
        plan_id,
        quote_ids,
        quote_terms,
        crew_id,
        equipment_ids,
        provider_ids,
    }
}

#[tokio::test]
async fn kr_golden_001_all_nine_assertions() {
    let _guard = worker_clock_lock().lock().await;
    let fixture = load_kr001_fixture();
    assert_eq!(fixture.fixture_id, "KR-GOLDEN-001");
    assert_eq!(fixture.assertions.len(), 9);

    let pool = connect_pool(&test_database_url())
        .await
        .expect("connect test postgres");
    run_migrations(&pool).await.expect("run migrations");

    let clock = Arc::new(InjectedClock::new(fixture.clock.start));
    let dispatcher = Arc::new(RecordingOutboxDispatcher::new(RuntimeEnvironment::Test).unwrap());
    let worker = WorkerEngine::new(pool.clone(), clock.clone(), dispatcher.clone());
    let app = build_router(AppState {
        pool: pool.clone(),
        clock: clock.clone(),
    });

    let seeded = seed_kr001_into_db(&pool, &fixture, clock.now()).await;

    // -------------------------------------------------------------------------
    // Assertion 1: validate_drafts
    // Expect: task_count=3, forecast_paise=464000, orders_created=0
    // -------------------------------------------------------------------------
    let (status, plan_json) = send_json(
        &app,
        Method::GET,
        &format!("/api/v1/plans/{}", seeded.plan_id),
        None,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let plan: PlanSummaryResponse = serde_json::from_value(plan_json).unwrap();
    let order_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM bookings WHERE work_plan_id = $1")
            .bind(seeded.plan_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(plan.tasks.len(), 3);
    assert_eq!(plan.cost.forecast_paise, 464_000);
    assert_eq!(order_count, 0);

    // Grant farmer consent for confirming quotes.
    let (status, consent_val) = send_json(
        &app,
        Method::POST,
        "/api/v1/consents",
        None,
        Some(
            serde_json::to_value(CreateConsentRequest {
                subject_account_id: seeded.farmer_id,
                actor_account_id: seeded.farmer_id,
                purpose: "BOOKING_CONFIRMATION".to_string(),
                recipient_ref: "khetraah_marketplace".to_string(),
                field_scope: vec!["plot".to_string(), "window".to_string()],
                policy_version: "v2.0".to_string(),
                locale: "mr-IN".to_string(),
                expires_at: Some(clock.now() + Duration::days(30)),
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let consent: ConsentResponse = serde_json::from_value(consent_val).unwrap();

    // -------------------------------------------------------------------------
    // Assertion 2: farmer_confirms_machine_and_labour_then_providers_accept
    // Expect: machine=CONFIRMED, labour=CONFIRMED, committed_paise=464000, actual_paid_paise=0
    // -------------------------------------------------------------------------
    let (rev_ma, hash_ma, total_ma) = seeded.quote_terms["quote_machine_a"].clone();
    let (status, resp_ma) = send_json(
        &app,
        Method::POST,
        &format!(
            "/api/v1/quotes/{}/confirm",
            seeded.quote_ids["quote_machine_a"]
        ),
        Some("kr001-confirm-machine-a"),
        Some(
            serde_json::to_value(ConfirmQuoteRequest {
                actor_account_id: seeded.farmer_id,
                expected_revision: rev_ma,
                terms_hash: hash_ma,
                acknowledged_total_paise: total_ma,
                plan_revision: 1,
                confirm_scope: "MACHINE_JOB".to_string(),
                consent_id: consent.consent_id,
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let booking_ma: ConfirmQuoteResponse = serde_json::from_value(resp_ma).unwrap();
    assert_eq!(booking_ma.status, "AWAITING_PROVIDER");
    assert!(!booking_ma.provider_confirmed);

    let (rev_la, hash_la, total_la) = seeded.quote_terms["quote_labour_a"].clone();
    let (status, resp_la) = send_json(
        &app,
        Method::POST,
        &format!(
            "/api/v1/quotes/{}/confirm",
            seeded.quote_ids["quote_labour_a"]
        ),
        Some("kr001-confirm-labour-a"),
        Some(
            serde_json::to_value(ConfirmQuoteRequest {
                actor_account_id: seeded.farmer_id,
                expected_revision: rev_la,
                terms_hash: hash_la,
                acknowledged_total_paise: total_la,
                plan_revision: 1,
                confirm_scope: "LABOUR_JOB".to_string(),
                consent_id: consent.consent_id,
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let booking_la: ConfirmQuoteResponse = serde_json::from_value(resp_la).unwrap();
    assert_eq!(booking_la.status, "AWAITING_PROVIDER");

    // Providers accept independently.
    let (status, acc_ma) = send_json(
        &app,
        Method::POST,
        &format!("/api/v1/bookings/{}/accept", booking_ma.booking_id),
        None,
        Some(
            serde_json::to_value(BookingActionRequest {
                actor_ref: "provider_a".to_string(),
                expected_version: 1,
                reason: None,
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let acc_ma: BookingActionResponse = serde_json::from_value(acc_ma).unwrap();
    assert_eq!(acc_ma.status, "CONFIRMED");

    let (status, acc_la) = send_json(
        &app,
        Method::POST,
        &format!("/api/v1/bookings/{}/accept", booking_la.booking_id),
        None,
        Some(
            serde_json::to_value(BookingActionRequest {
                actor_ref: "crew_a".to_string(),
                expected_version: 1,
                reason: None,
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let acc_la: BookingActionResponse = serde_json::from_value(acc_la).unwrap();
    assert_eq!(acc_la.status, "CONFIRMED");

    let (_, plan_after_accept) = send_json(
        &app,
        Method::GET,
        &format!("/api/v1/plans/{}", seeded.plan_id),
        None,
        None,
    )
    .await;
    let plan2: PlanSummaryResponse = serde_json::from_value(plan_after_accept).unwrap();
    let t_machine = plan2
        .tasks
        .iter()
        .find(|t| t.external_key == "task_machine")
        .unwrap();
    let t_labour = plan2
        .tasks
        .iter()
        .find(|t| t.external_key == "task_labour")
        .unwrap();
    assert_eq!(t_machine.state, "CONFIRMED");
    assert_eq!(t_labour.state, "CONFIRMED");
    assert_eq!(plan2.cost.committed_paise, 464_000);
    assert_eq!(plan2.cost.actual_paid_paise, 0);

    // -------------------------------------------------------------------------
    // Assertion 3: provider_a_breakdown
    // Clock -> 2026-12-31T11:30:00Z, inject provider.breakdown_reported via inbound event + worker.
    // Expect: machine=CANCELLED, labour=CONFIRMED, labour_risk=PREDECESSOR_RISK,
    //         quote_b_delta_paise=30000, proposed_forecast_paise=494000,
    //         committed_paise=224000, new_order_count=0
    // -------------------------------------------------------------------------
    clock.set(fixture.clock.breakdown);
    let orders_before_breakdown: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM bookings WHERE work_plan_id = $1")
            .bind(seeded.plan_id)
            .fetch_one(&pool)
            .await
            .unwrap();

    let breakdown_ext_id = format!("evt_breakdown_{}", Uuid::now_v7());
    let breakdown_payload = serde_json::to_value(BreakdownReportedPayload {
        booking_id: booking_ma.booking_id,
        work_plan_id: seeded.plan_id,
        reason: "MECHANICAL_FAILURE".to_string(),
        future_slot_released: true,
    })
    .unwrap();

    let (status, ack1) = send_json(
        &app,
        Method::POST,
        "/api/v1/inbound-events",
        None,
        Some(
            serde_json::to_value(InboundEventRequest {
                provider: "provider_a".to_string(),
                external_id: breakdown_ext_id.clone(),
                event_type: "provider.breakdown_reported".to_string(),
                payload: breakdown_payload.clone(),
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let ack1: InboundEventAck = serde_json::from_value(ack1).unwrap();
    assert!(!ack1.deduplicated);

    // Identical callback replay -> deduplicated.
    let (status, ack_dup) = send_json(
        &app,
        Method::POST,
        "/api/v1/inbound-events",
        None,
        Some(
            serde_json::to_value(InboundEventRequest {
                provider: "provider_a".to_string(),
                external_id: breakdown_ext_id,
                event_type: "provider.breakdown_reported".to_string(),
                payload: breakdown_payload,
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let ack_dup: InboundEventAck = serde_json::from_value(ack_dup).unwrap();
    assert!(ack_dup.deduplicated);

    // Run worker tick: processes breakdown event and dispatches outbox events.
    let tick = worker.tick().await.expect("worker tick");
    assert_eq!(tick.inbound_processed, 1);
    assert!(tick.outbox_dispatched >= 1);

    let (_, plan_after_breakdown) = send_json(
        &app,
        Method::GET,
        &format!("/api/v1/plans/{}", seeded.plan_id),
        None,
        None,
    )
    .await;
    let plan3: PlanSummaryResponse = serde_json::from_value(plan_after_breakdown).unwrap();
    let t_machine3 = plan3
        .tasks
        .iter()
        .find(|t| t.external_key == "task_machine")
        .unwrap();
    let t_labour3 = plan3
        .tasks
        .iter()
        .find(|t| t.external_key == "task_labour")
        .unwrap();
    assert_eq!(t_machine3.state, "CANCELLED");
    assert_eq!(t_labour3.state, "CONFIRMED");
    assert_eq!(t_labour3.risk, "PREDECESSOR_RISK");
    assert_eq!(t_machine3.quote_delta_paise, Some(30_000));
    assert_eq!(plan3.cost.forecast_paise, 494_000);
    assert_eq!(plan3.cost.committed_paise, 224_000);
    let proposed = plan3.proposed_revision.expect("proposed revision exists");
    assert!(proposed.requires_explicit_confirmation);
    assert_eq!(proposed.forecast_paise, 494_000);

    let orders_after_breakdown: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM bookings WHERE work_plan_id = $1")
            .bind(seeded.plan_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(orders_after_breakdown - orders_before_breakdown, 0);

    // -------------------------------------------------------------------------
    // Assertion 4: farmer_confirm_b
    // Expect: machine=AWAITING_PROVIDER, labour=CONFIRMED, provider_confirmed=false
    // -------------------------------------------------------------------------
    let (rev_mb, hash_mb, total_mb) = seeded.quote_terms["quote_machine_b"].clone();
    let confirm_b_req = ConfirmQuoteRequest {
        actor_account_id: seeded.farmer_id,
        expected_revision: rev_mb,
        terms_hash: hash_mb,
        acknowledged_total_paise: total_mb,
        plan_revision: plan3.revision,
        confirm_scope: "MACHINE_JOB".to_string(),
        consent_id: consent.consent_id,
    };

    let (status, resp_mb_val) = send_json(
        &app,
        Method::POST,
        &format!(
            "/api/v1/quotes/{}/confirm",
            seeded.quote_ids["quote_machine_b"]
        ),
        Some("kr001-confirm-machine-b"),
        Some(serde_json::to_value(&confirm_b_req).unwrap()),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let booking_mb: ConfirmQuoteResponse = serde_json::from_value(resp_mb_val).unwrap();
    assert_eq!(booking_mb.status, "AWAITING_PROVIDER");
    assert!(!booking_mb.provider_confirmed);

    let (_, plan_after_b) = send_json(
        &app,
        Method::GET,
        &format!("/api/v1/plans/{}", seeded.plan_id),
        None,
        None,
    )
    .await;
    let plan4: PlanSummaryResponse = serde_json::from_value(plan_after_b).unwrap();
    assert_eq!(
        plan4
            .tasks
            .iter()
            .find(|t| t.external_key == "task_machine")
            .unwrap()
            .state,
        "AWAITING_PROVIDER"
    );
    assert_eq!(
        plan4
            .tasks
            .iter()
            .find(|t| t.external_key == "task_labour")
            .unwrap()
            .state,
        "CONFIRMED"
    );

    // -------------------------------------------------------------------------
    // Assertion 5: repeat_same_confirm_key
    // Expect: new_order_count=0, same_response=true; changed payload -> 409 IDEMPOTENCY_KEY_REUSED
    // -------------------------------------------------------------------------
    let orders_before_replay: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM bookings WHERE work_plan_id = $1")
            .bind(seeded.plan_id)
            .fetch_one(&pool)
            .await
            .unwrap();

    let (status_replay, resp_replay_val) = send_json(
        &app,
        Method::POST,
        &format!(
            "/api/v1/quotes/{}/confirm",
            seeded.quote_ids["quote_machine_b"]
        ),
        Some("kr001-confirm-machine-b"),
        Some(serde_json::to_value(&confirm_b_req).unwrap()),
    )
    .await;
    assert_eq!(status_replay, StatusCode::CREATED);
    let booking_mb_replay: ConfirmQuoteResponse = serde_json::from_value(resp_replay_val).unwrap();
    assert_eq!(booking_mb_replay, booking_mb);

    let orders_after_replay: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM bookings WHERE work_plan_id = $1")
            .bind(seeded.plan_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(orders_after_replay - orders_before_replay, 0);

    // Mutated payload with same Idempotency-Key -> HTTP 409 IDEMPOTENCY_KEY_REUSED.
    let mut tampered_req = confirm_b_req.clone();
    tampered_req.acknowledged_total_paise += 100;
    let (status_tampered, err_val) = send_json(
        &app,
        Method::POST,
        &format!(
            "/api/v1/quotes/{}/confirm",
            seeded.quote_ids["quote_machine_b"]
        ),
        Some("kr001-confirm-machine-b"),
        Some(serde_json::to_value(&tampered_req).unwrap()),
    )
    .await;
    assert_eq!(status_tampered, StatusCode::CONFLICT);
    let problem: ProblemDetails = serde_json::from_value(err_val).unwrap();
    assert_eq!(problem.code, ErrorCode::IdempotencyKeyReused);

    // -------------------------------------------------------------------------
    // Assertion 6: provider_b_accepts
    // Expect: machine=CONFIRMED, labour_risk=NONE, committed_paise=494000
    // -------------------------------------------------------------------------
    let (status, acc_mb) = send_json(
        &app,
        Method::POST,
        &format!("/api/v1/bookings/{}/accept", booking_mb.booking_id),
        None,
        Some(
            serde_json::to_value(BookingActionRequest {
                actor_ref: "provider_b".to_string(),
                expected_version: 1,
                reason: None,
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let acc_mb: BookingActionResponse = serde_json::from_value(acc_mb).unwrap();
    assert_eq!(acc_mb.status, "CONFIRMED");

    let (_, plan_final_val) = send_json(
        &app,
        Method::GET,
        &format!("/api/v1/plans/{}", seeded.plan_id),
        None,
        None,
    )
    .await;
    let plan6: PlanSummaryResponse = serde_json::from_value(plan_final_val).unwrap();
    let t_machine6 = plan6
        .tasks
        .iter()
        .find(|t| t.external_key == "task_machine")
        .unwrap();
    let t_labour6 = plan6
        .tasks
        .iter()
        .find(|t| t.external_key == "task_labour")
        .unwrap();
    assert_eq!(t_machine6.state, "CONFIRMED");
    assert_eq!(t_labour6.risk, "NONE");
    assert_eq!(plan6.cost.committed_paise, 494_000);

    // -------------------------------------------------------------------------
    // Assertion 7: source_outage_bad_unit
    // Expect: seed=SOURCE_UNAVAILABLE, soil=NEEDS_CORRECTION, dose_released=false,
    //         seed_genuine_claim=false (+ storage 20 quintal -> 2000 kg, INQUIRY_ONLY)
    // -------------------------------------------------------------------------
    let (status, soil_val) = send_json(
        &app,
        Method::POST,
        "/api/v1/soil/evaluate",
        None,
        Some(
            serde_json::to_value(SoilEvaluateRequest {
                sample_plot: fixture.evidence.soil.sample_plot.clone(),
                crop_declared: fixture.evidence.soil.crop_declared.clone(),
                nitrogen_qualifier: fixture.evidence.soil.nitrogen_qualifier.clone(),
                phosphorus_literal: fixture.evidence.soil.phosphorus_literal.clone(),
                phosphorus_unit: fixture.evidence.soil.phosphorus_unit.clone(),
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let soil: SoilEvaluateResponse = serde_json::from_value(soil_val).unwrap();
    assert_eq!(soil.state, "NEEDS_CORRECTION");
    assert!(!soil.dose_released);
    assert!(soil.recommendation_dose.is_none());

    let (status, seed_val) = send_json(
        &app,
        Method::POST,
        "/api/v1/seed/evaluate",
        None,
        Some(
            serde_json::to_value(SeedEvaluateRequest {
                lot_label: fixture.evidence.seed.lot_label.clone(),
                declared_germination_percent: fixture.evidence.seed.declared_germination_percent,
                authorized_source_mode: fixture.evidence.seed.authorized_source_mode.clone(),
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let seed: SeedEvaluateResponse = serde_json::from_value(seed_val).unwrap();
    assert_eq!(seed.state, "SOURCE_UNAVAILABLE");
    assert!(!seed.seed_genuine_claim);
    assert_eq!(seed.physical_authenticity, "NOT_ESTABLISHED");

    let (status, wh_val) = send_json(
        &app,
        Method::POST,
        "/api/v1/warehouses/evaluate",
        None,
        Some(
            serde_json::to_value(WarehouseEvaluateRequest {
                declared_value: Decimal::from_str(
                    &fixture.evidence.storage.declared_quantity.value,
                )
                .unwrap(),
                declared_unit: fixture.evidence.storage.declared_quantity.unit.clone(),
                capacity_freshness: fixture.evidence.storage.capacity.clone(),
                official_receipt: fixture.evidence.storage.official_receipt.clone(),
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let wh: WarehouseEvaluateResponse = serde_json::from_value(wh_val).unwrap();
    assert_eq!(
        wh.normalized_kg.to_string(),
        fixture.evidence.storage.normalized_kg
    );
    assert_eq!(wh.action, "INQUIRY_ONLY");

    // -------------------------------------------------------------------------
    // Assertion 8: invalid_receipt_or_unapproved_partner
    // Expect: outbound_referrals=0, finance_claim=null
    // -------------------------------------------------------------------------
    let (status, fin_val) = send_json(
        &app,
        Method::POST,
        "/api/v1/referrals",
        None,
        Some(
            serde_json::to_value(FinanceReferralRequest {
                regulated_partner_approved: fixture.evidence.finance.regulated_partner_approved,
                verified_receipt: fixture.evidence.finance.verified_receipt,
                has_valid_consent: false,
                has_kfs_and_offer: !fixture.evidence.finance.actual_offers.is_empty(),
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let fin: FinanceReferralResponse = serde_json::from_value(fin_val).unwrap();
    assert_eq!(fin.action, "NO_OUTBOUND_REFERRAL");
    assert_eq!(fin.outbound_referrals, 0);
    assert!(fin.finance_claim.is_none());

    // -------------------------------------------------------------------------
    // Assertion 9: crew_concurrent_overlap
    // Capacity 6, concurrent 4 + 4 requests -> max_reserved <= 6, accepted_requests=1, conflict_http=409
    // -------------------------------------------------------------------------
    let race_slot_id = Uuid::now_v7();
    let race_start: DateTime<Utc> = "2027-01-05T02:30:00Z".parse().unwrap();
    let race_end: DateTime<Utc> = "2027-01-05T10:30:00Z".parse().unwrap();
    sqlx::query(
        r#"
        INSERT INTO crew_capacity_slots (slot_id, crew_id, shift_start, shift_end, capacity, reserved)
        VALUES ($1, $2, $3, $4, 6, 0)
        "#,
    )
    .bind(race_slot_id)
    .bind(seeded.crew_id)
    .bind(race_start)
    .bind(race_end)
    .execute(&pool)
    .await
    .unwrap();

    let mut race_quote_ids = Vec::new();
    for idx in 0..2 {
        let task_id = Uuid::now_v7();
        sqlx::query(
            r#"
            INSERT INTO tasks (id, work_plan_id, external_key, skill, operation, state, risk_overlay, worker_count)
            VALUES ($1, $2, $3, 'LABOUR', 'MANUAL_CLEANUP', 'AWAITING_FARMER', 'NONE', 4)
            "#,
        )
        .bind(task_id)
        .bind(seeded.plan_id)
        .bind(format!("race_labour_{idx}"))
        .execute(&pool)
        .await
        .unwrap();

        let qid = Uuid::now_v7();
        sqlx::query(
            r#"
            INSERT INTO quotes (
                id, external_key, work_plan_id, task_id, provider_id, crew_id,
                revision, state, price_type, window_start, window_end, worker_count,
                total_paise, currency, terms_version, terms_hash, scope_hash, expires_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, 1, 'OFFERED', 'FIXED', $7, $8, 4, 224000, 'INR', 'v1', 'race_terms', 'race_scope', $9)
            "#,
        )
        .bind(qid)
        .bind(format!("race_quote_{idx}_{qid}"))
        .bind(seeded.plan_id)
        .bind(task_id)
        .bind(seeded.provider_ids["crew_a"])
        .bind(seeded.crew_id)
        .bind(race_start)
        .bind(race_end)
        .bind(clock.now() + Duration::days(3))
        .execute(&pool)
        .await
        .unwrap();
        race_quote_ids.push(qid);
    }

    let req1 = ConfirmQuoteRequest {
        actor_account_id: seeded.farmer_id,
        expected_revision: 1,
        terms_hash: "race_terms".to_string(),
        acknowledged_total_paise: 224_000,
        plan_revision: 1,
        confirm_scope: "LABOUR_RACE_1".to_string(),
        consent_id: consent.consent_id,
    };
    let req2 = ConfirmQuoteRequest {
        actor_account_id: seeded.farmer_id,
        expected_revision: 1,
        terms_hash: "race_terms".to_string(),
        acknowledged_total_paise: 224_000,
        plan_revision: 1,
        confirm_scope: "LABOUR_RACE_2".to_string(),
        consent_id: consent.consent_id,
    };

    let race_uri_0 = format!("/api/v1/quotes/{}/confirm", race_quote_ids[0]);
    let race_uri_1 = format!("/api/v1/quotes/{}/confirm", race_quote_ids[1]);

    let (res1, res2) = tokio::join!(
        send_json(
            &app,
            Method::POST,
            &race_uri_0,
            Some("race-key-1"),
            Some(serde_json::to_value(&req1).unwrap()),
        ),
        send_json(
            &app,
            Method::POST,
            &race_uri_1,
            Some("race-key-2"),
            Some(serde_json::to_value(&req2).unwrap()),
        ),
    );

    let statuses = [res1.0, res2.0];
    let accepted_count = statuses
        .iter()
        .filter(|&&s| s == StatusCode::CREATED)
        .count();
    let conflict_count = statuses
        .iter()
        .filter(|&&s| s == StatusCode::CONFLICT)
        .count();
    assert_eq!(
        accepted_count, 1,
        "exactly one 4-worker request must succeed"
    );
    assert_eq!(
        conflict_count, 1,
        "competing 4-worker request must fail with 409"
    );

    let conflict_body = if res1.0 == StatusCode::CONFLICT {
        res1.1
    } else {
        res2.1
    };
    let conflict_problem: ProblemDetails = serde_json::from_value(conflict_body).unwrap();
    assert_eq!(conflict_problem.code, ErrorCode::SlotConflict);

    let reserved_after_race: i32 =
        sqlx::query_scalar("SELECT reserved FROM crew_capacity_slots WHERE slot_id = $1")
            .bind(race_slot_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(reserved_after_race <= 6);
    assert_eq!(reserved_after_race, 4);

    // Silence unused field warning while confirming equipment map was populated.
    assert!(seeded.equipment_ids.contains_key("provider_a"));
}

#[tokio::test]
async fn machine_claim_btree_gist_overlap_maps_23p01_to_slot_conflict() {
    let pool = connect_pool(&test_database_url())
        .await
        .expect("connect test postgres");
    run_migrations(&pool).await.expect("run migrations");

    let ns = Uuid::now_v7();
    let provider_id = Uuid::now_v7();
    let machine_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO providers (id, external_key, service_category, verification_status) VALUES ($1, $2, 'MACHINE', 'VERIFIED_DEMO')",
    )
    .bind(provider_id)
    .bind(format!("prov_overlap_{ns}"))
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO equipment (id, provider_id, external_key, operation, status) VALUES ($1, $2, $3, 'ROTAVATOR', 'ACTIVE')",
    )
    .bind(machine_id)
    .bind(provider_id)
    .bind(format!("asset_overlap_{ns}"))
    .execute(&pool)
    .await
    .unwrap();

    let now: DateTime<Utc> = "2026-12-28T03:30:00Z".parse().unwrap();
    let start: DateTime<Utc> = "2027-01-10T04:00:00Z".parse().unwrap();
    let end: DateTime<Utc> = "2027-01-10T06:00:00Z".parse().unwrap();

    // Insert maintenance window on [04:00, 06:00).
    let mut tx1 = pool.begin().await.unwrap();
    create_machine_claim_in_tx(
        &mut tx1,
        machine_id,
        None,
        start,
        end,
        MachineClaimState::Maintenance,
        None,
        now,
    )
    .await
    .expect("maintenance window inserted");
    tx1.commit().await.unwrap();

    // Overlapping hold [05:00, 07:00) must fail with SQLSTATE 23P01 -> DomainError::SlotConflict (HTTP 409).
    let mut tx2 = pool.begin().await.unwrap();
    let err = create_machine_claim_in_tx(
        &mut tx2,
        machine_id,
        None,
        start + Duration::hours(1),
        end + Duration::hours(1),
        MachineClaimState::Held,
        Some(now + Duration::minutes(10)),
        now,
    )
    .await
    .expect_err("overlapping claim must be rejected by btree_gist");
    assert!(matches!(err, DomainError::SlotConflict(_)));
    assert_eq!(err.status_code(), StatusCode::CONFLICT);
    tx2.rollback().await.unwrap();

    // Touching half-open interval [06:00, 08:00) succeeds!
    let mut tx3 = pool.begin().await.unwrap();
    create_machine_claim_in_tx(
        &mut tx3,
        machine_id,
        None,
        end,
        end + Duration::hours(2),
        MachineClaimState::Held,
        Some(now + Duration::minutes(10)),
        now,
    )
    .await
    .expect("adjacent half-open interval must not overlap");
    tx3.commit().await.unwrap();
}

#[tokio::test]
async fn worker_hold_expiry_and_single_release_invariant() {
    let _guard = worker_clock_lock().lock().await;
    let fixture = load_kr001_fixture();
    let pool = connect_pool(&test_database_url())
        .await
        .expect("connect test postgres");
    run_migrations(&pool).await.expect("run migrations");

    let clock = Arc::new(InjectedClock::new(fixture.clock.start));
    let dispatcher = Arc::new(RecordingOutboxDispatcher::new(RuntimeEnvironment::Test).unwrap());
    let worker = WorkerEngine::new(pool.clone(), clock.clone(), dispatcher);
    let app = build_router(AppState {
        pool: pool.clone(),
        clock: clock.clone(),
    });

    let seeded = seed_kr001_into_db(&pool, &fixture, clock.now()).await;

    let (_, consent_val) = send_json(
        &app,
        Method::POST,
        "/api/v1/consents",
        None,
        Some(
            serde_json::to_value(CreateConsentRequest {
                subject_account_id: seeded.farmer_id,
                actor_account_id: seeded.farmer_id,
                purpose: "BOOKING_CONFIRMATION".to_string(),
                recipient_ref: "khetraah_marketplace".to_string(),
                field_scope: vec!["plot".to_string()],
                policy_version: "v2.0".to_string(),
                locale: "mr-IN".to_string(),
                expires_at: None,
            })
            .unwrap(),
        ),
    )
    .await;
    let consent: ConsentResponse = serde_json::from_value(consent_val).unwrap();

    // Confirm labour quote (reserves 4 of 6 workers).
    let (rev_la, hash_la, total_la) = seeded.quote_terms["quote_labour_a"].clone();
    let (status, resp_la) = send_json(
        &app,
        Method::POST,
        &format!(
            "/api/v1/quotes/{}/confirm",
            seeded.quote_ids["quote_labour_a"]
        ),
        Some("expiry-test-labour"),
        Some(
            serde_json::to_value(ConfirmQuoteRequest {
                actor_account_id: seeded.farmer_id,
                expected_revision: rev_la,
                terms_hash: hash_la,
                acknowledged_total_paise: total_la,
                plan_revision: 1,
                confirm_scope: "LABOUR_JOB".to_string(),
                consent_id: consent.consent_id,
            })
            .unwrap(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let booking_la: ConfirmQuoteResponse = serde_json::from_value(resp_la).unwrap();

    // Advance clock past hold_expires_at (10 minutes) and run worker.
    clock.advance(Duration::minutes(15));
    let summary = worker.tick().await.expect("worker tick");
    assert!(summary.holds_expired >= 1);

    let row = sqlx::query("SELECT status FROM bookings WHERE id = $1")
        .bind(booking_la.booking_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    let booking_status: String = row.get("status");
    assert_eq!(booking_status, "EXPIRED");

    let reserved: i32 =
        sqlx::query_scalar("SELECT reserved FROM crew_capacity_slots WHERE crew_id = $1 LIMIT 1")
            .bind(seeded.crew_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(reserved, 0);

    // Calling release_labour_allocations_in_tx a second time must be a safe no-op (single-release).
    let mut tx = pool.begin().await.unwrap();
    let released_again =
        release_labour_allocations_in_tx(&mut tx, booking_la.booking_id, clock.now())
            .await
            .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(released_again, 0);

    // Ensure non-empty JSON sanity for unused import.
    let _ = json!({"ok": true});
}
