import base64
import json
from datetime import timedelta
from io import BytesIO

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from khetraah_api.labour import work_day
from khetraah_api.main import create_app
from khetraah_api.timeutil import utc_now


@pytest.fixture
def client(monkeypatch):
    for key in (
        "SARVAM_API_KEY",
        "KHETRAAH_CAPACITY_KEY",
        "KHETRAAH_AI_PROVIDER",
        "KHETRAAH_LOCAL_DEMO",
        "PILOT_INVITES_FILE",
        "OLLAMA_MODEL",
    ):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("APP_ENV", "test")
    with TestClient(create_app()) as browser:
        yield browser


def login(client, role="FARMER-01"):
    assert client.post("/api/v1/auth/session", json={"invite_code": f"KHED-{role}"}).is_success


def permission(client, config):
    result = client.post(
        "/api/v1/consents",
        json={**config["consent"], "locale": "mr-IN", "field_scope": ["messages", "images"]},
    )
    assert result.is_success
    return {
        "locale": "mr-IN",
        "consent_id": result.json()["consent_id"],
        "messages": [{"role": "user", "content": "पाणी कधी द्यावे?"}],
    }


def test_local_chat_and_vision_never_forward_identity_or_provider_key(client, monkeypatch):
    login(client)
    monkeypatch.setenv("OLLAMA_MODEL", "test-local")
    monkeypatch.setenv("KHETRAAH_AI_PROVIDER", "ollama")
    monkeypatch.setenv("SARVAM_API_KEY", "test-only")
    prompts = []

    async def respond(self, request, **kwargs):
        assert request.url.host == "127.0.0.1" and request.url.port == 11434
        assert (
            "api-subscription-key" not in request.headers and "authorization" not in request.headers
        )
        body = json.loads(await request.aread())
        assert body["model"] == "test-local"
        if request.url.path == "/api/show":
            return httpx.Response(
                200, json={"capabilities": ["completion", "vision"]}, request=request
            )
        assert request.url.path == "/api/chat"
        assert not body["stream"] and "Marathi" in body["messages"][0]["content"]
        assert "farmer_pilot" not in str(body) and "consent_id" not in str(body)
        prompts.append(body["messages"][-1])
        return httpx.Response(200, json={"message": {"content": "उत्तर"}}, request=request)

    monkeypatch.setattr(httpx.AsyncClient, "send", respond)
    ui = client.get("/api/v1/assistant/ui").json()
    assert ui["enabled"] and ui["vision"] and not ui["voice"]
    assert ui["consent"]["recipient"] == "ollama_local"
    body = permission(client, ui)
    assert client.post("/api/v1/assistant/chat", json=body).json()["reply"] == "उत्तर"
    image = BytesIO()
    Image.new("RGB", (16, 16), "green").save(image, "PNG")
    photos = [("files", ("field.png", image.getvalue(), "image/png"))] * 2
    assert (
        client.post(
            "/api/v1/assistant/photos", data={"context": json.dumps(body)}, files=photos
        ).json()["image_count"]
        == 2
    )
    assert "images" not in prompts[0] and len(prompts[1]["images"]) == 2
    assert base64.b64decode(prompts[1]["images"][0]).startswith(b"\xff\xd8")
    assert client.post("/api/v1/assistant/speak", json={**body, "text": "read"}).status_code == 403
    monkeypatch.setenv("KHETRAAH_AI_PROVIDER", "auto")
    assert client.get("/api/v1/assistant/ui").json()["provider"] == "sarvam_ai"
    assert client.post("/api/v1/assistant/chat", json=body).status_code == 403
    assert len(prompts) == 2


def test_local_provider_rejects_cloud_and_missing_vision(client, monkeypatch):
    login(client)
    monkeypatch.setenv("OLLAMA_MODEL", "test")
    features = {"capabilities": ["completion"]}

    async def show(self, request, **kwargs):
        assert request.url.path == "/api/show"
        return httpx.Response(200, json=features, request=request)

    monkeypatch.setattr(httpx.AsyncClient, "send", show)
    ui = client.get("/api/v1/assistant/ui").json()
    assert ui["enabled"] and not ui["vision"]
    body = permission(client, ui)
    features["remote_host"] = "remote.invalid"
    assert not client.get("/api/v1/assistant/ui").json()["enabled"]
    assert client.post("/api/v1/assistant/chat", json=body).status_code == 503
    login(client, "OPS-DPO")
    assert client.post(
        "/api/v1/ops/partners/ollama_local/revoke", json={"reason": "disable"}
    ).is_success
    features.pop("remote_host")
    assert not client.get("/api/v1/assistant/ui").json()["enabled"]


