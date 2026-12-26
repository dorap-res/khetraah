pub mod routes;
pub mod state;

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
