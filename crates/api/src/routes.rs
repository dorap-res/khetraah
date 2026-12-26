use crate::state::AppState;
use axum::extract::{Path as AxumPath, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{Duration, Utc};
use khetraah_adapters::channels::{ChannelAdapter, OutboundMessage, SafeResponse, SendPolicy};
use khetraah_contracts::{
    ChannelId, ConnectorId, ConnectorMode, LabourRequest, LabourResponse, MachineryRequest,
    MachineryResponse, PromotionRequest, ProvenanceEnvelope, SeedCheckRequest, SeedCheckResponse,
    ServiceVertical, SoilReviewRequest, SoilReviewResponse, WarehouseInquiryRequest,
    WarehouseInquiryResponse,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;
use uuid::Uuid;

pub fn build_router(state: AppState, web_dir: Option<&Path>) -> Router {
    let api = Router::new()
        .route("/api/v1/health", get(health))
        .route("/api/v1/capabilities", get(get_capabilities))
        .route("/api/v1/capabilities/promote", post(promote_capability))
        .route("/api/v1/workflows/machinery", post(workflow_machinery))
        .route("/api/v1/workflows/labour", post(workflow_labour))
        .route("/api/v1/workflows/soil", post(workflow_soil))
        .route("/api/v1/workflows/seed", post(workflow_seed))
        .route("/api/v1/workflows/warehouse", post(workflow_warehouse))
        .route("/api/v1/channels/telegram/webhook", post(telegram_webhook))
        .route("/api/v1/channels/notify", post(notify_channel))
        .route("/api/v1/fpo/tickets", get(list_tickets))
        .route("/api/v1/fpo/tickets/{id}/assign", post(assign_ticket))
        .route("/api/v1/fpo/tickets/{id}/resolve", post(resolve_ticket))
        .with_state(state);

    let router = if let Some(dir) = web_dir {
        if dir.exists() {
            api.fallback_service(ServeDir::new(dir))
        } else {
            api
        }
    } else {
        api
    };

    router.layer(CorsLayer::permissive())
}

async fn health(State(state): State<AppState>) -> impl IntoResponse {
    Json(serde_json::json!({
        "status": "ok",
        "service": "khetraah-api",
        "default_cluster": state.default_cluster,
        "external_outbound_calls_total": state.connectors.total_outbound_calls(),
        "whatsapp_outbound_calls": state.scheduler.whatsapp.outbound_call_count(),
        "arattai_outbound_calls": state.scheduler.arattai.outbound_call_count(),
        "timestamp": Utc::now()
    }))
}

async fn get_capabilities(State(state): State<AppState>) -> impl IntoResponse {
    let reg = state.registry.read().expect("registry lock");
    let clusters: Vec<_> = reg.list_clusters().into_iter().cloned().collect();
    Json(serde_json::json!({
        "clusters": clusters,
        "audit": {
            "connector_outbound_calls_total": state.connectors.total_outbound_calls(),
            "pwa_outbound_calls": state.scheduler.pwa.outbound_call_count(),
            "telegram_outbound_calls": state.scheduler.telegram.outbound_call_count(),
            "whatsapp_outbound_calls": state.scheduler.whatsapp.outbound_call_count(),
            "arattai_outbound_calls": state.scheduler.arattai.outbound_call_count()
        }
    }))
}

async fn promote_capability(
    State(state): State<AppState>,
    Json(req): Json<PromotionRequest>,
) -> impl IntoResponse {
    let mut reg = state.registry.write().expect("registry lock");
    match reg.apply_promotion(req, Utc::now()) {
        Ok(cluster) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "cluster": cluster })),
        ),
        Err(err) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(serde_json::json!({
                "ok": false,
                "error": err.to_string(),
                "fail_closed": true
            })),
        ),
    }
}

