use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use khetraah_api::{build_router, AppState};
use serde_json::{json, Value};
use tower::ServiceExt;

async fn send_json(
    app: &axum::Router,
    method: &str,
    uri: &str,
    body: Option<Value>,
    extra_headers: &[(&str, &str)],
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    for (k, v) in extra_headers {
        builder = builder.header(*k, *v);
    }
    let req = if let Some(b) = body {
        builder
            .header("content-type", "application/json")
            .body(Body::from(b.to_string()))
            .unwrap()
    } else {
        builder.body(Body::empty()).unwrap()
    };

    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let val: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({}));
    (status, val)
}

#[tokio::test]
async fn gated_verticals_and_channels_return_503_with_zero_downstream_writes() {
    let state = Arc::new(AppState::new_pilot_launch("tg-secret-01".to_string()).unwrap());
    let app = build_router(state.clone());

    let gated_calls = [
        (
            "POST",
            "/api/v1/seed/checks",
            Some(json!({"lot": "SB-4421"})),
        ),
        ("GET", "/api/v1/warehouses/options", None),
        ("POST", "/api/v1/intakes", Some(json!({"crop": "WHEAT"}))),
        ("GET", "/api/v1/finance/offers", None),
        (
            "POST",
            "/api/v1/referrals",
            Some(json!({"receipt_id": "r1"})),
        ),
        (
            "POST",
            "/api/v1/webhooks/whatsapp",
            Some(json!({"from": "wa_1", "text": "hello"})),
        ),
        (
            "POST",
            "/api/v1/webhooks/arattai",
            Some(json!({"from": "ar_1", "text": "hello"})),
        ),
    ];

    for (method, path, payload) in gated_calls {
        let (status, body) = send_json(&app, method, path, payload, &[]).await;
        assert_eq!(
            status,
            StatusCode::SERVICE_UNAVAILABLE,
            "expected 503 for {method} {path}"
        );
        assert_eq!(body["downstream_writes"], 0);
        assert!(
            body["code"] == "VERTICAL_DISABLED" || body["code"] == "CHANNEL_DISABLED",
            "unexpected code: {}",
            body["code"]
        );
        assert!(body["saathi_desk"]["support_path"]
            .as_str()
            .unwrap()
            .starts_with("/support"));
    }

    assert_eq!(state.store.downstream_write_count(), 0);
}

