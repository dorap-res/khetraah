import base64
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from khetraah_api.main import create_app
from khetraah_assistant import sarvam


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    monkeypatch.delenv("KHETRAAH_CONTENT_DIR", raising=False)
    with TestClient(create_app()) as browser:
        yield browser


def sign_in(client, code="KHED-FARMER-01"):
    assert client.post("/api/v1/auth/session", json={"invite_code": code}).is_success


def grant(client, **overrides):
    config = client.get("/api/v1/assistant/ui").json()
    result = client.post(
        "/api/v1/consents", json={**config["consent"], "locale": "en-IN", **overrides}
    )
    assert result.is_success, result.text
    return result.json()["consent_id"]


def question(permission):
    return {
        "locale": "mr-IN",
        "consent_id": permission,
        "messages": [{"role": "user", "content": "पाणी कधी द्यावे?"}],
    }


def test_ui_live_configuration(client, monkeypatch):
    config = client.get("/api/v1/assistant/ui").json()
    assert not config["enabled"]
    assert set(config["locales"]) == set(sarvam.LANGUAGES)
    assert config["tenant"] == client.get("/api/v1/config/tenant").json()["tenant_brand_name"]
    assert (
        client.get("/api/v1/assistant/manifest.webmanifest").json()["short_name"]
        == config["tenant"]
    )
    monkeypatch.setenv("SARVAM_API_KEY", "private-test-key")
    result = client.get("/api/v1/assistant/ui")
    assert result.json()["enabled"] and "private-test-key" not in result.text
    for lang in config["locales"].values():
        assert lang["ui"].keys() == config["locales"]["en-IN"]["ui"].keys()
        assert "{0}" in lang["messages"]["labour"]["workerLimit"]["template"]


def test_chat_requires_session_specific_current_consent(client):
    def ask(permission):
        return client.post("/api/v1/assistant/chat", json=question(permission)).status_code

    assert ask(str(uuid4())) == 401
    sign_in(client)
    assert ask(grant(client, recipient="elsewhere")) == 403
    assert ask(grant(client, field_scope=["voice"])) == 403
    assert ask(grant(client, policy_version="old")) == 403
    consent = grant(client)
    assert ask(consent) == 503
    sign_in(client, "KHED-FARMER-02")
    assert ask(consent) == 403
    sign_in(client)
    assert client.post(
        f"/api/v1/consents/{consent}/withdraw", json={"reason": "stop sharing"}
    ).is_success
    assert ask(consent) == 403


def test_revoked_processor_blocks_chat_and_voice(client, monkeypatch):
    sign_in(client)
    consent = grant(client)
    sign_in(client, "KHED-OPS-DPO")
    assert client.post(
        "/api/v1/ops/partners/sarvam_ai/revoke", json={"reason": "withdraw DPA"}
    ).is_success
    sign_in(client)
    monkeypatch.setenv("SARVAM_API_KEY", "test-only")
    assert not client.get("/api/v1/assistant/ui").json()["enabled"]
    assert client.post("/api/v1/assistant/chat", json=question(consent)).status_code == 403
    assert (
        client.post(
            "/api/v1/assistant/speak",
            json={"locale": "hi-IN", "text": "test", "consent_id": consent},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/assistant/transcribe",
            data={"locale": "en-IN", "consent_id": consent},
            files={"file": ("x.webm", b"clip", "audio/webm")},
        ).status_code
        == 403
    )


def test_sarvam_protocol_and_no_identity_leakage(client, monkeypatch):
    sign_in(client)
    consent = grant(client)
    monkeypatch.setenv("SARVAM_API_KEY", "test-only")
    requests = []

    async def mock_send(self, request, **kwargs):
        requests.append(request)
        assert request.url.host == "api.sarvam.ai"
        assert request.headers["api-subscription-key"] == "test-only"
        data = await request.aread()
        assert b"farmer_pilot" not in data and consent.encode() not in data
        result = {
            "/v1/chat/completions": {"choices": [{"message": {"content": "उत्तर"}}]},
            "/speech-to-text": {"transcript": "माझे पीक"},
            "/text-to-speech": {"audios": [base64.b64encode(b"RIFFvoice").decode()]},
        }
        return httpx.Response(200, json=result[request.url.path], request=request)

    monkeypatch.setattr(httpx.AsyncClient, "send", mock_send)
    config = {"locale": "mr-IN", "consent_id": consent}
    assert client.post("/api/v1/assistant/chat", json=question(consent)).json() == {"reply": "उत्तर"}
    assert b"Marathi" in requests[0].content
    assert client.post(
        "/api/v1/assistant/transcribe",
        data=config,
        files={"file": ("voice.webm", b"clip", "audio/webm;codecs=opus")},
    ).json() == {"transcript": "माझे पीक"}
    assert b"clip" in requests[1].content
    response = client.post("/api/v1/assistant/speak", json={**config, "text": "उत्तर"})
    assert response.headers["content-type"] == "audio/wav" and response.content == b"RIFFvoice"
    assert response.headers["cache-control"] == "no-store"
    assert len(requests) == 3


def test_rejects_malformed_requests_and_provider_failures(client, monkeypatch):
    sign_in(client)
    consent = grant(client)
    bad = question(consent)
    bad["messages"][0]["role"] = "system"
    assert client.post("/api/v1/assistant/chat", json=bad).status_code == 422
    assert (
        client.post(
            "/api/v1/assistant/transcribe",
            data={"consent_id": consent, "locale": "hi-IN"},
            files={"file": ("img", b"clip", "image/png")},
        ).status_code
        == 415
    )
    monkeypatch.setenv("SARVAM_API_KEY", "test-only")

    async def reject(self, request, **kwargs):
        return httpx.Response(429, text="private upstream content", request=request)

    monkeypatch.setattr(httpx.AsyncClient, "send", reject)
    result = client.post("/api/v1/assistant/chat", json=question(consent))
    assert result.status_code == 502 and "private upstream content" not in result.text


def test_configured_pilot_replaces_demo_invites(tmp_path, monkeypatch):
    directory = tmp_path / "invites.json"
    directory.write_text(
        '{"LOCAL-TEST":{"actor_id":"custom","display_name":"Test","location":"Farm","role":"FARMER"}}',
        encoding="utf-8",
    )
    monkeypatch.setenv("PILOT_INVITES_FILE", str(directory))
    monkeypatch.setenv("TENANT_BRAND_NAME", "Test cooperative")
    with TestClient(create_app()) as client:
        assert client.get("/api/v1/assistant/ui").json()["tenant"] == "Test cooperative"
        assert (
            client.post("/api/v1/auth/session", json={"invite_code": "KHED-FARMER-01"}).status_code
            == 401
        )
        sign_in(client, "local-test")
        assert client.get("/api/v1/auth/session").json()["session"]["actor_id"] == "custom"