async fn workflow_machinery(
    State(state): State<AppState>,
    Json(req): Json<MachineryRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let mode = {
        let reg = state.registry.read().expect("registry lock");
        reg.connector_mode(&req.cluster_id, ConnectorId::FarmsChc)
    };
    let input = serde_json::json!({
        "operation": req.operation,
        "plot_area_literal": req.plot_area_literal,
        "desired_window": req.desired_window,
        "local_contracted_provider": req.local_contracted_provider
    });
    let exec = state
        .connectors
        .get(ConnectorId::FarmsChc)
        .execute(mode, &input, now);

    let mut provenance = exec.provenance;
    if mode == ConnectorMode::ManualFallback {
        let mut desk = state.fpo_desk.write().expect("fpo desk lock");
        let ticket = desk.create_ticket(
            &req.cluster_id,
            ServiceVertical::YantraMachinery,
            &req.farmer_id,
            req.channel,
            format!(
                "Yantra {} ({}) requested for {}",
                req.operation, req.plot_area_literal, req.desired_window
            ),
            provenance.clone(),
            now,
        );
        provenance.ticket_id = Some(ticket.id);
    }

    let routed = exec.details["routed_provider"]
        .as_str()
        .unwrap_or("FPO-verified manual referral")
        .to_string();

    (
        StatusCode::OK,
        Json(MachineryResponse {
            request_id: Uuid::new_v4(),
            booking_state: provenance.source_status.clone(),
            partner_confirmation_required: true,
            routed_provider: routed,
            provenance,
        }),
    )
}

async fn workflow_labour(
    State(state): State<AppState>,
    Json(req): Json<LabourRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let mode = {
        let reg = state.registry.read().expect("registry lock");
        reg.connector_mode(&req.cluster_id, ConnectorId::Psp)
    };
    let wage_total = i64::from(req.worker_count).saturating_mul(req.daily_wage_paise);

    let mut provenance = ProvenanceEnvelope {
        connector: ConnectorId::Psp,
        mode,
        source_status: "AWAITING_CREW_CONFIRMATION".to_string(),
        plain_language_status: format!(
            "Crew request for {} workers ({}) queued for local crew lead & FPO confirmation. Cash acknowledgement only while PSP is not connected.",
            req.worker_count, req.shift_window
        ),
        verified_badge: false,
        verification_label: "Not confirmed · crew lead acceptance required".to_string(),
        source_name: "Local FPO Crew Roster (Manual confirmation)".to_string(),
        freshness_timestamp: now,
        next_manual_action:
            "FPO coordinator will verify adult crew availability and wage terms before confirming."
                .to_string(),
        ticket_id: None,
    };

    let mut desk = state.fpo_desk.write().expect("fpo desk lock");
    let ticket = desk.create_ticket(
        &req.cluster_id,
        ServiceVertical::MazdoorLabour,
        &req.farmer_id,
        req.channel,
        format!(
            "Mazdoor {} ({} workers, {})",
            req.task, req.worker_count, req.shift_window
        ),
        provenance.clone(),
        now,
    );
    provenance.ticket_id = Some(ticket.id);

    (
        StatusCode::OK,
        Json(LabourResponse {
            request_id: Uuid::new_v4(),
            booking_state: "AWAITING_CREW_CONFIRMATION".to_string(),
            worker_count: req.worker_count,
            estimated_wage_total_paise: wage_total,
            partner_confirmation_required: true,
            provenance,
        }),
    )
}

async fn workflow_soil(
    State(state): State<AppState>,
    Json(req): Json<SoilReviewRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let mode = {
        let reg = state.registry.read().expect("registry lock");
        reg.connector_mode(&req.cluster_id, ConnectorId::SoilCard)
    };
    let input = serde_json::json!({
        "plot_label": req.plot_label,
        "crop_declared": req.crop_declared,
        "phosphorus_literal": req.phosphorus_literal,
        "phosphorus_unit": req.phosphorus_unit,
        "nitrogen_label": req.nitrogen_label
    });
    let exec = state
        .connectors
        .get(ConnectorId::SoilCard)
        .execute(mode, &input, now);

    let mut provenance = exec.provenance;
    if mode == ConnectorMode::ManualFallback {
        let mut desk = state.fpo_desk.write().expect("fpo desk lock");
        let ticket = desk.create_ticket(
            &req.cluster_id,
            ServiceVertical::MittiSoil,
            &req.farmer_id,
            req.channel,
            format!(
                "Mitti soil card review for {} ({}, P={} {:?})",
                req.plot_label, req.crop_declared, req.phosphorus_literal, req.phosphorus_unit
            ),
            provenance.clone(),
            now,
        );
        provenance.ticket_id = Some(ticket.id);
    }

    (
        StatusCode::OK,
        Json(SoilReviewResponse {
            request_id: Uuid::new_v4(),
            review_state: provenance.source_status.clone(),
            dosage_prescribed: false,
            preserved_phosphorus_literal: req.phosphorus_literal,
            preserved_phosphorus_unit: req.phosphorus_unit,
            provenance,
        }),
    )
}