#[tokio::test]
async fn end_to_end_local_supply_pilot_yantra_mazdoor_mitti_cash_and_fpo_onboarding() {
    let state = Arc::new(AppState::new_pilot_launch("tg-secret-01".to_string()).unwrap());
    let app = build_router(state.clone());

    // 1. Verify Gate G1/G2 supply readiness & active channels (PWA + Telegram only)
    let (status, caps) = send_json(&app, "GET", "/api/v1/cluster/capabilities", None, &[]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(caps["supply_readiness"]["gate_g1_g2_satisfied"], true);
    assert!(
        caps["supply_readiness"]["verified_crew_leads"]
            .as_u64()
            .unwrap()
            >= 3
    );
    assert!(
        caps["supply_readiness"]["verified_machinery_providers"]
            .as_u64()
            .unwrap()
            >= 3
    );
    assert!(
        caps["supply_readiness"]["verified_agronomists"]
            .as_u64()
            .unwrap()
            >= 1
    );
    assert_eq!(caps["active_channels"], json!(["PWA", "TELEGRAM"]));
    assert_eq!(caps["loaded_credential_channels"], json!(["TELEGRAM"]));

    // 2. Guest general info works without OTP
    let (status, guest) = send_json(&app, "GET", "/api/v1/guest/info", None, &[]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(guest["otp_provider_active"], false);
    assert_eq!(
        guest["onboarding_mode"],
        "GUEST_INFO_AND_FPO_ASSISTED_VERIFICATION"
    );

    // 3. FPO-assisted onboarding & readback verification without OTP
    let (status, account) = send_json(
        &app,
        "POST",
        "/api/v1/accounts/fpo-onboard",
        Some(json!({
            "farmer_display_name": "Suresh Patil",
            "village_code": "KHED-EAST-01",
            "preferred_locale": "mr-IN",
            "shared_phone": true,
            "fpo_associate_id": "fpo_assoc_01",
            "channel": "TELEGRAM",
            "external_subject_id": "tg_user_9001"
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let account_id = account["id"].as_str().unwrap().to_string();

    let (status, verified) = send_json(
        &app,
        "POST",
        &format!("/api/v1/accounts/{account_id}/fpo-verify"),
        Some(json!({
            "fpo_associate_id": "fpo_assoc_01",
            "farmer_readback_confirmed": true,
            "verification_note": "In-person readback at Khed FPO desk"
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(verified["verification_status"], "FPO_ASSISTED_VERIFIED");

    // 4. Yantra machinery booking end-to-end
    let (status, m_quote) = send_json(
        &app,
        "POST",
        "/api/v1/yantra/quotes",
        Some(json!({
            "provider_id": "machine_khed_01",
            "operation": "ROTAVATOR",
            "plot_label": "East field",
            "start": "2027-01-01T03:30:00Z",
            "hours": 2
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(m_quote["total_paise"], 240_000);
    let m_quote_id = m_quote["id"].as_str().unwrap();

    let (status, m_booking) = send_json(
        &app,
        "POST",
        &format!("/api/v1/yantra/quotes/{m_quote_id}/confirm"),
        Some(json!({
            "farmer_account_id": account_id,
            "expected_revision": 1,
            "terms_hash": m_quote["terms_hash"],
            "acknowledged_total_paise": 240_000,
            "consent_id": "consent_yantra_01",
            "idempotency_key": "idem_yantra_01"
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(m_booking["status"], "AWAITING_PROVIDER");
    let m_booking_id = m_booking["id"].as_str().unwrap();

    let (status, m_accepted) = send_json(
        &app,
        "POST",
        &format!("/api/v1/yantra/bookings/{m_booking_id}/accept"),
        Some(json!({ "provider_id": "machine_khed_01" })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(m_accepted["status"], "CONFIRMED");

    let (status, m_done) = send_json(
        &app,
        "POST",
        &format!("/api/v1/yantra/bookings/{m_booking_id}/complete"),
        Some(json!({ "farmer_ack": true, "provider_ack": true })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(m_done["status"], "COMPLETED");

    // 5. Mazdoor labour booking end-to-end
    let (status, l_quote) = send_json(
        &app,
        "POST",
        "/api/v1/mazdoor/quotes",
        Some(json!({
            "crew_id": "crew_khed_01",
            "operation": "MANUAL_CLEANUP",
            "plot_label": "East field",
            "work_date": "2027-01-02",
            "worker_count": 4
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(l_quote["total_paise"], 224_000);
    let l_quote_id = l_quote["id"].as_str().unwrap();

    let (status, l_booking) = send_json(
        &app,
        "POST",
        &format!("/api/v1/mazdoor/quotes/{l_quote_id}/confirm"),
        Some(json!({
            "farmer_account_id": account_id,
            "expected_revision": 1,
            "terms_hash": l_quote["terms_hash"],
            "acknowledged_total_paise": 224_000,
            "consent_id": "consent_mazdoor_01",
            "idempotency_key": "idem_mazdoor_01"
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let l_booking_id = l_booking["id"].as_str().unwrap();

    let (status, l_accepted) = send_json(
        &app,
        "POST",
        &format!("/api/v1/mazdoor/bookings/{l_booking_id}/accept"),
        Some(json!({ "crew_id": "crew_khed_01" })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(l_accepted["status"], "CONFIRMED");

    // 6. Mitti soil card upload with unclear phosphorus unit abstains from dose until agronomist review
    let (status, soil) = send_json(
        &app,
        "POST",
        "/api/v1/mitti/reports",
        Some(json!({
            "farmer_account_id": account_id,
            "plot_label": "East field",
            "card_plot_label": "East field",
            "crop_declared": "WHEAT",
            "sample_date": "2026-12-15",
            "fields": [
                {
                    "key": "nitrogen",
                    "literal": "LOW",
                    "unit": "label",
                    "provenance": "OCR",
                    "confidence": 0.95
                },
                {
                    "key": "phosphorus",
                    "literal": "18",
                    "unit": null,
                    "provenance": "OCR",
                    "confidence": 0.70
                }
            ]
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(soil["status"], "NEEDS_CORRECTION");
    assert_eq!(soil["dose_abstained"], true);
    assert!(soil["fertilizer_dose_guidance"].is_null());
    let soil_id = soil["id"].as_str().unwrap();

    let (status, reviewed) = send_json(
        &app,
        "POST",
        &format!("/api/v1/mitti/reports/{soil_id}/review"),
        Some(json!({
            "agronomist_id": "agro_khed_01",
            "approve": true,
            "corrected_units": [["phosphorus", "kg/ha"]],
            "explanation_en": "Phosphorus confirmed at 18 kg/ha (medium).",
            "explanation_mr": "स्फुरद १८ किग्रॅ/हेक्टर (मध्यम) प्रमाणित झाले आहे.",
            "fertilizer_dose_guidance": null
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(reviewed["status"], "APPROVED");
    assert!(reviewed["reviewer_note_mr"]
        .as_str()
        .unwrap()
        .contains("स्फुरद"));

    // 7. Cash acknowledgement & manual FPO reconciliation (no PSP required)
    let (status, cash_ack) = send_json(
        &app,
        "POST",
        "/api/v1/settlements/cash-ack",
        Some(json!({
            "booking_id": m_booking_id,
            "service_kind": "YANTRA",
            "amount_paise": 240_000,
            "farmer_account_id": account_id,
            "provider_id": "machine_khed_01",
            "farmer_acknowledged": true,
            "provider_acknowledged": true
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(cash_ack["payment_mode"], "CASH_TWO_PARTY_ACK");
    assert_eq!(
        cash_ack["reconciliation_status"],
        "PENDING_FPO_RECONCILIATION"
    );
    let cash_ack_id = cash_ack["id"].as_str().unwrap();

    let (status, reconciled) = send_json(
        &app,
        "POST",
        "/api/v1/settlements/reconcile",
        Some(json!({
            "cash_ack_id": cash_ack_id,
            "fpo_coordinator_id": "fpo_coord_01",
            "reconciliation_note": "Cash voucher verified in Khed register"
        })),
        &[],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(reconciled["reconciliation_status"], "RECONCILED_BY_FPO");

    // 8. Telegram webhook returns pilot menu with disabled vertical notice and zero writes
    let writes_before_tg = state.store.downstream_write_count();
    let (status, tg_resp) = send_json(
        &app,
        "POST",
        "/api/v1/webhooks/telegram",
        Some(json!({
            "update_id": 1001,
            "telegram_user_id": "tg_user_9001",
            "text": "Can you verify my seed packet?",
            "locale": "mr-IN"
        })),
        &[("x-telegram-bot-api-secret-token", "tg-secret-01")],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(tg_resp["downstream_writes"], 0);
    assert!(tg_resp["rendered"]["text"]
        .as_str()
        .unwrap()
        .contains("Saathi Desk"));
    assert_eq!(state.store.downstream_write_count(), writes_before_tg);
}
