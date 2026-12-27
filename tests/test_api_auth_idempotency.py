"""Session token, cookie, idempotency cache and HTTP error-contract tests."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import APIRouter
from fastapi.testclient import TestClient

from khetraah_api.auth import (
    DEV_FALLBACK_SECRET,
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    extract_verified_session,
    resolve_pilot_invite_code,
    should_set_secure_cookie,
    sign_session_token,
    verify_session_token,
)
from khetraah_api.contracts import SessionRole
from khetraah_api.idempotency import CachedResponse, IdempotencyStore
from khetraah_api.main import create_app


@pytest.fixture(autouse=True)
def _clean_session_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("SESSION_SIGNING_SECRET", "SESSION_COOKIE_SECURE", "APP_ENV"):
        monkeypatch.delenv(name, raising=False)


# --- Session tokens ------------------------------------------------------------------------


def test_sign_and_verify_session_token_roundtrip_and_tamper_rejection() -> None:
    now = datetime.now(UTC)
    identity = resolve_pilot_invite_code("KHED-FARMER-01", now)
    assert identity is not None
    token = sign_session_token(identity, "test-secret")

    verified = verify_session_token(token, "test-secret", now)
    assert verified is not None
    assert verified.actor_id == "farmer_pilot_001"
    assert verified.role == SessionRole.FARMER

    assert verify_session_token(token, "wrong-secret", now) is None
    future = now + timedelta(seconds=SESSION_TTL_SECONDS + 10)
    assert verify_session_token(token, "test-secret", future) is None
    assert verify_session_token(f"{token}a", "test-secret", now) is None
    assert verify_session_token(f"{token}.extra", "test-secret", now) is None
    assert verify_session_token("no-dot", "test-secret", now) is None
    assert verify_session_token(".sig", "test-secret", now) is None


def test_token_format_is_hmac_sha256_over_base64url_payload() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    identity = resolve_pilot_invite_code("khed-ops-dpo ", now)
    assert identity is not None and identity.role == SessionRole.OPS
    token = sign_session_token(identity, "s3cret")
    payload_b64, sig_b64 = token.split(".")
    assert "=" not in token
    payload = json.loads(base64.urlsafe_b64decode(payload_b64 + "=" * (-len(payload_b64) % 4)))
    assert list(payload) == ["actor_id", "display_name", "location", "role", "exp"]
    assert payload["role"] == "OPS"
    assert payload["exp"] == int((now + timedelta(seconds=SESSION_TTL_SECONDS)).timestamp())
    expected_sig = hmac.new(b"s3cret", payload_b64.encode(), hashlib.sha256).digest()
    assert base64.urlsafe_b64decode(sig_b64 + "=" * (-len(sig_b64) % 4)) == expected_sig


def test_forged_payload_with_valid_signature_shape_is_rejected() -> None:
    now = datetime.now(UTC)
    farmer = resolve_pilot_invite_code("KHED-FARMER-01", now)
    assert farmer is not None
    token = sign_session_token(farmer, DEV_FALLBACK_SECRET)
    _, sig = token.split(".")
    forged_payload = base64.urlsafe_b64encode(
        json.dumps(
            {**json.loads(base64.urlsafe_b64decode(token.split(".")[0] + "==")), "role": "OPS"}
        ).encode()
    ).rstrip(b"=")
    assert (
        verify_session_token(f"{forged_payload.decode()}.{sig}", DEV_FALLBACK_SECRET, now) is None
    )


def test_unknown_invite_codes_resolve_to_none() -> None:
    now = datetime.now(UTC)
    assert resolve_pilot_invite_code("", now) is None
    assert resolve_pilot_invite_code("KHED-FARMER-99", now) is None


def test_cookie_extraction_scans_all_pairs_and_headers(monkeypatch: pytest.MonkeyPatch) -> None:
    now = datetime.now(UTC)
    identity = resolve_pilot_invite_code("KHED-FARMER-02", now)
    assert identity is not None
    token = sign_session_token(identity, DEV_FALLBACK_SECRET)
    headers = ["theme=dark; khetraah_session=bogus", f"a=b; {SESSION_COOKIE_NAME}={token}"]
    found = extract_verified_session(headers, now)
    assert found is not None and found.actor_id == "farmer_pilot_002"
    assert extract_verified_session(["khetraah_session=bogus"], now) is None

    monkeypatch.setenv("SESSION_SIGNING_SECRET", "rotated")
    assert extract_verified_session(headers, now) is None


def test_secure_cookie_policy(monkeypatch: pytest.MonkeyPatch) -> None:
    assert should_set_secure_cookie({}) is False
    assert should_set_secure_cookie({"x-forwarded-proto": "HTTPS"}) is True
    monkeypatch.setenv("APP_ENV", "preprod")
    assert should_set_secure_cookie({}) is True
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "false")
    assert should_set_secure_cookie({"x-forwarded-proto": "https"}) is False
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "1")
    assert should_set_secure_cookie({}) is True


# --- Idempotency store ---------------------------------------------------------------------


def _cached() -> CachedResponse:
    return CachedResponse(201, b"application/json", b'{"ok":true}')


def test_bounded_cache_evicts_oldest_entry() -> None:
    store = IdempotencyStore(max_entries=2, ttl_seconds=60)
    k1 = ("POST", "/api/v1/consents", "key-1")
    k2 = ("POST", "/api/v1/consents", "key-2")
    k3 = ("POST", "/api/v1/consents", "key-3")
    store.store(k1, _cached())
    store.store(k2, _cached())
    assert len(store) == 2
    store.store(k3, _cached())
    assert len(store) == 2
    assert store.lookup(k1) is None
    assert store.lookup(k2) is not None
    assert store.lookup(k3) is not None


def test_expired_entries_are_pruned_after_ttl() -> None:
    store = IdempotencyStore(max_entries=8, ttl_seconds=0.02)
    key = ("POST", "/api/v1/labour/grievances", "ttl-key")
    store.store(key, _cached())
    assert store.lookup(key) is not None
    time.sleep(0.03)
    assert store.lookup(key) is None
    assert len(store) == 0


# --- HTTP-level idempotency scoping ----------------------------------------------------------


def _app_with_probe_routes() -> tuple[TestClient, dict[str, int]]:
    counter = {"assistant": 0, "boom": 0}
    app = create_app()
    probe = APIRouter()

    @probe.post("/api/v1/assistant/probe")
    def assistant_probe() -> dict[str, int]:
        counter["assistant"] += 1
        return {"n": counter["assistant"]}

    @probe.post("/api/v1/probe/boom")
    def boom() -> None:
        counter["boom"] += 1
        raise RuntimeError("transient")

    app.include_router(probe)
    return TestClient(app, raise_server_exceptions=False), counter


def _login(client: TestClient, code: str = "KHED-FARMER-01") -> str:
    resp = client.post("/api/v1/auth/session", json={"invite_code": code})
    client.cookies.clear()
    return resp.headers["set-cookie"].split(";")[0]


def test_assistant_routes_and_server_errors_are_never_replayed() -> None:
    client, counter = _app_with_probe_routes()
    cookie = _login(client)
    headers = {"cookie": cookie, "idempotency-key": "same-key"}

    first = client.post("/api/v1/assistant/probe", headers=headers)
    second = client.post("/api/v1/assistant/probe", headers=headers)
    assert (first.json(), second.json()) == ({"n": 1}, {"n": 2})
    assert "x-idempotent-replayed" not in second.headers

    for _ in range(2):
        assert client.post("/api/v1/probe/boom", headers=headers).status_code == 500
    assert counter["boom"] == 2


def test_requests_without_session_or_key_are_not_cached() -> None:
    client = TestClient(create_app())
    body = {
        "commodity": "WHEAT",
        "declared_value_paise": 1000,
        "indicative_ltv_percent": 50,
        "indicative_annual_rate_bps": 900,
        "tenure_days": 90,
    }
    # Unauthenticated retries are executed each time (no replay header).
    for _ in range(2):
        resp = client.post(
            "/api/v1/finance/manual-handoff",
            json={"subject_id": "f1", "commodity": "WHEAT"},
            headers={"idempotency-key": "k"},
        )
        assert resp.status_code == 201
        assert "x-idempotent-replayed" not in resp.headers
    # Auth endpoints are never replayed even with a session and key.
    cookie = _login(client)
    for _ in range(2):
        resp = client.post(
            "/api/v1/auth/session",
            json={"invite_code": "KHED-FARMER-01"},
            headers={"cookie": cookie, "idempotency-key": "k"},
        )
        client.cookies.clear()
        assert "set-cookie" in resp.headers
        assert "x-idempotent-replayed" not in resp.headers
    assert client.post("/api/v1/finance/hypothetical-estimate", json=body).status_code == 200


def test_deterministic_client_errors_are_replayed() -> None:
    client = TestClient(create_app())
    cookie = _login(client)
    headers = {"cookie": cookie, "idempotency-key": "grievance-empty"}
    body = {"reporter_role": "FARMER", "summary": "  "}
    first = client.post("/api/v1/labour/grievances", json=body, headers=headers)
    second = client.post("/api/v1/labour/grievances", json=body, headers=headers)
    assert first.status_code == second.status_code == 422
    assert second.headers.get("x-idempotent-replayed") == "true"
    assert first.json()["trace_id"] == second.json()["trace_id"]


# --- Error contract, CORS, misc. --------------------------------------------------------------


def test_request_validation_errors_use_problem_details() -> None:
    client = TestClient(create_app())
    resp = client.post(
        "/api/v1/finance/hypothetical-estimate",
        json={"commodity": "WHEAT", "declared_value_paise": "5000"},
    )
    assert resp.status_code == 422
    body = resp.json()
    assert body["code"] == "VALIDATION_ERROR"
    assert body["type"] == "https://compliance.pilot.internal/problems/validation-error"
    assert "next" not in body

    malformed = client.post(
        "/api/v1/finance/hypothetical-estimate",
        content=b"{not json",
        headers={"content-type": "application/json"},
    )
    assert malformed.status_code == 400
    assert malformed.json()["code"] == "VALIDATION_ERROR"

    # u8 range and strict booleans are enforced.
    out_of_range = client.post(
        "/api/v1/finance/hypothetical-estimate",
        json={
            "commodity": "WHEAT",
            "declared_value_paise": 1,
            "indicative_ltv_percent": 300,
            "indicative_annual_rate_bps": 1,
            "tenure_days": 1,
        },
    )
    assert out_of_range.status_code == 422
    strict_bool = client.post(
        "/api/v1/pilot/farmers/onboard",
        json={
            "farmer_id": "f",
            "region": "MH-PUNE-KHED",
            "channel": "PWA",
            "invite_code": "X",
            "dpdp_notice_acknowledged": "yes",
            "labour_terms_acknowledged": True,
        },
    )
    assert strict_bool.status_code == 422


def test_health_and_ai_policy_guard_over_http() -> None:
    client = TestClient(create_app())
    assert client.get("/health/live").json() == {"status": "ok"}
    status = client.post(
        "/api/v1/policy/ai-action/check",
        json={
            "actor_model_id": "sarvam-m",
            "action": "AUTOMATED_LENDING_DECISION",
            "subject_id": "f",
        },
    )
    assert status.status_code == 403
    assert status.json()["code"] == "AI_DECISION_BLOCKED"
    assert status.json()["next"] == "REQUIRE_HUMAN_AUTHORIZATION"


def test_cors_allows_local_origins_with_credentials_only() -> None:
    client = TestClient(create_app())
    preflight = {
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,idempotency-key",
    }
    ok = client.options(
        "/api/v1/consents", headers={"origin": "http://localhost:3000", **preflight}
    )
    assert ok.status_code == 200
    assert ok.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert ok.headers["access-control-allow-credentials"] == "true"

    denied = client.options(
        "/api/v1/consents", headers={"origin": "https://evil.example", **preflight}
    )
    assert "access-control-allow-origin" not in denied.headers


def test_allowed_origins_env_extends_cors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://pilot.khed-fpo.internal, https://other.example")
    client = TestClient(create_app())
    resp = client.get("/health/live", headers={"origin": "https://pilot.khed-fpo.internal"})
    assert resp.headers["access-control-allow-origin"] == "https://pilot.khed-fpo.internal"


def test_ops_compliance_snapshot_and_feature_flag_audit() -> None:
    client = TestClient(create_app())
    ops = _login(client, "KHED-OPS-ADMIN")
    snap = client.get("/api/v1/ops/compliance", headers={"cookie": ops}).json()
    assert [a["gate_key"] for a in snap["approvals"]] == [
        "LOCAL_LABOUR_TERMS",
        "PILOT_DPDP_NOTICES",
        "RBI_LENDING_COUNSEL",
        "RBI_REGULATED_ENTITY_CONTRACT",
        "TRADEMARK_AND_DOMAIN_CLEARANCE",
    ]

    blocked = client.put(
        "/api/v1/ops/feature-flags",
        json={
            "region": "MH-PUNE-KHED",
            "category": "FINANCE",
            "channel": "PWA",
            "enabled": True,
            "reason": "premature",
        },
        headers={"cookie": ops},
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "NO_OUTBOUND_REFERRAL"

    disabled = client.put(
        "/api/v1/ops/feature-flags",
        json={
            "region": "MH-PUNE-KHED",
            "category": "LABOUR",
            "channel": "PWA",
            "enabled": False,
            "reason": "Monsoon pause",
        },
        headers={"cookie": ops},
    )
    assert disabled.status_code == 200
    assert disabled.json()["updated_by"] == "ops_compliance_admin"
    latest = client.get("/api/v1/ops/audit", headers={"cookie": ops}).json()[0]
    assert latest["resource_id"] == "MH-PUNE-KHED:Labour:Pwa"
    assert latest["outcome"] == "DISABLED"


def test_ops_approval_legal_hold_release_and_crew_onboarding() -> None:
    client = TestClient(create_app())
    ops = _login(client, "KHED-OPS-DPO")
    farmer = _login(client, "KHED-FARMER-01")
    expires = (datetime.now(UTC) + timedelta(days=30)).isoformat()

    approval = client.post(
        "/api/v1/ops/approvals",
        json={
            "gate_key": "TRADEMARK_AND_DOMAIN_CLEARANCE",
            "status": "APPROVED",
            "approver_name": "IP Counsel",
            "approver_role": "TRADEMARK_COUNSEL",
            "document_ref": "TM-2026-01",
            "expires_at": expires,
        },
        headers={"cookie": ops},
    )
    assert approval.status_code == 201
    assert approval.json()["signed_at"] is not None
    latest = client.get("/api/v1/ops/audit", headers={"cookie": ops}).json()[0]
    assert latest["resource_id"] == "TrademarkAndDomainClearance"
    assert latest["outcome"] == "Approved"
    assert latest["reason"] == "Recorded approval reference TM-2026-01"
    assert client.get("/api/v1/config/tenant").json()["trademark_clearance_approved"] is True

    hold = client.post(
        "/api/v1/ops/legal-holds",
        json={
            "subject_id": "farmer_pilot_001",
            "resource_scope": "*",
            "legal_basis": "Investigation",
            "plain_language_explanation": "Everything is preserved during the investigation.",
        },
        headers={"cookie": ops},
    ).json()
    report = client.post(
        "/api/v1/privacy/deletions", json={"reason": "erase"}, headers={"cookie": farmer}
    ).json()
    assert report["purged_object_storage_ids"] == []
    released = client.post(
        f"/api/v1/ops/legal-holds/{hold['hold_id']}/release",
        json={"reason": "closed"},
        headers={"cookie": ops},
    )
    assert released.status_code == 200
    assert released.json()["released_by"] == "ops_dpo_khed"
    missing = client.post(
        "/api/v1/ops/legal-holds/00000000-0000-0000-0000-000000000000/release",
        json={"reason": "closed"},
        headers={"cookie": ops},
    )
    assert missing.status_code == 404
    assert missing.json()["code"] == "NOT_FOUND"

    crew_body = {
        "crew_name": "Khed Crew B",
        "region": "MH-PUNE-KHED",
        "capacity": 3,
        "wage_paise": 47_000,
        "statutory_min_wage_paise": 45_000,
        "all_workers_adult_verified": True,
        "continuous_location_surveillance": False,
        "accepted_labour_terms_version": "",
    }
    assert (
        client.post("/api/v1/labour/crews", json=crew_body, headers={"cookie": farmer}).status_code
        == 403
    )
    crew = client.post("/api/v1/labour/crews", json=crew_body, headers={"cookie": ops})
    assert crew.status_code == 201
    assert crew.json()["labour_terms_version"] == "COUNSEL-LAB-2026-01"
    crews = client.get("/api/v1/labour/crews", headers={"cookie": farmer}).json()
    assert len(crews) == 2

    revoke_source = client.post(
        "/api/v1/ops/sources/soil_rules_mh_v1/revoke",
        json={"reason": "Outdated"},
        headers={"cookie": ops},
    )
    assert revoke_source.json()["status"] == "REVOKED"
    unknown = client.post(
        "/api/v1/ops/partners/nope/revoke", json={"reason": "x"}, headers={"cookie": ops}
    )
    assert unknown.status_code == 404

    policy = client.get("/api/v1/privacy/retention-policy", headers={"cookie": farmer})
    assert policy.status_code == 200
    assert policy.json()["policy_version"] == 1
    export = client.post("/api/v1/privacy/export", json={}, headers={"cookie": farmer}).json()
    assert export["subject_id"] == "farmer_pilot_001"


def test_farmer_session_scopes_manual_handoff_and_grievance_listing() -> None:
    client = TestClient(create_app())
    farmer = _login(client, "KHED-FARMER-02")
    ops = _login(client, "KHED-OPS-DPO")
    receipt = client.post(
        "/api/v1/finance/manual-handoff",
        json={"subject_id": "farmer_pilot_001", "commodity": "SOYBEAN"},
        headers={"cookie": farmer},
    )
    assert receipt.status_code == 201
    audit = client.get("/api/v1/ops/audit", headers={"cookie": ops}).json()
    assert audit[0]["action"] == "finance.manual_handoff_generated"
    assert audit[0]["actor_id"] == "farmer_pilot_002"

    client.post(
        "/api/v1/labour/grievances",
        json={"reporter_role": "FARMER", "summary": "Late arrival"},
        headers={"cookie": ops},
    )
    assert client.get("/api/v1/labour/grievances", headers={"cookie": farmer}).json() == []
    assert len(client.get("/api/v1/labour/grievances", headers={"cookie": ops}).json()) == 1