async fn workflow_seed(
    State(state): State<AppState>,
    Json(req): Json<SeedCheckRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let mode = {
        let reg = state.registry.read().expect("registry lock");
        reg.connector_mode(&req.cluster_id, ConnectorId::SathiSeed)
    };
    let input = serde_json::json!({
        "lot_label": req.lot_label,
        "variety_label": req.variety_label,
        "raw_qr_payload": req.raw_qr_payload,
        "declared_germination_percent": req.declared_germination_percent
    });
    let exec = state
        .connectors
        .get(ConnectorId::SathiSeed)
        .execute(mode, &input, now);

    let mut provenance = exec.provenance;
    if mode == ConnectorMode::ManualFallback {
        let mut desk = state.fpo_desk.write().expect("fpo desk lock");
        let ticket = desk.create_ticket(
            &req.cluster_id,
            ServiceVertical::BeejSeed,
            &req.farmer_id,
            req.channel,
            format!(
                "Beej seed lot '{}' ({}) manual verification referral",
                req.lot_label, req.variety_label
            ),
            provenance.clone(),
            now,
        );
        provenance.ticket_id = Some(ticket.id);
    }

    (
        StatusCode::OK,
        Json(SeedCheckResponse {
            request_id: Uuid::new_v4(),
            seed_state: exec.details["seed_state"]
                .as_str()
                .unwrap_or("SOURCE_UNAVAILABLE")
                .to_string(),
            physical_authenticity: exec.details["physical_authenticity"]
                .as_str()
                .unwrap_or("NOT_ESTABLISHED")
                .to_string(),
            positive_verification_badge: exec.details["positive_verification_badge"]
                .as_bool()
                .unwrap_or(false),
            qr_treated_as_plain_data: exec.details["qr_treated_as_plain_data"]
                .as_bool()
                .unwrap_or(true),
            untrusted_payload_neutralized: exec.details["untrusted_payload_neutralized"]
                .as_bool()
                .unwrap_or(false),
            sanitized_qr_data: exec.details["sanitized_qr_data"]
                .as_str()
                .map(ToString::to_string),
            provenance,
        }),
    )
}

