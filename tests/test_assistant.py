import base64
import json
from io import BytesIO
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from khetraah_api.main import create_app
from khetraah_assistant.prompts import LANGUAGES


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("KHETRAAH_AI_PROVIDER", "sarvam")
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
    assert set(config["locales"]) == set(LANGUAGES)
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
        assert "authorization" not in request.headers
        data = await request.aread()
        assert b"farmer_pilot" not in data and consent.encode() not in data
        result = {
            "/v2/chat/completions": {"choices": [{"message": {"content": "उत्तर"}}]},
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
    assert result.status_code == 429 and "private upstream content" not in result.text
    assert result.json()["detail"] == "sarvam_rate_limited"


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


def photo(color: str):
    image = Image.new("RGB", (24, 32), color)
    image.getexif()[270] = "private field address"
    raw = BytesIO()
    image.save(raw, format="JPEG", exif=image.getexif())
    return ("files", ("personal-name.jpg", raw.getvalue(), "image/jpeg"))


def upload(client, consent, files):
    return client.post(
        "/api/v1/assistant/photos", data={"context": json.dumps(question(consent))}, files=files
    )


def test_batch_photos_are_ordered_and_stripped_of_metadata(client, monkeypatch):
    sign_in(client)
    consent = grant(client, field_scope=["messages", "images"])
    monkeypatch.setenv("SARVAM_API_KEY", "test-only")
    calls = []

    async def send(self, request, **kwargs):
        assert request.url.path == "/v2/chat/completions"
        assert request.headers["api-subscription-key"] == "test-only"
        payload = json.loads(await request.aread())
        assert payload["model"] == "gemma4"
        assert "personal-name" not in str(payload) and consent not in str(payload)
        parts = payload["messages"][-1]["content"]
        assert [part["text"] for part in parts if part["type"] == "text"] == [
            "पाणी कधी द्यावे?",
            "Photo 1",
            "Photo 2",
        ]
        for part in parts:
            if part["type"] != "image_url":
                continue
            data = base64.b64decode(part["image_url"]["url"].split(",")[1])
            frame = Image.open(BytesIO(data))
            assert not frame.getexif() and b"private field address" not in data
            calls.append(frame.getpixel((1, 1)))
        return httpx.Response(
            200,
            request=request,
            json={"choices": [{"message": {"content": "Two different leaves"}}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    result = upload(client, consent, [photo("red"), photo("blue")])
    assert result.json() == {"reply": "Two different leaves", "image_count": 2}
    assert result.headers["cache-control"] == "no-store"
    assert len(calls) == 2 and calls[0][0] > 245 and calls[1][2] > 245


def test_photo_permissions_and_malformed_uploads_never_reach_provider(client, monkeypatch):
    async def reject(*args, **kwargs):
        pytest.fail("unexpected external call")

    monkeypatch.setattr(httpx.AsyncClient, "send", reject)
    samples = [photo("green")]
    assert upload(client, str(uuid4()), samples).status_code == 401
    sign_in(client)
    assert upload(client, grant(client), samples).status_code == 403
    permission = grant(client, field_scope=["messages", "images"])
    assert upload(client, permission, samples * 5).status_code == 413
    assert (
        upload(
            client, permission, [*samples, ("files", ("bad.jpg", b"bad", "image/jpeg"))]
        ).status_code
        == 415
    )
    assert (
        upload(client, permission, [("files", ("bad.svg", b"<svg/>", "image/svg+xml"))]).status_code
        == 415
    )
    sign_in(client, "KHED-FARMER-02")
    assert upload(client, permission, samples).status_code == 403
    sign_in(client)
    client.post(f"/api/v1/consents/{permission}/withdraw", json={"reason": "privacy"})
    assert upload(client, permission, samples).status_code == 403


@pytest.mark.parametrize(
    ("upstream", "status", "reason"),
    [
        (400, 502, "request_rejected"),
        (401, 503, "authentication_failed"),
        (402, 503, "billing_required"),
        (403, 503, "access_denied"),
        (404, 502, "endpoint_or_model_not_found"),
        (422, 502, "request_rejected"),
        (500, 503, "unavailable"),
        (200, 502, "invalid_json"),
    ],
)
def test_chat_provider_diagnostics_are_redacted(
    client, monkeypatch, caplog, upstream, status, reason
):
    sign_in(client)
    permission = grant(client)
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-for-logs")
    monkeypatch.setenv("SARVAM_CHAT_MODEL", "   ")

    async def reject(self, request, **kwargs):
        assert request.url.path == "/v2/chat/completions"
        assert json.loads(await request.aread())["model"] == "sarvam-105b-conversations"
        return httpx.Response(upstream, request=request, text="sensitive provider body")

    monkeypatch.setattr(httpx.AsyncClient, "send", reject)
    body = question(permission)
    result = client.post("/api/v1/assistant/chat", json=body)
    assert result.status_code == status
    assert result.json()["detail"] == f"sarvam_{reason}"
    assert f"upstream={upstream} reason={reason}" in caplog.text
    for secret in [
        "sensitive provider body",
        "test-key-not-for-logs",
        permission,
        body["messages"][0]["content"],
    ]:
        assert secret not in caplog.text + result.text


@pytest.mark.parametrize(
    ("exc", "status", "reason"),
    [(httpx.ConnectError, 503, "connection_failed"), (httpx.ReadTimeout, 504, "timeout")],
)
def test_chat_transport_failure(client, monkeypatch, caplog, exc, status, reason):
    sign_in(client)
    permission = grant(client)
    monkeypatch.setenv("SARVAM_API_KEY", "test-only")

    async def unavailable(self, request, **kwargs):
        raise exc("sensitive connection details", request=request)

    monkeypatch.setattr(httpx.AsyncClient, "send", unavailable)
    result = client.post("/api/v1/assistant/chat", json=question(permission))
    assert result.status_code == status
    assert result.json()["detail"] == f"sarvam_{reason}"
    assert "sensitive connection details" not in caplog.text + result.text


def test_read_aloud_needs_voice_permission_not_a_photo_batch(client, monkeypatch):
    sign_in(client)
    monkeypatch.setenv("SARVAM_API_KEY", "test-only")
    photos_only = grant(client, field_scope=["messages", "images"])
    body = {"locale": "en-IN", "text": "Which crop?", "consent_id": photos_only}
    assert client.post("/api/v1/assistant/speak", json=body).status_code == 403
