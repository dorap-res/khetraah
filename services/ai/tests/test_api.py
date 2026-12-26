"""FastAPI integration tests for private read-only services/ai endpoints."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import create_app
from config.flags import load_settings


def _make_client(token: str | None = None) -> TestClient:
    env = {
        "KHETRAAH_ENV": "test",
        "SARVAM_ADAPTER_MODE": "deterministic",
    }
    if token:
        env["AI_INTERNAL_SERVICE_TOKEN"] = token
    settings = load_settings(env)
    return TestClient(create_app(settings))


def test_health_and_flags_endpoints() -> None:
    client = _make_client()

    live = client.get("/health/live")
    assert live.status_code == 200
    assert live.json()["read_only"] is True

    ready = client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["phase2_enabled"] is False

    flags = client.get("/internal/ai/flags")
    assert flags.status_code == 200
    assert flags.json()["phase2_gate_passed"] is False


def test_internal_service_token_enforcement() -> None:
    client = _make_client(token="secret-internal-token")

    unauth = client.get("/internal/ai/flags")
    assert unauth.status_code == 401

    wrong = client.get("/internal/ai/flags", headers={"X-Internal-Service-Token": "wrong"})
    assert wrong.status_code == 401

    ok = client.get(
        "/internal/ai/flags",
        headers={"X-Internal-Service-Token": "secret-internal-token"},
    )
    assert ok.status_code == 200


def test_interpret_stt_extract_compose_and_tts_endpoints() -> None:
    client = _make_client()

    # 1. /internal/ai/interpret
    interp = client.post(
        "/internal/ai/interpret",
        json={
            "channel": "PWA",
            "language": "en-IN",
            "selected_skill": "MACHINE",
            "text": "Need rotavator for east field 2 acre on Friday morning",
            "transcript_provenance": "ASR",
        },
    )
    assert interp.status_code == 200
    body = interp.json()
    assert body["proposal_only"] is True
    assert body["intents"][0]["skill"] == "MACHINE"

    # Extra unknown field must fail with 422 (extra="forbid")
    bad = client.post(
        "/internal/ai/interpret",
        json={"language": "en-IN", "unexpected_field": 123},
    )
    assert bad.status_code == 422

    # 2. /internal/ai/stt
    stt = client.post(
        "/internal/ai/stt",
        json={
            "media_ref": "med_audio_01",
            "language": "hi-IN",
            "snr_db": 14.0,
            "sandbox_transcript_hint": "शुक्रवार को 2 एकड़ के लिए ट्रैक्टर चाहिए",
        },
    )
    assert stt.status_code == 200
    stt_body = stt.json()
    assert stt_body["editable"] is True
    assert stt_body["proposal_only"] is True
    assert stt_body["business_action_executed"] is False

    # 3. /internal/ai/extract (soil card with missing unit)
    extract = client.post(
        "/internal/ai/extract",
        json={
            "media_ref": "med_soil_01",
            "document_type": "SOIL_CARD",
            "declared_plot_ref": "east_field_demo",
            "sandbox_fields": [
                {"key": "phosphorus", "literal": "18", "original_unit": None, "confidence": 0.9}
            ],
        },
    )
    assert extract.status_code == 200
    ext_body = extract.json()
    assert ext_body["soil_state"] == "NEEDS_CORRECTION"
    assert ext_body["recommendation_dose"] is None
    assert ext_body["review_handoff"]["queue"] == "RUST_SOIL_REVIEW"

    # 4. /internal/ai/compose (policy blocks fabricated confirmation)
    compose = client.post(
        "/internal/ai/compose",
        json={
            "language": "en-IN",
            "template_kind": "DRAFT_SUMMARY",
            "canonical_status": "AWAITING_PROVIDER",
            "candidate_text": "Your tractor booking is confirmed!",
        },
    )
    assert compose.status_code == 200
    comp_body = compose.json()
    assert comp_body["policy_rewritten"] is True
    assert "FABRICATED_CONFIRMATION_BLOCKED" in comp_body["risk_flags"]

    # 5. /internal/ai/tts (disabled in Phase 1 -> 501 with text fallback)
    tts = client.post(
        "/internal/ai/tts",
        json={"language": "mr-IN", "validated_text": "तुमचा ड्राफ्ट तयार आहे."},
    )
    assert tts.status_code == 501
    assert tts.json()["detail"]["code"] == "PHASE2_BULBUL_TTS_DISABLED"
