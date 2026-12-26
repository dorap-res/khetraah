use axum::body::Body;
use http::{Method, Request, StatusCode};
use khetraah_api::{build_router, AppState};
use khetraah_contracts::ProblemDetails;
use khetraah_domain::RuntimeEnvironment;
use tower::ServiceExt;

#[tokio::test]
async fn fail_closed_route_stubs_return_501_or_422_rfc9457_problems() {
    let app = build_router(AppState::new(RuntimeEnvironment::Test, None, None));

    // 1. Valid typed POST -> 501 Not Implemented with RFC 9457 ProblemDetails
    let req = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/quotes/q_machine_2/confirm")
        .header("content-type", "application/json")
        .body(Body::from(
            r#"{
                "expected_revision": 2,
                "terms_hash": "demo_hash",
                "acknowledged_total_paise": 270000,
                "plan_revision": 3,
                "confirm_scope": "MACHINE_JOB",
                "consent_id": "consent_demo_confirm"
            }"#,
        ))
        .unwrap();

    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::NOT_IMPLEMENTED);
    assert_eq!(
        resp.headers().get("content-type").unwrap(),
        "application/problem+json"
    );
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let problem: ProblemDetails = serde_json::from_slice(&body).expect("valid RFC 9457 problem");
    assert_eq!(problem.status, 501);
    assert_eq!(problem.code, "NOT_IMPLEMENTED");

    // 2. Invalid JSON body -> 422 Unprocessable Entity with RFC 9457 ProblemDetails
    let bad_req = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/referrals")
        .header("content-type", "application/json")
        .body(Body::from(r#"{"missing_required_fields": true}"#))
        .unwrap();

    let bad_resp = app.clone().oneshot(bad_req).await.unwrap();
    assert_eq!(bad_resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let bad_body = axum::body::to_bytes(bad_resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let bad_problem: ProblemDetails =
        serde_json::from_slice(&bad_body).expect("valid RFC 9457 validation problem");
    assert_eq!(bad_problem.status, 422);
    assert_eq!(bad_problem.code, "VALIDATION_ERROR");

    // 3. Internal AI stub -> 501 Not Implemented
    let ai_req = Request::builder()
        .method(Method::POST)
        .uri("/internal/ai/interpret")
        .header("content-type", "application/json")
        .body(Body::from(
            r#"{"request_id":"req_1","account_id":"acc_1","locale":"mr-IN","payload":{}}"#,
        ))
        .unwrap();
    let ai_resp = app.clone().oneshot(ai_req).await.unwrap();
    assert_eq!(ai_resp.status(), StatusCode::NOT_IMPLEMENTED);

    // 4. Health live -> 200 OK
    let live_req = Request::builder()
        .method(Method::GET)
        .uri("/api/v1/health/live")
        .body(Body::empty())
        .unwrap();
    let live_resp = app.oneshot(live_req).await.unwrap();
    assert_eq!(live_resp.status(), StatusCode::OK);
}
