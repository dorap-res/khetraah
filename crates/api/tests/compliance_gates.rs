use axum::{
    body::Body,
    http::{header, Method, Request, StatusCode},
};
use http_body_util::BodyExt;
use khetraah_api::{build_router, AppState};
use serde_json::{json, Value};
use tower::ServiceExt;
use uuid::Uuid;

async fn send_json_with_cookie(
    app: &axum::Router,
    method: Method,
    uri: &str,
    body: Option<Value>,
    cookie: Option<&str>,
) -> (StatusCode, Value) {
    let mut req_builder = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json");

    if let Some(c) = cookie {
        req_builder = req_builder.header(header::COOKIE, c);
    }

    let req = match body {
        Some(v) => req_builder.body(Body::from(v.to_string())).unwrap(),
        None => req_builder.body(Body::empty()).unwrap(),
    };

    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let json_val: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({}));
    (status, json_val)
}

async fn send_json(
    app: &axum::Router,
    method: Method,
    uri: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    send_json_with_cookie(app, method, uri, body, None).await
}

async fn sign_in(app: &axum::Router, invite_code: &str) -> String {
    let req = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/auth/session")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({ "invite_code": invite_code }).to_string(),
        ))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    let set_cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .expect("expected Set-Cookie header")
        .to_str()
        .unwrap()
        .to_string();
    set_cookie
        .split(';')
        .next()
        .expect("cookie pair")
        .to_string()
}