async fn workflow_warehouse(
    State(state): State<AppState>,
    Json(req): Json<WarehouseInquiryRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let (wdra_mode, lender_mode) = {
        let reg = state.registry.read().expect("registry lock");
        (
            reg.connector_mode(&req.cluster_id, ConnectorId::WdraWarehouse),
            reg.connector_mode(&req.cluster_id, ConnectorId::RegulatedLender),
        )
    };

    let input = serde_json::json!({
        "commodity": req.commodity,
        "declared_quantity_value": req.declared_quantity_value,
        "declared_quantity_unit": req.declared_quantity_unit,
        "storage_duration_days": req.storage_duration_days
    });
    let exec = state
        .connectors
        .get(ConnectorId::WdraWarehouse)
        .execute(wdra_mode, &input, now);

    let finance_status = if req.request_finance_referral {
        let fin_exec = state.connectors.get(ConnectorId::RegulatedLender).execute(
            lender_mode,
            &serde_json::json!({}),
            now,
        );
        fin_exec.provenance.source_status
    } else {
        "NOT_REQUESTED".to_string()
    };

    let mut provenance = exec.provenance;
    if wdra_mode == ConnectorMode::ManualFallback {
        let mut desk = state.fpo_desk.write().expect("fpo desk lock");
        let ticket = desk.create_ticket(
            &req.cluster_id,
            ServiceVertical::BhandarWarehouse,
            &req.farmer_id,
            req.channel,
            format!(
                "Bhandar storage inquiry: {} {} of {} ({} days)",
                req.declared_quantity_value,
                req.declared_quantity_unit,
                req.commodity,
                req.storage_duration_days
            ),
            provenance.clone(),
            now,
        );
        provenance.ticket_id = Some(ticket.id);
    }

    (
        StatusCode::OK,
        Json(WarehouseInquiryResponse {
            request_id: Uuid::new_v4(),
            intake_state: exec.details["intake_state"]
                .as_str()
                .unwrap_or("INQUIRY_ONLY")
                .to_string(),
            declared_quantity_literal: exec.details["declared_quantity_literal"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
            normalized_kg: exec.details["normalized_kg"].as_u64(),
            receipt_issued: false,
            finance_referral_status: finance_status,
            provenance,
        }),
    )
}

async fn telegram_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let mut header_map = BTreeMap::new();
    for (k, v) in &headers {
        if let Ok(val) = v.to_str() {
            header_map.insert(k.as_str().to_ascii_lowercase(), val.to_string());
        }
    }

    let validated = match state.scheduler.telegram.validate(&body, &header_map) {
        Ok(v) => v,
        Err(err) => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": err.to_string() })),
            );
        }
    };

    let canonical = match state.scheduler.telegram.normalize(validated) {
        Ok(c) => c,
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "ok": false, "error": err.to_string() })),
            );
        }
    };

    let now = Utc::now();
    let lower = canonical.text.to_ascii_lowercase();
    let (connector_id, vertical, headline, input) = if lower.contains("seed")
        || lower.contains("beej")
    {
        (
            ConnectorId::SathiSeed,
            ServiceVertical::BeejSeed,
            "Seed lot check (manual fallback)",
            serde_json::json!({ "lot_label": "TG-LOT-01", "raw_qr_payload": canonical.text }),
        )
    } else if lower.contains("warehouse") || lower.contains("storage") || lower.contains("bhandar")
    {
        (
            ConnectorId::WdraWarehouse,
            ServiceVertical::BhandarWarehouse,
            "Warehouse inquiry (INQUIRY_ONLY)",
            serde_json::json!({ "declared_quantity_value": 20, "declared_quantity_unit": "quintal" }),
        )
    } else if lower.contains("soil") || lower.contains("mitti") {
        (
            ConnectorId::SoilCard,
            ServiceVertical::MittiSoil,
            "Soil card review queued",
            serde_json::json!({ "phosphorus_literal": "18", "phosphorus_unit": null }),
        )
    } else if lower.contains("labour") || lower.contains("worker") || lower.contains("mazdoor") {
        (
            ConnectorId::Psp,
            ServiceVertical::MazdoorLabour,
            "Labour crew inquiry queued",
            serde_json::json!({}),
        )
    } else {
        (
            ConnectorId::FarmsChc,
            ServiceVertical::YantraMachinery,
            "Machinery referral queued",
            serde_json::json!({ "operation": "ROTAVATOR" }),
        )
    };

    let mode = {
        let reg = state.registry.read().expect("registry lock");
        reg.connector_mode(&state.default_cluster, connector_id)
    };
    let exec = state
        .connectors
        .get(connector_id)
        .execute(mode, &input, now);
    let mut provenance = exec.provenance;
    let ticket_id = {
        let mut desk = state.fpo_desk.write().expect("fpo desk lock");
        let t = desk.create_ticket(
            &state.default_cluster,
            vertical,
            &canonical.external_subject_id,
            ChannelId::Telegram,
            format!("Telegram intake: {}", canonical.text),
            provenance.clone(),
            now,
        );
        t.id
    };
    provenance.ticket_id = Some(ticket_id);

    let safe_resp = SafeResponse {
        case_id: ticket_id.to_string(),
        headline: headline.to_string(),
        body: provenance.plain_language_status.clone(),
        deep_link: format!("/?ticket={ticket_id}"),
        provenance: Some(provenance.clone()),
    };
    let rendered = state
        .scheduler
        .telegram
        .render(&safe_resp)
        .expect("telegram render");

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "canonical_event": canonical,
            "rendered_reply": rendered,
            "provenance": provenance
        })),
    )
}