def test_automation_key_is_scoped_and_ops_preview_matches_feed(client, monkeypatch):
    url = "/api/v1/integrations/capacity"
    manifest = client.get("/api/v1/integrations").json()
    assert not manifest["capabilities"][0]["enabled"]
    assert client.get(url).status_code == 503
    secret = "test-only-fixture-" * 3
    monkeypatch.setenv("KHETRAAH_CAPACITY_KEY", secret)
    headers = {"X-KhetRaah-Key": secret}
    assert secret not in client.get("/api/v1/integrations").text
    assert client.get(url).status_code == 401
    assert client.get(url, headers={"X-KhetRaah-Key": "wrong"}).status_code == 401
    assert client.get("/api/v1/ops/audit", headers=headers).status_code == 401
    assert client.post("/api/v1/labour/dispatch", headers=headers, json={}).status_code == 401
    result = client.get(url, params={"workers": 3}, headers=headers)
    assert result.status_code == 200 and result.headers["cache-control"] == "no-store"
    assert not any(
        w in result.text for w in ("farmer_id", "crew_id", "consent_id", "actor_id", "crew_name")
    )
    rows = result.json()["rows"]
    assert len(rows) == 7 and rows[0]["estimated_daily_total_paise"] == 150_000
    assert (
        client.get(url, headers=headers, params={"workers": 7}).json()["rows"][0][
            "estimated_daily_total_paise"
        ]
        is None
    )
    assert client.get(url, headers=headers, params={"start": "1990-01-01"}).status_code == 422
    login(client)
    assert client.get("/api/v1/integrations/preview").status_code == 403
    login(client, "OPS-DPO")
    assert client.get("/api/v1/integrations/preview?workers=3").json()["rows"] == rows
    assert client.get(url).status_code == 401


def test_weather_dated_result_and_revocation(client, monkeypatch):
    start = work_day(utc_now())
    days = [str(start + timedelta(days=n)) for n in range(7)]
    units = {
        "precipitation_probability_max": "%",
        "precipitation_sum": "mm",
        "temperature_2m_max": "°C",
    }
    series = {
        "time": days,
        "precipitation_probability_max": [0, None, 10, 0, 5, 20, 40],
        "precipitation_sum": [0] * 7,
        "temperature_2m_max": [24] * 7,
    }

    async def get(self, request, **kwargs):
        assert "cookie" not in request.headers and "authorization" not in request.headers
        assert "farmer_pilot" not in str(request.url)
        if request.url.host == "geocoding-api.open-meteo.com":
            assert request.url.params["countryCode"] == "IN"
            data = {
                "results": [
                    {
                        "country_code": "IN",
                        "name": "Town",
                        "latitude": 21.12345,
                        "longitude": 75.12345,
                    },
                    {"country_code": "US"},
                ]
            }
        else:
            assert request.url.host == "api.open-meteo.com"
            assert request.url.params["latitude"] == "21.12"
            data = {"daily_units": units, "timezone": "Asia/Kolkata", "daily": series}
        return httpx.Response(200, json=data, request=request)

    monkeypatch.setattr(httpx.AsyncClient, "send", get)
    assert client.post("/api/v1/weather/places", json={"town": "Town"}).status_code == 401
    login(client)
    assert client.post("/api/v1/weather/places", json={"town": "123 street"}).status_code == 422
    options = client.post("/api/v1/weather/places", json={"town": "Town"}).json()
    assert len(options) == 1 and options[0]["longitude"] == 75.12
    url = "/api/v1/weather/week"
    key = {"Idempotency-Key": "forecast-lookup"}
    response = client.post(url, json=options[0], headers=key)
    assert response.status_code == 200
    assert response.json()["days"][1]["precipitation_probability"] is None
    units["precipitation_sum"] = "inch"
    assert client.post(url, json=options[0]).status_code == 502
    units["precipitation_sum"] = "mm"
    days[0] = "1990-01-01"
    assert client.post(url, json=options[0]).status_code == 502
    login(client, "OPS-DPO")
    assert client.post(
        "/api/v1/ops/sources/open_meteo/revoke", json={"reason": "disabled"}
    ).is_success
    assert not client.get("/api/v1/assistant/ui").json()["weather"]
    assert client.post(url, json=options[0], headers=key).status_code == 403


def test_no_demo_sign_in_or_synthetic_new_processors_in_production(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("KHETRAAH_LOCAL_DEMO", "1")
    monkeypatch.setenv("KHETRAAH_AI_PROVIDER", "ollama")
    with TestClient(create_app(), client=("127.0.0.1", 50111)) as browser:
        config = browser.get("/api/v1/assistant/ui").json()
        assert not config["weather"] and not config["enabled"] and not config["demo"]


def test_demo_profiles_are_only_sample_accounts(monkeypatch):
    monkeypatch.setenv("APP_ENV", "demo")
    monkeypatch.setenv("KHETRAAH_LOCAL_DEMO", "1")
    monkeypatch.setenv("KHETRAAH_AI_PROVIDER", "disabled")
    monkeypatch.delenv("PILOT_INVITES_FILE", raising=False)
    with TestClient(create_app(), client=("127.0.0.1", 50111)) as browser:
        config = browser.get("/api/v1/assistant/ui").json()
        assert {item["role"] for item in config["demo"]} == {"FARMER", "OPS"}
        for item in config["demo"]:
            assert browser.post(
                "/api/v1/auth/session", json={"invite_code": item["code"]}
            ).is_success
