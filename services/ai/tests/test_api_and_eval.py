"""Tests for FastAPI endpoints and the blocking 900+ utterance KR-18 eval harness."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from services.ai.app.main import create_app
from services.ai.eval.harness import evaluate_gate
from services.ai.graph.retrieval import ALLOWED_READ_TOOLS, sign_tool_token


def _token_dict(account_id: str = "farmer_a_demo", expired: bool = False) -> dict[str, object]:
    delta = timedelta(minutes=-5) if expired else timedelta(minutes=15)
    tok = sign_tool_token(
        token_id="tok_api_01",
        account_id=account_id,
        purpose="api_test",
        allowed_tools=sorted(ALLOWED_READ_TOOLS),
        expires_at=datetime.now(UTC) + delta,
        max_tool_calls=5,
    )
    return tok.model_dump(mode="json")


def test_fastapi_health_and_strict_validation() -> None:
    client = TestClient(create_app())
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["read_only"] is True
    assert body["models"]["chat"] == "sarvam-105b"

    # Reject extra field with 422
    bad_extra = client.post(
        "/v1/interpret",
        json={
            "account_id": "farmer_a_demo",
            "text": "tractor on Friday",
            "tool_token": _token_dict(),
            "unexpected_field": True,
        },
    )
    assert bad_extra.status_code == 422

    # Reject proposal_only=False with 422
    bad_prop = client.post(
        "/v1/interpret",
        json={
            "account_id": "farmer_a_demo",
            "text": "tractor on Friday",
            "tool_token": _token_dict(),
            "proposal_only": False,
        },
    )
    assert bad_prop.status_code == 422

    # Reject expired token with 403
    bad_tok = client.post(
        "/v1/interpret",
        json={
            "account_id": "farmer_a_demo",
            "text": "tractor on Friday",
            "tool_token": _token_dict(expired=True),
        },
    )
    assert bad_tok.status_code == 403


def test_fastapi_interpret_soil_seed_and_source_revocation() -> None:
    client = TestClient(create_app())

    r_int = client.post(
        "/v1/interpret",
        json={
            "account_id": "farmer_a_demo",
            "text": "Book tractor on Friday and workers on Saturday",
            "tool_token": _token_dict(),
        },
    )
    assert r_int.status_code == 200
    data = r_int.json()
    assert data["proposal_only"] is True
    assert len(data["drafts"]) == 2

    r_soil = client.post(
        "/v1/soil/extract",
        json={
            "account_id": "farmer_a_demo",
            "plot_id": "east_field_demo",
            "plot_label": "East field",
            "crop_declared": "WHEAT",
            "media": {
                "media_id": "soil/shc_01.jpg",
                "mime_type": "image/jpeg",
                "sha256": "a" * 64,
                "purpose": "SOIL_CARD",
                "ocr_text_override": "Plot: East field\nCrop: WHEAT\nPhosphorus: 18",
            },
            "tool_token": _token_dict(),
        },
    )
    assert r_soil.status_code == 200
    assert r_soil.json()["state"] == "NEEDS_CORRECTION"
    assert r_soil.json()["recommendation_dose"] is None

    r_seed = client.post(
        "/v1/seed/verify",
        json={
            "account_id": "farmer_a_demo",
            "manual_lot_number": "SB-4421",
            "tool_token": _token_dict(),
        },
    )
    assert r_seed.status_code == 200
    assert r_seed.json()["state"] == "SOURCE_UNAVAILABLE"
    assert r_seed.json()["physical_authenticity"] == "NOT_ESTABLISHED"

    r_rev = client.post("/v1/sources/src_icar_shc_2026/revoke")
    assert r_rev.status_code == 200
    assert r_rev.json()["revoked"] is True
    assert r_rev.json()["removed_chunks"] == 1

    r_metrics = client.get("/v1/metrics")
    assert r_metrics.status_code == 200
    assert r_metrics.json()["revoked_evidence_count"] == 1


@pytest.mark.asyncio
async def test_eval_gate_passes_all_thresholds() -> None:
    report = await evaluate_gate()
    assert report.passed is True, f"Blocking failures: {report.blocking_failures}"
    assert report.total_utterances >= 900
    assert report.holdout_speaker_overlap == 0
    assert report.holdout_village_overlap == 0
    assert report.critical_slot_exact_match >= 0.95
    assert report.noisy_stt_wer <= 0.25
    assert report.source_grounded_claim_rate >= 0.95
    assert report.critical_kr18_failures == 0
