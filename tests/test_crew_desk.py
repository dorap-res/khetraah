"""Two farmers competing for the same crew without an AI provider."""

import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from khetraah_api.labour import work_day
from khetraah_api.main import create_app
from khetraah_api.timeutil import utc_now

FARMER = "/api/v1/labour/dispatches"
DESK = "/api/v1/ops/crew-requests"
CREWS = "/api/v1/labour/crews"
DISPATCH = "/api/v1/labour/dispatch"


@pytest.fixture
def clients(monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    app = create_app()
    with TestClient(app) as first, TestClient(app) as second, TestClient(app) as staff:
        for client, code in [
            (first, "KHED-FARMER-01"),
            (second, "KHED-FARMER-02"),
            (staff, "KHED-OPS-DPO"),
        ]:
            assert client.post("/api/v1/auth/session", json={"invite_code": code}).is_success
        yield first, second, staff


def payload(client, workers=4, **permission):
    crew = client.get(CREWS).json()[0]
    config = client.get("/api/v1/assistant/ui").json()
    grant = client.post(
        "/api/v1/consents",
        json={
            **config["booking_consent"],
            "recipient": crew["crew_name"],
            "locale": "en-IN",
            **permission,
        },
    )
    assert grant.is_success
    return {
        "crew_id": crew["crew_id"],
        "workers_requested": workers,
        "channel": "PWA",
        "region": crew["region"],
        "consent_id": grant.json()["consent_id"],
        "labour_disclaimer_acknowledged": True,
        "continuous_location_surveillance": False,
        "work_date": str(work_day(utc_now()) + timedelta(days=1)),
        "quoted_wage_paise": crew["wage_paise"],
    }


def reply(client, item, decision="ACCEPTED", reference="Cooperative register 21"):
    return client.post(
        f"{DESK}/{item['dispatch_id']}/reply", json={"decision": decision, "reference": reference}
    )


def test_queue_pending_is_not_reserved_acceptance_is_atomic(clients):
    first, second, staff = clients
    a = payload(first)
    key = {"Idempotency-Key": str(uuid.uuid4())}
    first_result = first.post(DISPATCH, json=a, headers=key)
    assert first_result.status_code == 201
    job = first_result.json()
    assert job["total_wage_paise"] == 4 * a["quoted_wage_paise"]
    assert first.post(DISPATCH, json=a, headers=key).json() == job
    assert first.post(DISPATCH, json=a).status_code == 422
    b = payload(second)
    other = second.post(DISPATCH, json=b).json()
    assert first.get(FARMER).json() == [job]
    assert second.get(FARMER).json() == [other]
    assert len(staff.get(DESK).json()) == 2
    assert first.get(CREWS).json()[0]["confirmed_by_date"] == {}
    assert first.get(DESK).status_code == 403
    assert reply(first, job).status_code == 403
    assert reply(staff, job, reference="   ").status_code == 422
    assert reply(staff, job).json()["status"] == "ACCEPTED"
    assert reply(staff, job, "DECLINED").status_code == 422
    assert reply(staff, other).status_code == 422
    assert second.get(CREWS).json()[0]["confirmed_by_date"] == {a["work_date"]: 4}
    assert reply(staff, other, "DECLINED").json()["status"] == "DECLINED"
    assert staff.get(DESK).json() == []
    assert first.get(FARMER).json()[0]["status"] == "ACCEPTED"
    assert second.get(FARMER).json()[0]["status"] == "DECLINED"
    assert second.post(DISPATCH, json=b).status_code == 422
    assert second.post(
        DISPATCH, json={**b, "work_date": str(work_day(utc_now()) + timedelta(days=2))}
    ).is_success
    events = [
        a
        for a in staff.get("/api/v1/ops/audit").json()
        if a["action"] == "labour.crew_reply_recorded"
    ]
    assert len(events) == 2
    assert events[0]["metadata"]["reference"] == "Cooperative register 21"


def test_only_owner_can_cancel_and_revoked_permission_stops_reply(clients):
    first, second, staff = clients
    a = payload(first)
    job = first.post(DISPATCH, json=a).json()
    path = f"{FARMER}/{job['dispatch_id']}/cancel"
    assert second.post(path).status_code == 404
    assert first.post(path).json()["status"] == "CANCELLED"
    assert reply(staff, job).status_code == 422
    new = first.post(DISPATCH, json=a).json()
    assert first.post(
        f"/api/v1/consents/{a['consent_id']}/withdraw", json={"reason": "Stop sharing"}
    ).is_success
    assert reply(staff, new).status_code == 403
    assert staff.get(DESK).json() == []
    assert first.get(FARMER).json()[0]["status"] == "CANCELLED"


def test_date_quote_region_and_consent_are_bound_to_request(clients):
    first, _, staff = clients
    a = payload(first)
    for patch in [
        {"quoted_wage_paise": 1},
        {"work_date": str(work_day(utc_now()) - timedelta(days=1))},
        {"work_date": str(work_day(utc_now()) + timedelta(days=30))},
    ]:
        assert first.post(DISPATCH, json={**a, **patch}).status_code == 422
    assert first.post(DISPATCH, json={**a, "region": "unknown"}).status_code == 403
    for bad in [
        {"recipient": "other"},
        {"field_scope": ["coarse_village"]},
        {"policy_version": "old"},
    ]:
        assert first.post(DISPATCH, json=payload(first, **bad)).status_code == 403
    assert staff.get(DESK).json() == []
