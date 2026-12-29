"""End-to-end HTTP contract tests for the compliance-gated pilot API."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient

from khetraah_api.main import create_app

CTX = {"region": "MH-PUNE-KHED", "channel": "PWA", "partner_id": "demo_regulated_lender"}


@pytest.fixture(autouse=True)
def _clean_session_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("SESSION_SIGNING_SECRET", "SESSION_COOKIE_SECURE", "APP_ENV"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app())


def send(
    client: TestClient,
    method: str,
    url: str,
    body: Any = None,
    cookie: str | None = None,
    headers: dict[str, str] | None = None,
):
    """Send a request with an explicit cookie only (never the client's cookie jar)."""
    client.cookies.clear()
    all_headers = {"content-type": "application/json", **(headers or {})}
    if cookie is not None:
        all_headers["cookie"] = cookie
    kwargs: dict[str, Any] = {"headers": all_headers}
    if body is not None:
        kwargs["json"] = body
    resp = client.request(method, url, **kwargs)
    client.cookies.clear()
    return resp


def call(client: TestClient, method: str, url: str, body: Any = None, cookie: str | None = None):
    resp = send(client, method, url, body, cookie)
    try:
        payload = resp.json()
    except ValueError:
        payload = {}
    return resp.status_code, payload


def sign_in(client: TestClient, invite_code: str) -> str:
    resp = send(client, "POST", "/api/v1/auth/session", {"invite_code": invite_code})
    assert resp.status_code == 201
    set_cookie = resp.headers["set-cookie"]
    return set_cookie.split(";")[0]


def test_all_fin01_through_fin07_live_endpoints_reject_when_rbi_gate_closed(
    client: TestClient,
) -> None:
    # FIN-01: live lender consent blocked
    status, body = call(
        client,
        "POST",
        "/api/v1/finance/consents",
        {
            "context": CTX,
            "subject_id": "farmer_pilot_001",
            "receipt_id": "rcpt_001",
            "field_scope": ["receipt_ref", "commodity"],
        },
    )
    assert status == 403
    assert body["code"] == "NO_OUTBOUND_REFERRAL"
    assert body["next"] == "USE_MANUAL_HANDOFF_OR_CHECKLIST"
    assert body["type"] == "https://compliance.pilot.internal/problems/no-outbound-referral"
    assert body["trace_id"].startswith("tr_")
    assert body["retryable"] is False

    # FIN-02: truthful fallback checklist, hypothetical calculator and NOT_SUBMITTED handoff succeed
    status, checklist = call(client, "GET", "/api/v1/finance/checklist")
    assert status == 200
    assert checklist["finance_gate_status"] == "NO_OUTBOUND_REFERRAL"
    assert checklist["outbound_referral_enabled"] is False

    status, est = call(
        client,
        "POST",
        "/api/v1/finance/hypothetical-estimate",
        {
            "commodity": "WHEAT",
            "declared_value_paise": 5000000,
            "indicative_ltv_percent": 65,
            "indicative_annual_rate_bps": 950,
            "tenure_days": 180,
        },
    )
    assert status == 200
    assert est["is_hypothetical"] is True
    assert est["is_live_offer"] is False
    assert est["outbound_referral_sent"] is False

    status, handoff = call(
        client,
        "POST",
        "/api/v1/finance/manual-handoff",
        {
            "subject_id": "farmer_pilot_001",
            "warehouse_receipt_ref": "WDRA-MH-901",
            "commodity": "WHEAT",
            "notes": "Self-directed bank visit",
        },
    )
    assert status == 201
    assert handoff["submission_status"] == "NOT_SUBMITTED"
    assert handoff["outbound_referral_sent"] is False
    assert handoff["lender_approval_claimed"] is False

    # FIN-03: live lender offers blocked
    status, body = call(
        client,
        "GET",
        "/api/v1/finance/offers?region=MH-PUNE-KHED&channel=PWA&partner_id=demo_regulated_lender&receipt_id=rcpt_001",
    )
    assert status == 403
    assert body["code"] == "NO_OUTBOUND_REFERRAL"

    # FIN-04: credential collection rejected with 422 before the gate, then gate blocks
    referral = {
        "context": CTX,
        "subject_id": "farmer_pilot_001",
        "receipt_id": "rcpt_001",
        "offer_id": "offer_001",
        "consent_id": str(uuid.uuid4()),
        "acknowledge_offer_terms_hash": "hash_kfs_1",
    }
    status, body = call(
        client,
        "POST",
        "/api/v1/finance/referrals",
        {**referral, "extra_fields": {"upi_pin": "1234"}},
    )
    assert status == 422
    assert body["code"] == "FORBIDDEN_CREDENTIAL_COLLECTION"

    status, body = call(client, "POST", "/api/v1/finance/referrals", referral)
    assert status == 403
    assert body["code"] == "NO_OUTBOUND_REFERRAL"

    # FIN-05: credential collection rejected with 422, then gate blocks
    status, body = call(
        client,
        "POST",
        "/api/v1/finance/referrals/ref_001/handoff",
        {"context": CTX, "subject_id": "farmer_pilot_001", "payload": {"upi_pin": "1234"}},
    )
    assert status == 422
    assert body["code"] == "FORBIDDEN_CREDENTIAL_COLLECTION"

    status, body = call(
        client,
        "POST",
        "/api/v1/finance/referrals/ref_001/handoff",
        {"context": CTX, "subject_id": "farmer_pilot_001", "payload": {}},
    )
    assert status == 403
    assert body["code"] == "NO_OUTBOUND_REFERRAL"

    # FIN-06: live referral withdrawal/retry blocked
    status, body = call(
        client,
        "POST",
        "/api/v1/finance/referrals/ref_001/withdraw",
        {"context": CTX, "actor_id": "farmer_pilot_001", "reason": "Changed mind"},
    )
    assert status == 403
    assert body["code"] == "NO_OUTBOUND_REFERRAL"

    # FIN-07: reconciliation GET and POST sync blocked
    status, body = call(
        client,
        "GET",
        "/api/v1/finance/reconciliation?region=MH-PUNE-KHED&channel=PWA&partner_id=demo_regulated_lender&receipt_id=rcpt_001",
    )
    assert status == 403
    assert body["code"] == "NO_OUTBOUND_REFERRAL"

    status, body = call(client, "POST", "/api/v1/finance/reconciliation/sync", CTX)
    assert status == 403
    assert body["code"] == "NO_OUTBOUND_REFERRAL"

    # Blocked audit events keep each handler's actor, action, entity, outcome and metadata, and
    # 422 credential rejections on FIN-04 / FIN-05 do not record blocked-gate events.
    ops_cookie = sign_in(client, "KHED-OPS-DPO")
    status, audit_events = call(client, "GET", "/api/v1/ops/audit", cookie=ops_cookie)
    assert status == 200
    finance_blocked = [e for e in reversed(audit_events) if e["resource_type"] == "FINANCE"]

    expected = [
        (
            "farmer_pilot_001",
            "finance.fin01_consent_blocked",
            "rcpt_001",
            "FIN-01",
            {"region": "MH-PUNE-KHED", "channel": "PWA"},
        ),
        (
            "system",
            "finance.fin03_offers_blocked",
            "rcpt_001",
            "FIN-03",
            {"region": "MH-PUNE-KHED", "channel": "PWA"},
        ),
        (
            "farmer_pilot_001",
            "finance.fin04_referral_blocked",
            "rcpt_001",
            "FIN-04",
            {"partner_id": "demo_regulated_lender", "outbound_referrals": 0},
        ),
        (
            "farmer_pilot_001",
            "finance.fin05_handoff_blocked",
            "ref_001",
            "FIN-05",
            {"partner_id": "demo_regulated_lender"},
        ),
        (
            "farmer_pilot_001",
            "finance.fin06_withdraw_blocked",
            "ref_001",
            "FIN-06",
            {"reason": "Changed mind"},
        ),
        (
            "ops_finance",
            "finance.fin07_reconciliation_blocked",
            "demo_regulated_lender",
            "FIN-07",
            {},
        ),
        ("ops_finance", "finance.fin07_sync_blocked", "demo_regulated_lender", "FIN-07", {}),
    ]

    assert len(finance_blocked) == len(expected)
    for event, (actor, action, entity_id, req_id, metadata) in zip(
        finance_blocked, expected, strict=True
    ):
        assert event["actor_id"] == actor
        assert event["action"] == action
        assert event["resource_type"] == "FINANCE"
        assert event["resource_id"] == entity_id
        assert event["outcome"] == "BLOCKED_NO_OUTBOUND_REFERRAL"
        assert req_id in event["reason"], f"{action} reason should mention {req_id}"
        assert event["metadata"] == metadata

    fin01 = finance_blocked[0]
    assert fin01["reason"] == (
        "Finance gate closed (FIN-01 blocked: live finance feature flag is hard-closed for "
        "region='MH-PUNE-KHED', channel=Pwa.): NO_OUTBOUND_REFERRAL"
    )


def test_ops_runtime_controls_update_retention_place_legal_hold_and_revoke_partner(
    client: TestClient,
) -> None:
    ops_cookie = sign_in(client, "KHED-OPS-DPO")
    farmer_cookie = sign_in(client, "KHED-FARMER-01")

    # 1. Ops updates DPDP retention windows at runtime (actor derived from session)
    status, policy = call(
        client,
        "PUT",
        "/api/v1/ops/retention-policy",
        {
            "reason": "Counsel updated raw media retention to 21 days",
            "raw_media_days": 21,
            "unverified_drafts_days": 30,
            "transcripts_days": 180,
            "ai_checkpoint_ttl_hours": 12,
            "audit_and_financial_days": 2555,
        },
        ops_cookie,
    )
    assert status == 200
    assert policy["raw_media_days"] == 21
    assert policy["policy_version"] == 2
    assert policy["updated_by"] == "ops_dpo_khed"

    # 2. Ops places legal hold on dispute transcript
    status, hold = call(
        client,
        "POST",
        "/api/v1/ops/legal-holds",
        {
            "subject_id": "farmer_pilot_001",
            "resource_scope": "dispute_case_001",
            "legal_basis": "Open labour wage dispute",
            "plain_language_explanation": "This transcript is kept temporarily to resolve your open wage dispute.",
        },
        ops_cookie,
    )
    assert status == 201
    assert hold["active"] is True
    assert hold["placed_by"] == "ops_dpo_khed"

    # 3. Farmer requests deletion -> eligible items purged, legal hold preserved
    status, report = call(
        client,
        "POST",
        "/api/v1/privacy/deletions",
        {"reason": "Erase my voice recordings and drafts"},
        farmer_cookie,
    )
    assert status == 200
    assert len(report["purged_object_storage_ids"]) >= 2
    assert "transcript_001" in report["preserved_under_legal_hold_ids"]
    assert report["external_erasure_promised"] is False
    assert report["subject_id"] == "farmer_pilot_001"

    # 4. Ops revokes Sarvam AI DPA -> pilot farmer onboarding immediately fails closed
    status, revoked = call(
        client,
        "POST",
        "/api/v1/ops/partners/sarvam_ai/revoke",
        {"reason": "Scheduled DPA audit review"},
        ops_cookie,
    )
    assert status == 200
    assert revoked["status"] == "REVOKED"

    status, blocked_onboard = call(
        client,
        "POST",
        "/api/v1/pilot/farmers/onboard",
        {
            "farmer_id": "farmer_new_002",
            "region": "MH-PUNE-KHED",
            "channel": "PWA",
            "invite_code": "KHED-INVITE-02",
            "dpdp_notice_acknowledged": True,
            "labour_terms_acknowledged": True,
        },
    )
    assert status == 403
    assert blocked_onboard["code"] == "GATE_CLOSED_PARTNER_STATUS"
    assert (
        blocked_onboard["detail"] == "Partner 'sarvam_ai' is Revoked (Scheduled DPA audit review)"
    )


def test_pilot_non_lending_labour_booking_consent_withdrawal_and_grievance_flow(
    client: TestClient,
) -> None:
    farmer_cookie = sign_in(client, "KHED-FARMER-01")

    # 1. Pilot tenant branding is isolated (invite-only, no public KhetRaah store listing)
    status, tenant = call(client, "GET", "/api/v1/config/tenant")
    assert status == 200
    assert tenant["invite_only"] is True
    assert tenant["public_store_listing_enabled"] is False
    assert "khetraah" not in tenant["tenant_brand_name"].lower()

    # 2. Farmer onboards into pilot
    status, onboarded = call(
        client,
        "POST",
        "/api/v1/pilot/farmers/onboard",
        {
            "farmer_id": "farmer_pilot_001",
            "region": "MH-PUNE-KHED",
            "channel": "PWA",
            "invite_code": "KHED-INVITE-01",
            "dpdp_notice_acknowledged": True,
            "labour_terms_acknowledged": True,
        },
    )
    assert status == 201
    assert onboarded["status"] == "ONBOARDED_PILOT"
    assert onboarded["sarvam_dpa_ref"] == "DPA-SARVAM-2026-01"
    assert onboarded["cloud_dpa_ref"] == "DPA-CLOUD-IN-2026-01"

    # 3. Farmer grants explicit consent for labour booking (session derives actor/subject)
    status, consent = call(
        client,
        "POST",
        "/api/v1/consents",
        {
            "purpose": "LABOUR_BOOKING",
            "recipient": "Khed Verified Harvest Crew A",
            "field_scope": ["coarse_village", "work_window"],
            "policy_version": "COUNSEL-DPDP-2026-01",
            "locale": "mr-IN",
            "ttl_days": 30,
        },
        farmer_cookie,
    )
    assert status == 201
    assert consent["subject_id"] == "farmer_pilot_001"
    assert consent["actor_id"] == "farmer_pilot_001"
    assert consent["status"] == "ACTIVE"
    consent_id = consent["consent_id"]

    # 4. List verified crews and dispatch
    status, crews = call(client, "GET", "/api/v1/labour/crews", cookie=farmer_cookie)
    assert status == 200
    crew_id = crews[0]["crew_id"]

    dispatch_body = {
        "crew_id": crew_id,
        "region": "MH-PUNE-KHED",
        "channel": "PWA",
        "workers_requested": 4,
        "consent_id": consent_id,
        "labour_disclaimer_acknowledged": True,
        "continuous_location_surveillance": False,
    }
    status, dispatch = call(client, "POST", "/api/v1/labour/dispatch", dispatch_body, farmer_cookie)
    assert status == 201
    assert dispatch["farmer_id"] == "farmer_pilot_001"
    assert dispatch["total_wage_paise"] == 200000
    assert dispatch["surveillance_policy"] == "NO_CONTINUOUS_LOCATION_SURVEILLANCE"
    assert dispatch["status"] == "AWAITING_PROVIDER_ACCEPTANCE"

    # 5. Submit non-retaliatory worker grievance
    status, grievance = call(
        client,
        "POST",
        "/api/v1/labour/grievances",
        {
            "reporter_role": "WORKER",
            "crew_id": crew_id,
            "summary": "Drinking water shade was missing at field site",
        },
        farmer_cookie,
    )
    assert status == 201
    assert grievance["anti_retaliation_protected"] is True
    assert grievance["reporter_id"] == "farmer_pilot_001"

    # 6. Farmer withdraws consent -> later dispatch with same consent is blocked
    status, withdrawn = call(
        client,
        "POST",
        f"/api/v1/consents/{consent_id}/withdraw",
        {"reason": "Stop sharing my details"},
        farmer_cookie,
    )
    assert status == 200
    assert withdrawn["future_sharing_blocked"] is True
    assert withdrawn["external_erasure_promised"] is False
    assert withdrawn["consent"]["status"] == "WITHDRAWN"

    status, blocked_dispatch = call(
        client,
        "POST",
        "/api/v1/labour/dispatch",
        {**dispatch_body, "workers_requested": 2},
        farmer_cookie,
    )
    assert status == 403
    assert blocked_dispatch["code"] == "CONSENT_WITHDRAWN"


def test_ops_endpoints_reject_unauthenticated_with_401_and_farmer_with_403(
    client: TestClient,
) -> None:
    farmer_cookie = sign_in(client, "KHED-FARMER-01")

    retention_body = {
        "actor_id": "spoofed_ops_admin",
        "reason": "Unauthorized update attempt",
        "raw_media_days": 15,
        "unverified_drafts_days": 15,
        "transcripts_days": 90,
        "ai_checkpoint_ttl_hours": 12,
        "audit_and_financial_days": 2555,
    }
    revoke_body = {"actor_id": "spoofed_ops_admin", "reason": "Unauthorized revoke attempt"}
    hold_body = {
        "actor_id": "spoofed_ops_admin",
        "subject_id": "farmer_pilot_001",
        "resource_scope": "dispute_case_001",
        "legal_basis": "Unauthorized hold",
        "plain_language_explanation": "Unauthorized hold",
    }
    cases = [
        ("GET", "/api/v1/ops/compliance", None),
        ("GET", "/api/v1/ops/audit", None),
        ("PUT", "/api/v1/ops/retention-policy", retention_body),
        ("POST", "/api/v1/ops/partners/sarvam_ai/revoke", revoke_body),
        ("POST", "/api/v1/ops/legal-holds", hold_body),
    ]

    for method, path, body in cases:
        status, resp = call(client, method, path, body)
        assert status == 401, f"expected 401 for unauthenticated {method} {path}"
        assert resp["code"] == "UNAUTHENTICATED"
        assert resp["next"] == "SIGN_IN_AT_START"

    for method, path, body in cases:
        status, resp = call(client, method, path, body, farmer_cookie)
        assert status == 403, f"expected 403 for farmer {method} {path}"
        assert resp["code"] == "INSUFFICIENT_ROLE"


def test_farmer_endpoints_require_session_and_ignore_spoofed_identity(client: TestClient) -> None:
    for method, path, body in [
        ("GET", "/api/v1/consents", None),
        ("GET", "/api/v1/labour/crews", None),
        ("POST", "/api/v1/privacy/export", {"subject_id": "farmer_pilot_001"}),
    ]:
        status, _ = call(client, method, path, body)
        assert status == 401

    farmer1 = sign_in(client, "KHED-FARMER-01")
    farmer2 = sign_in(client, "KHED-FARMER-02")
    ops = sign_in(client, "KHED-OPS-ADMIN")

    status, consent = call(
        client,
        "POST",
        "/api/v1/consents",
        {
            "subject_id": "farmer_pilot_002",
            "actor_id": "ops_compliance_admin",
            "purpose": "LABOUR_BOOKING",
            "recipient": "Khed Verified Harvest Crew A",
            "field_scope": ["coarse_village"],
            "policy_version": "COUNSEL-DPDP-2026-01",
            "locale": "mr-IN",
            "ttl_days": 30,
        },
        farmer1,
    )
    assert status == 201
    assert consent["subject_id"] == "farmer_pilot_001"
    assert consent["actor_id"] == "farmer_pilot_001"
    consent_id = consent["consent_id"]

    # Farmer 2 cannot read or withdraw Farmer 1's consent
    status, f2_consents = call(
        client, "GET", "/api/v1/consents?subject_id=farmer_pilot_001", cookie=farmer2
    )
    assert status == 200
    assert f2_consents == []

    status, body = call(
        client,
        "POST",
        f"/api/v1/consents/{consent_id}/withdraw",
        {"reason": "Attempted cross-farmer withdrawal"},
        farmer2,
    )
    assert status == 403
    assert body["code"] == "INSUFFICIENT_ROLE"

    # Ops can filter consents by subject
    status, ops_view = call(
        client, "GET", "/api/v1/consents?subject_id=farmer_pilot_001", cookie=ops
    )
    assert status == 200
    assert [c["consent_id"] for c in ops_view] == [consent_id]

    # Ops audit log records the verified ops actor (never the spoofed actor_id)
    status, _ = call(
        client,
        "PUT",
        "/api/v1/ops/retention-policy",
        {
            "actor_id": "spoofed_actor",
            "reason": "Audit verification",
            "raw_media_days": 25,
            "unverified_drafts_days": 30,
            "transcripts_days": 180,
            "ai_checkpoint_ttl_hours": 24,
            "audit_and_financial_days": 2555,
        },
        ops,
    )
    assert status == 200

    status, audit_events = call(client, "GET", "/api/v1/ops/audit", cookie=ops)
    assert status == 200
    latest = audit_events[0]
    assert latest["action"] == "ops.retention_policy_updated"
    assert latest["actor_id"] == "ops_compliance_admin"


def test_session_cookie_sets_security_flags_and_logout_clears_cookie(client: TestClient) -> None:
    resp = send(
        client,
        "POST",
        "/api/v1/auth/session",
        {"invite_code": "KHED-FARMER-01"},
        headers={"x-forwarded-proto": "https"},
    )
    assert resp.status_code == 201
    set_cookie = resp.headers["set-cookie"]
    assert set_cookie.startswith("khetraah_session=")
    assert "HttpOnly" in set_cookie
    assert "SameSite=Lax" in set_cookie
    assert "Secure" in set_cookie
    assert "Max-Age=28800" in set_cookie
    session = resp.json()
    assert session["authenticated"] is True
    assert session["session"]["actor_id"] == "farmer_pilot_001"
    assert session["session"]["role"] == "FARMER"

    # Session introspection with the issued cookie
    cookie = set_cookie.split(";")[0]
    status, current = call(client, "GET", "/api/v1/auth/session", cookie=cookie)
    assert status == 200
    assert current["session"]["display_name"] == "Ramesh Patil"

    # Invalid invite code rejected with 401
    status, body = call(client, "POST", "/api/v1/auth/session", {"invite_code": "INVALID-CODE"})
    assert status == 401
    assert body["code"] == "UNAUTHENTICATED"

    # Logout clears session cookie and omits the session field
    for method, path in [("DELETE", "/api/v1/auth/session"), ("POST", "/api/v1/auth/logout")]:
        logout = send(client, method, path)
        assert logout.status_code == 200
        assert "Max-Age=0" in logout.headers["set-cookie"]
        assert logout.json() == {"authenticated": False}


def test_idempotency_key_deduplicates_retried_post_and_put_requests(client: TestClient) -> None:
    farmer = sign_in(client, "KHED-FARMER-01")
    ops = sign_in(client, "KHED-OPS-DPO")

    def with_key(method: str, url: str, cookie: str, key: str, body: Any):
        resp = send(client, method, url, body, cookie, {"idempotency-key": key})
        return resp.status_code, resp.json(), resp.headers.get("x-idempotent-replayed")

    # 1. Grievances
    grievance_key = str(uuid.uuid4())
    grievance_payload = {
        "reporter_id": "farmer_pilot_001",
        "reporter_role": "FARMER",
        "crew_id": None,
        "summary": "Drinking water shade needed near plot 4",
    }
    status1, body1, replayed1 = with_key(
        "POST", "/api/v1/labour/grievances", farmer, grievance_key, grievance_payload
    )
    assert status1 == 201
    assert replayed1 is None
    status2, body2, replayed2 = with_key(
        "POST", "/api/v1/labour/grievances", farmer, grievance_key, grievance_payload
    )
    assert status2 == 201
    assert replayed2 == "true"
    assert body1["grievance_id"] == body2["grievance_id"]

    status, grievances = call(client, "GET", "/api/v1/labour/grievances", cookie=farmer)
    assert status == 200
    assert len(grievances) == 1

    # 2. Consents
    consent_key = str(uuid.uuid4())
    consent_payload = {
        "subject_id": "farmer_pilot_001",
        "actor_id": "farmer_pilot_001",
        "purpose": "LABOUR_BOOKING",
        "recipient": "Sahyadri Harvest Crew",
        "field_scope": ["coarse_village", "work_window"],
        "policy_version": "COUNSEL-DPDP-2026-01",
        "locale": "mr-IN",
        "ttl_days": 30,
    }
    c_status1, c_body1, c_replayed1 = with_key(
        "POST", "/api/v1/consents", farmer, consent_key, consent_payload
    )
    assert c_status1 == 201
    assert c_replayed1 is None
    c_status2, c_body2, c_replayed2 = with_key(
        "POST", "/api/v1/consents", farmer, consent_key, consent_payload
    )
    assert c_status2 == 201
    assert c_replayed2 == "true"
    assert c_body1["consent_id"] == c_body2["consent_id"]

    status, consents = call(
        client, "GET", "/api/v1/consents?subject_id=farmer_pilot_001", cookie=farmer
    )
    assert status == 200
    assert len(consents) == 1

    # 3. Retention policy PUT
    retention_key = str(uuid.uuid4())
    retention_payload = {
        "actor_id": "ops_dpo_khed",
        "reason": "Idempotent retention update",
        "raw_media_days": 45,
        "unverified_drafts_days": 30,
        "transcripts_days": 180,
        "ai_checkpoint_ttl_hours": 24,
        "audit_and_financial_days": 2555,
    }
    r_status1, r_body1, r_replayed1 = with_key(
        "PUT", "/api/v1/ops/retention-policy", ops, retention_key, retention_payload
    )
    assert r_status1 == 200
    assert r_replayed1 is None
    r_status2, r_body2, r_replayed2 = with_key(
        "PUT", "/api/v1/ops/retention-policy", ops, retention_key, retention_payload
    )
    assert r_status2 == 200
    assert r_replayed2 == "true"
    assert r_body1["policy_version"] == r_body2["policy_version"]

    # Same key from a different actor is not replayed (keys are scoped per role + actor)
    farmer2 = sign_in(client, "KHED-FARMER-02")
    status3, body3, replayed3 = with_key(
        "POST", "/api/v1/labour/grievances", farmer2, grievance_key, grievance_payload
    )
    assert status3 == 201
    assert replayed3 is None
    assert body3["grievance_id"] != body1["grievance_id"]
    assert body3["reporter_id"] == "farmer_pilot_002"