#[derive(Debug, Deserialize)]
struct NotifyRequest {
    cluster_id: String,
    channel: ChannelId,
    account_id: String,
    text: String,
    case_id: String,
    #[serde(default)]
    is_template: bool,
    template_id: Option<String>,
    #[serde(default = "default_true")]
    user_opted_in: bool,
    #[serde(default)]
    quiet_hours_active: bool,
    hours_since_last_inbound: Option<i64>,
}

fn default_true() -> bool {
    true
}

async fn notify_channel(
    State(state): State<AppState>,
    Json(req): Json<NotifyRequest>,
) -> impl IntoResponse {
    let now = Utc::now();
    let (region, requested_cfg, pwa_cfg) = {
        let reg = state.registry.read().expect("registry lock");
        let cluster = match reg.get_cluster(&req.cluster_id) {
            Ok(c) => c,
            Err(err) => {
                return (
                    StatusCode::NOT_FOUND,
                    Json(serde_json::json!({ "ok": false, "error": err.to_string() })),
                );
            }
        };
        let requested_cfg = cluster
            .channels
            .get(&req.channel)
            .cloned()
            .expect("channel config present");
        let pwa_cfg = cluster
            .channels
            .get(&ChannelId::Pwa)
            .cloned()
            .expect("pwa config present");
        (cluster.region.clone(), requested_cfg, pwa_cfg)
    };

    let msg = OutboundMessage {
        account_id: req.account_id,
        region,
        text: req.text,
        is_template: req.is_template,
        template_id: req.template_id,
        case_id: req.case_id,
    };
    let policy = SendPolicy {
        user_opted_in: req.user_opted_in,
        quiet_hours_active: req.quiet_hours_active,
        last_inbound_at: req
            .hours_since_last_inbound
            .map(|h| now - Duration::hours(h)),
        now,
    };

    match state
        .scheduler
        .dispatch(req.channel, &msg, &policy, &requested_cfg, &pwa_cfg)
    {
        Ok(outcome) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "outcome": outcome })),
        ),
        Err(err) => (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "ok": false, "error": err.to_string() })),
        ),
    }
}

async fn list_tickets(State(state): State<AppState>) -> impl IntoResponse {
    let desk = state.fpo_desk.read().expect("fpo desk lock");
    Json(serde_json::json!({ "tickets": desk.list_tickets() }))
}

#[derive(Debug, Deserialize, Serialize)]
struct AssignTicketRequest {
    coordinator_id: String,
    actor_id: String,
}

async fn assign_ticket(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<Uuid>,
    Json(req): Json<AssignTicketRequest>,
) -> impl IntoResponse {
    let mut desk = state.fpo_desk.write().expect("fpo desk lock");
    match desk.assign_ticket(id, req.coordinator_id, req.actor_id, Utc::now()) {
        Ok(ticket) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "ticket": ticket })),
        ),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": err.to_string() })),
        ),
    }
}

#[derive(Debug, Deserialize, Serialize)]
struct ResolveTicketRequest {
    actor_id: String,
    resolution_note: String,
    #[serde(default)]
    outcome_label: String,
}

async fn resolve_ticket(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<Uuid>,
    Json(req): Json<ResolveTicketRequest>,
) -> impl IntoResponse {
    let mut desk = state.fpo_desk.write().expect("fpo desk lock");
    match desk.resolve_ticket(
        id,
        req.actor_id,
        req.resolution_note,
        req.outcome_label,
        Utc::now(),
    ) {
        Ok(ticket) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "ticket": ticket })),
        ),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": err.to_string() })),
        ),
    }
}