#[tokio::test]
async fn all_fin01_through_fin07_live_endpoints_reject_when_rbi_gate_closed() {
    let app = build_router(AppState::new_pilot_staged());
    let ctx = json!({
        "region": "MH-PUNE-KHED",
        "channel": "PWA",
        "partner_id": "demo_regulated_lender"
    });

    // FIN-01: Live lender consent blocked
    let (status, body) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/consents",
        Some(json!({
            "context": ctx,
            "subject_id": "farmer_pilot_001",
            "receipt_id": "rcpt_001",
            "field_scope": ["receipt_ref", "commodity"]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["code"], "NO_OUTBOUND_REFERRAL");

    // FIN-02: Truthful fallback checklist, hypothetical calculator, and NOT_SUBMITTED manual handoff SUCCEED
    let (status, checklist) = send_json(&app, Method::GET, "/api/v1/finance/checklist", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(checklist["finance_gate_status"], "NO_OUTBOUND_REFERRAL");
    assert_eq!(checklist["outbound_referral_enabled"], false);

    let (status, est) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/hypothetical-estimate",
        Some(json!({
            "commodity": "WHEAT",
            "declared_value_paise": 5000000,
            "indicative_ltv_percent": 65,
            "indicative_annual_rate_bps": 950,
            "tenure_days": 180
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(est["is_hypothetical"], true);
    assert_eq!(est["is_live_offer"], false);
    assert_eq!(est["outbound_referral_sent"], false);

    let (status, handoff) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/manual-handoff",
        Some(json!({
            "subject_id": "farmer_pilot_001",
            "warehouse_receipt_ref": "WDRA-MH-901",
            "commodity": "WHEAT",
            "notes": "Self-directed bank visit"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(handoff["submission_status"], "NOT_SUBMITTED");
    assert_eq!(handoff["outbound_referral_sent"], false);
    assert_eq!(handoff["lender_approval_claimed"], false);

    // FIN-03: Live lender offers blocked
    let (status, body) = send_json(
        &app,
        Method::GET,
        "/api/v1/finance/offers?region=MH-PUNE-KHED&channel=PWA&partner_id=demo_regulated_lender&receipt_id=rcpt_001",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["code"], "NO_OUTBOUND_REFERRAL");

    // FIN-04: Live lender referral blocked (and credential collection rejected with 422 before gate)
    let (status, body) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/referrals",
        Some(json!({
            "context": ctx,
            "subject_id": "farmer_pilot_001",
            "receipt_id": "rcpt_001",
            "offer_id": "offer_001",
            "consent_id": Uuid::new_v4(),
            "acknowledge_offer_terms_hash": "hash_kfs_1",
            "extra_fields": { "upi_pin": "1234" }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "FORBIDDEN_CREDENTIAL_COLLECTION");

    let (status, body) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/referrals",
        Some(json!({
            "context": ctx,
            "subject_id": "farmer_pilot_001",
            "receipt_id": "rcpt_001",
            "offer_id": "offer_001",
            "consent_id": Uuid::new_v4(),
            "acknowledge_offer_terms_hash": "hash_kfs_1"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["code"], "NO_OUTBOUND_REFERRAL");

    // FIN-05: Live partner handoff blocked (and credential collection rejected with 422)
    let (status, body) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/referrals/ref_001/handoff",
        Some(json!({
            "context": ctx,
            "subject_id": "farmer_pilot_001",
            "payload": { "upi_pin": "1234" }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["code"], "FORBIDDEN_CREDENTIAL_COLLECTION");

    let (status, body) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/referrals/ref_001/handoff",
        Some(json!({
            "context": ctx,
            "subject_id": "farmer_pilot_001",
            "payload": {}
        })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["code"], "NO_OUTBOUND_REFERRAL");

    // FIN-06: Live referral withdrawal/retry blocked when gate closed
    let (status, body) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/referrals/ref_001/withdraw",
        Some(json!({
            "context": ctx,
            "actor_id": "farmer_pilot_001",
            "reason": "Changed mind"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["code"], "NO_OUTBOUND_REFERRAL");

    // FIN-07: Live lender reconciliation GET and POST sync blocked
    let (status, body) = send_json(
        &app,
        Method::GET,
        "/api/v1/finance/reconciliation?region=MH-PUNE-KHED&channel=PWA&partner_id=demo_regulated_lender&receipt_id=rcpt_001",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["code"], "NO_OUTBOUND_REFERRAL");

    let (status, body) = send_json(
        &app,
        Method::POST,
        "/api/v1/finance/reconciliation/sync",
        Some(ctx),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["code"], "NO_OUTBOUND_REFERRAL");

    // Verify blocked audit events preserve each handler's exact actor, action, entity ID, outcome, and metadata
    // and that 422 credential rejections on FIN-04 / FIN-05 do not record blocked-gate audit events.
    let ops_cookie = sign_in(&app, "KHED-OPS-DPO").await;
    let (status, audit_events) = send_json_with_cookie(
        &app,
        Method::GET,
        "/api/v1/ops/audit",
        None,
        Some(&ops_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let finance_blocked: Vec<&Value> = audit_events
        .as_array()
        .unwrap()
        .iter()
        .rev()
        .filter(|e| e["resource_type"] == "FINANCE")
        .collect();

    let expected = [
        (
            "farmer_pilot_001",
            "finance.fin01_consent_blocked",
            "rcpt_001",
            "FIN-01",
            json!({ "region": "MH-PUNE-KHED", "channel": "PWA" }),
        ),
        (
            "system",
            "finance.fin03_offers_blocked",
            "rcpt_001",
            "FIN-03",
            json!({ "region": "MH-PUNE-KHED", "channel": "PWA" }),
        ),
        (
            "farmer_pilot_001",
            "finance.fin04_referral_blocked",
            "rcpt_001",
            "FIN-04",
            json!({ "partner_id": "demo_regulated_lender", "outbound_referrals": 0 }),
        ),
        (
            "farmer_pilot_001",
            "finance.fin05_handoff_blocked",
            "ref_001",
            "FIN-05",
            json!({ "partner_id": "demo_regulated_lender" }),
        ),
        (
            "farmer_pilot_001",
            "finance.fin06_withdraw_blocked",
            "ref_001",
            "FIN-06",
            json!({ "reason": "Changed mind" }),
        ),
        (
            "ops_finance",
            "finance.fin07_reconciliation_blocked",
            "demo_regulated_lender",
            "FIN-07",
            json!({}),
        ),
        (
            "ops_finance",
            "finance.fin07_sync_blocked",
            "demo_regulated_lender",
            "FIN-07",
            json!({}),
        ),
    ];

    assert_eq!(finance_blocked.len(), expected.len());
    for (event, (actor, action, entity_id, req_id, metadata)) in
        finance_blocked.iter().zip(expected.iter())
    {
        assert_eq!(event["actor_id"], *actor);
        assert_eq!(event["action"], *action);
        assert_eq!(event["resource_type"], "FINANCE");
        assert_eq!(event["resource_id"], *entity_id);
        assert_eq!(event["outcome"], "BLOCKED_NO_OUTBOUND_REFERRAL");
        assert!(
            event["reason"].as_str().unwrap().contains(req_id),
            "expected reason for {} to mention {}, got: {}",
            action,
            req_id,
            event["reason"]
        );
        assert_eq!(event["metadata"], *metadata);
    }
}

#[tokio::test]
async fn ops_runtime_controls_update_retention_place_legal_hold_and_revoke_partner_without_redeploy(
) {
    let app = build_router(AppState::new_pilot_staged());
    let ops_cookie = sign_in(&app, "KHED-OPS-DPO").await;
    let farmer_cookie = sign_in(&app, "KHED-FARMER-01").await;

    // 1. Ops updates DPDP retention windows at runtime (verified actor_id derived from session)
    let (status, policy) = send_json_with_cookie(
        &app,
        Method::PUT,
        "/api/v1/ops/retention-policy",
        Some(json!({
            "reason": "Counsel updated raw media retention to 21 days",
            "raw_media_days": 21,
            "unverified_drafts_days": 30,
            "transcripts_days": 180,
            "ai_checkpoint_ttl_hours": 12,
            "audit_and_financial_days": 2555
        })),
        Some(&ops_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(policy["raw_media_days"], 21);
    assert_eq!(policy["policy_version"], 2);
    assert_eq!(policy["updated_by"], "ops_dpo_khed");

    // 2. Ops places legal hold on dispute transcript
    let (status, hold) = send_json_with_cookie(
        &app,
        Method::POST,
        "/api/v1/ops/legal-holds",
        Some(json!({
            "subject_id": "farmer_pilot_001",
            "resource_scope": "dispute_case_001",
            "legal_basis": "Open labour wage dispute",
            "plain_language_explanation": "This transcript is kept temporarily to resolve your open wage dispute."
        })),
        Some(&ops_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(hold["active"], true);
    assert_eq!(hold["placed_by"], "ops_dpo_khed");

    // 3. Farmer requests deletion -> eligible items purged across object/index/cache, legal hold preserved
    let (status, report) = send_json_with_cookie(
        &app,
        Method::POST,
        "/api/v1/privacy/deletions",
        Some(json!({
            "reason": "Erase my voice recordings and drafts"
        })),
        Some(&farmer_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        report["purged_object_storage_ids"]
            .as_array()
            .unwrap()
            .len()
            >= 2
    );
    assert!(report["preserved_under_legal_hold_ids"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v == "transcript_001"));
    assert_eq!(report["external_erasure_promised"], false);

    // 4. Ops revokes Sarvam AI DPA -> pilot farmer onboarding immediately fails closed
    let (status, revoked) = send_json_with_cookie(
        &app,
        Method::POST,
        "/api/v1/ops/partners/sarvam_ai/revoke",
        Some(json!({
            "reason": "Scheduled DPA audit review"
        })),
        Some(&ops_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(revoked["status"], "REVOKED");

    let (status, blocked_onboard) = send_json(
        &app,
        Method::POST,
        "/api/v1/pilot/farmers/onboard",
        Some(json!({
            "farmer_id": "farmer_new_002",
            "region": "MH-PUNE-KHED",
            "channel": "PWA",
            "invite_code": "KHED-INVITE-02",
            "dpdp_notice_acknowledged": true,
            "labour_terms_acknowledged": true
        })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(blocked_onboard["code"], "GATE_CLOSED_PARTNER_STATUS");
}

#[tokio::test]
async fn pilot_non_lending_labour_booking_consent_withdrawal_and_grievance_flow() {
    let app = build_router(AppState::new_pilot_staged());
    let farmer_cookie = sign_in(&app, "KHED-FARMER-01").await;

    // 1. Pilot tenant branding is isolated (invite-only, no public KhetRaah store listing)
    let (status, tenant) = send_json(&app, Method::GET, "/api/v1/config/tenant", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(tenant["invite_only"], true);
    assert_eq!(tenant["public_store_listing_enabled"], false);
    assert!(!tenant["tenant_brand_name"]
        .as_str()
        .unwrap()
        .to_lowercase()
        .contains("khetraah"));

    // 2. Farmer onboards into pilot
    let (status, onboarded) = send_json(
        &app,
        Method::POST,
        "/api/v1/pilot/farmers/onboard",
        Some(json!({
            "farmer_id": "farmer_pilot_001",
            "region": "MH-PUNE-KHED",
            "channel": "PWA",
            "invite_code": "KHED-INVITE-01",
            "dpdp_notice_acknowledged": true,
            "labour_terms_acknowledged": true
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(onboarded["status"], "ONBOARDED_PILOT");

    // 3. Farmer grants explicit consent for labour booking (session derives actor_id/subject_id)
    let (status, consent) = send_json_with_cookie(
        &app,
        Method::POST,
        "/api/v1/consents",
        Some(json!({
            "purpose": "LABOUR_BOOKING",
            "recipient": "Khed Verified Harvest Crew A",
            "field_scope": ["coarse_village", "work_window"],
            "policy_version": "COUNSEL-DPDP-2026-01",
            "locale": "mr-IN",
            "ttl_days": 30
        })),
        Some(&farmer_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(consent["subject_id"], "farmer_pilot_001");
    assert_eq!(consent["actor_id"], "farmer_pilot_001");
    let consent_id = consent["consent_id"].as_str().unwrap().to_string();

    // 4. List verified crews and dispatch
    let (status, crews) = send_json_with_cookie(
        &app,
        Method::GET,
        "/api/v1/labour/crews",
        None,
        Some(&farmer_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let crew_id = crews[0]["crew_id"].as_str().unwrap().to_string();

    let (status, dispatch) = send_json_with_cookie(
        &app,
        Method::POST,
        "/api/v1/labour/dispatch",
        Some(json!({
            "crew_id": crew_id,
            "region": "MH-PUNE-KHED",
            "channel": "PWA",
            "workers_requested": 4,
            "consent_id": consent_id,
            "labour_disclaimer_acknowledged": true,
            "continuous_location_surveillance": false
        })),
        Some(&farmer_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(dispatch["farmer_id"], "farmer_pilot_001");
    assert_eq!(dispatch["total_wage_paise"], 200000);
    assert_eq!(
        dispatch["surveillance_policy"],
        "NO_CONTINUOUS_LOCATION_SURVEILLANCE"
    );

    // 5. Submit non-retaliatory worker grievance
    let (status, grievance) = send_json_with_cookie(
        &app,
        Method::POST,
        "/api/v1/labour/grievances",
        Some(json!({
            "reporter_role": "WORKER",
            "crew_id": crew_id,
            "summary": "Drinking water shade was missing at field site"
        })),
        Some(&farmer_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(grievance["anti_retaliation_protected"], true);
    assert_eq!(grievance["reporter_id"], "farmer_pilot_001");

    // 6. Farmer withdraws consent -> subsequent dispatch with same consent immediately blocked
    let (status, withdrawn) = send_json_with_cookie(
        &app,
        Method::POST,
        &format!("/api/v1/consents/{}/withdraw", consent_id),
        Some(json!({
            "reason": "Stop sharing my details"
        })),
        Some(&farmer_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(withdrawn["future_sharing_blocked"], true);
    assert_eq!(withdrawn["external_erasure_promised"], false);

    let (status, blocked_dispatch) = send_json_with_cookie(
        &app,
        Method::POST,
        "/api/v1/labour/dispatch",
        Some(json!({
            "crew_id": crew_id,
            "region": "MH-PUNE-KHED",
            "channel": "PWA",
            "workers_requested": 2,
            "consent_id": consent_id,
            "labour_disclaimer_acknowledged": true,
            "continuous_location_surveillance": false
        })),
        Some(&farmer_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(blocked_dispatch["code"], "CONSENT_WITHDRAWN");
}

#[tokio::test]
async fn ops_endpoints_reject_unauthenticated_with_401_and_farmer_with_403() {
    let app = build_router(AppState::new_pilot_staged());
    let farmer_cookie = sign_in(&app, "KHED-FARMER-01").await;

    let retention_body = json!({
        "actor_id": "spoofed_ops_admin",
        "reason": "Unauthorized update attempt",
        "raw_media_days": 15,
        "unverified_drafts_days": 15,
        "transcripts_days": 90,
        "ai_checkpoint_ttl_hours": 12,
        "audit_and_financial_days": 2555
    });
    let revoke_body = json!({
        "actor_id": "spoofed_ops_admin",
        "reason": "Unauthorized revoke attempt"
    });
    let hold_body = json!({
        "actor_id": "spoofed_ops_admin",
        "subject_id": "farmer_pilot_001",
        "resource_scope": "dispute_case_001",
        "legal_basis": "Unauthorized hold",
        "plain_language_explanation": "Unauthorized hold"
    });

    // Unauthenticated -> 401
    for (method, path, body) in [
        (Method::GET, "/api/v1/ops/compliance", None),
        (Method::GET, "/api/v1/ops/audit", None),
        (
            Method::PUT,
            "/api/v1/ops/retention-policy",
            Some(retention_body.clone()),
        ),
        (
            Method::POST,
            "/api/v1/ops/partners/sarvam_ai/revoke",
            Some(revoke_body.clone()),
        ),
        (
            Method::POST,
            "/api/v1/ops/legal-holds",
            Some(hold_body.clone()),
        ),
    ] {
        let (status, resp) = send_json(&app, method.clone(), path, body).await;
        assert_eq!(
            status,
            StatusCode::UNAUTHORIZED,
            "expected 401 for unauthenticated {} {}",
            method,
            path
        );
        assert_eq!(resp["code"], "UNAUTHENTICATED");
    }

    // Farmer session -> 403
    for (method, path, body) in [
        (Method::GET, "/api/v1/ops/compliance", None),
        (Method::GET, "/api/v1/ops/audit", None),
        (
            Method::PUT,
            "/api/v1/ops/retention-policy",
            Some(retention_body),
        ),
        (
            Method::POST,
            "/api/v1/ops/partners/sarvam_ai/revoke",
            Some(revoke_body),
        ),
        (Method::POST, "/api/v1/ops/legal-holds", Some(hold_body)),
    ] {
        let (status, resp) =
            send_json_with_cookie(&app, method.clone(), path, body, Some(&farmer_cookie)).await;
        assert_eq!(
            status,
            StatusCode::FORBIDDEN,
            "expected 403 for farmer {} {}",
            method,
            path
        );
        assert_eq!(resp["code"], "INSUFFICIENT_ROLE");
    }
}

#[tokio::test]
async fn farmer_endpoints_require_session_and_ignore_spoofed_identity() {
    let app = build_router(AppState::new_pilot_staged());

    // Unauthenticated calls to farmer-protected endpoints -> 401
    let (status, _) = send_json(&app, Method::GET, "/api/v1/consents", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _) = send_json(&app, Method::GET, "/api/v1/labour/crews", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/privacy/export",
        Some(json!({ "subject_id": "farmer_pilot_001" })),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Farmer 1 grants consent while attempting to spoof actor_id & subject_id
    let farmer1_cookie = sign_in(&app, "KHED-FARMER-01").await;
    let farmer2_cookie = sign_in(&app, "KHED-FARMER-02").await;
    let ops_cookie = sign_in(&app, "KHED-OPS-ADMIN").await;

    let (status, consent) = send_json_with_cookie(
        &app,
        Method::POST,
        "/api/v1/consents",
        Some(json!({
            "subject_id": "farmer_pilot_002",
            "actor_id": "ops_compliance_admin",
            "purpose": "LABOUR_BOOKING",
            "recipient": "Khed Verified Harvest Crew A",
            "field_scope": ["coarse_village"],
            "policy_version": "COUNSEL-DPDP-2026-01",
            "locale": "mr-IN",
            "ttl_days": 30
        })),
        Some(&farmer1_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(consent["subject_id"], "farmer_pilot_001");
    assert_eq!(consent["actor_id"], "farmer_pilot_001");
    let consent_id = consent["consent_id"].as_str().unwrap();

    // Farmer 2 cannot read or withdraw Farmer 1's consent
    let (status, f2_consents) = send_json_with_cookie(
        &app,
        Method::GET,
        "/api/v1/consents?subject_id=farmer_pilot_001",
        None,
        Some(&farmer2_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(f2_consents.as_array().unwrap().len(), 0);

    let (status, _) = send_json_with_cookie(
        &app,
        Method::POST,
        &format!("/api/v1/consents/{}/withdraw", consent_id),
        Some(json!({ "reason": "Attempted cross-farmer withdrawal" })),
        Some(&farmer2_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // Ops audit log records verified ops_compliance_admin (never spoofed actor_id)
    let (status, _) = send_json_with_cookie(
        &app,
        Method::PUT,
        "/api/v1/ops/retention-policy",
        Some(json!({
            "actor_id": "spoofed_actor",
            "reason": "Audit verification",
            "raw_media_days": 25,
            "unverified_drafts_days": 30,
            "transcripts_days": 180,
            "ai_checkpoint_ttl_hours": 24,
            "audit_and_financial_days": 2555
        })),
        Some(&ops_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, audit_events) = send_json_with_cookie(
        &app,
        Method::GET,
        "/api/v1/ops/audit",
        None,
        Some(&ops_cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let latest = &audit_events.as_array().unwrap()[0];
    assert_eq!(latest["action"], "ops.retention_policy_updated");
    assert_eq!(latest["actor_id"], "ops_compliance_admin");
}

#[tokio::test]
async fn session_cookie_sets_security_flags_and_logout_clears_cookie() {
    let app = build_router(AppState::new_pilot_staged());

    let req = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/auth/session")
        .header("content-type", "application/json")
        .header("x-forwarded-proto", "https")
        .body(Body::from(
            json!({ "invite_code": "KHED-FARMER-01" }).to_string(),
        ))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    let set_cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap();
    assert!(set_cookie.contains("HttpOnly"));
    assert!(set_cookie.contains("SameSite=Lax"));
    assert!(set_cookie.contains("Secure"));

    // Invalid invite code rejected with 401
    let (status, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/auth/session",
        Some(json!({ "invite_code": "INVALID-CODE" })),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Logout clears session cookie
    let logout_req = Request::builder()
        .method(Method::DELETE)
        .uri("/api/v1/auth/session")
        .body(Body::empty())
        .unwrap();
    let logout_resp = app.clone().oneshot(logout_req).await.unwrap();
    assert_eq!(logout_resp.status(), StatusCode::OK);
    let cleared = logout_resp
        .headers()
        .get(header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap();
    assert!(cleared.contains("Max-Age=0"));
}

async fn send_json_with_idempotency_key(
    app: &axum::Router,
    method: Method,
    uri: &str,
    cookie: &str,
    idempotency_key: &str,
    body: Value,
) -> (StatusCode, Value, Option<String>) {
    let req = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json")
        .header(header::COOKIE, cookie)
        .header("idempotency-key", idempotency_key)
        .body(Body::from(body.to_string()))
        .unwrap();

    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let replayed = resp
        .headers()
        .get("x-idempotent-replayed")
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let json_val: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({}));
    (status, json_val, replayed)
}

#[tokio::test]
async fn idempotency_key_deduplicates_retried_post_and_put_requests() {
    let app = build_router(AppState::new_pilot_staged());

    let farmer = sign_in(&app, "KHED-FARMER-01").await;
    let ops = sign_in(&app, "KHED-OPS-DPO").await;

    // 1. Two identical POST /api/v1/labour/grievances with the same Idempotency-Key
    let grievance_key = Uuid::new_v4().to_string();
    let grievance_payload = json!({
        "reporter_id": "farmer_pilot_001",
        "reporter_role": "FARMER",
        "crew_id": null,
        "summary": "Drinking water shade needed near plot 4"
    });

    let (status1, body1, replayed1) = send_json_with_idempotency_key(
        &app,
        Method::POST,
        "/api/v1/labour/grievances",
        &farmer,
        &grievance_key,
        grievance_payload.clone(),
    )
    .await;
    assert_eq!(status1, StatusCode::CREATED);
    assert!(replayed1.is_none());

    let (status2, body2, replayed2) = send_json_with_idempotency_key(
        &app,
        Method::POST,
        "/api/v1/labour/grievances",
        &farmer,
        &grievance_key,
        grievance_payload,
    )
    .await;
    assert_eq!(status2, StatusCode::CREATED);
    assert_eq!(replayed2.as_deref(), Some("true"));
    assert_eq!(body1["grievance_id"], body2["grievance_id"]);

    let (list_status, grievances) = send_json_with_cookie(
        &app,
        Method::GET,
        "/api/v1/labour/grievances",
        None,
        Some(&farmer),
    )
    .await;
    assert_eq!(list_status, StatusCode::OK);
    assert_eq!(grievances.as_array().unwrap().len(), 1);

    // 2. Two identical POST /api/v1/consents with the same Idempotency-Key
    let consent_key = Uuid::new_v4().to_string();
    let consent_payload = json!({
        "subject_id": "farmer_pilot_001",
        "actor_id": "farmer_pilot_001",
        "purpose": "LABOUR_BOOKING",
        "recipient": "Sahyadri Harvest Crew",
        "field_scope": ["coarse_village", "work_window"],
        "policy_version": "COUNSEL-DPDP-2026-01",
        "locale": "mr-IN",
        "ttl_days": 30
    });

    let (c_status1, c_body1, c_replayed1) = send_json_with_idempotency_key(
        &app,
        Method::POST,
        "/api/v1/consents",
        &farmer,
        &consent_key,
        consent_payload.clone(),
    )
    .await;
    assert_eq!(c_status1, StatusCode::CREATED);
    assert!(c_replayed1.is_none());

    let (c_status2, c_body2, c_replayed2) = send_json_with_idempotency_key(
        &app,
        Method::POST,
        "/api/v1/consents",
        &farmer,
        &consent_key,
        consent_payload,
    )
    .await;
    assert_eq!(c_status2, StatusCode::CREATED);
    assert_eq!(c_replayed2.as_deref(), Some("true"));
    assert_eq!(c_body1["consent_id"], c_body2["consent_id"]);

    let (cl_status, consents) = send_json_with_cookie(
        &app,
        Method::GET,
        "/api/v1/consents?subject_id=farmer_pilot_001",
        None,
        Some(&farmer),
    )
    .await;
    assert_eq!(cl_status, StatusCode::OK);
    assert_eq!(consents.as_array().unwrap().len(), 1);

    // 3. Two identical PUT /api/v1/ops/retention-policy with the same Idempotency-Key
    let retention_key = Uuid::new_v4().to_string();
    let retention_payload = json!({
        "actor_id": "ops_dpo_khed",
        "reason": "Idempotent retention update",
        "raw_media_days": 45,
        "unverified_drafts_days": 30,
        "transcripts_days": 180,
        "ai_checkpoint_ttl_hours": 24,
        "audit_and_financial_days": 2555
    });

    let (r_status1, r_body1, r_replayed1) = send_json_with_idempotency_key(
        &app,
        Method::PUT,
        "/api/v1/ops/retention-policy",
        &ops,
        &retention_key,
        retention_payload.clone(),
    )
    .await;
    assert_eq!(r_status1, StatusCode::OK);
    assert!(r_replayed1.is_none());

    let (r_status2, r_body2, r_replayed2) = send_json_with_idempotency_key(
        &app,
        Method::PUT,
        "/api/v1/ops/retention-policy",
        &ops,
        &retention_key,
        retention_payload,
    )
    .await;
    assert_eq!(r_status2, StatusCode::OK);
    assert_eq!(r_replayed2.as_deref(), Some("true"));
    assert_eq!(r_body1["policy_version"], r_body2["policy_version"]);
}
