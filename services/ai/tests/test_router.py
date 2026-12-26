from __future__ import annotations

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


@pytest.mark.parametrize(
    ("utterance", "expected_vertical"),
    [
        ("Can you check my seed packet lot SB-4421 on SATHI?", "SEED"),
        ("माझ्या बियाणे पॅकेटची पडताळणी करायची आहे", "SEED"),
        ("Book a warehouse intake slot for 20 quintal wheat", "STORAGE"),
        ("गोदाम साठवणूक करायची आहे", "STORAGE"),
        ("I want a pledge loan against my stored wheat", "FINANCE"),
        ("तारण कर्ज मिळेल का?", "FINANCE"),
    ],
)
def test_disabled_verticals_return_503_with_zero_writes_and_saathi_referral(
    utterance: str, expected_vertical: str
):
    resp = client.post(
        "/internal/ai/interpret",
        json={
            "request_id": str(uuid4()),
            "channel": "PWA",
            "language": "mr-IN",
            "utterance": utterance,
        },
    )
    assert resp.status_code == 503
    body = resp.json()
    assert body["status"] == "VERTICAL_UNAVAILABLE"
    assert expected_vertical in body["blocked_verticals"]
    assert body["downstream_writes"] == 0
    assert body["proposal_only"] is True
    assert body["intents"] == []
    assert body["saathi_desk"]["support_path"].startswith("/support")


@pytest.mark.parametrize("channel", ["WHATSAPP", "ARATTAI"])
def test_disabled_channels_return_503_with_zero_writes(channel: str):
    resp = client.post(
        "/internal/ai/interpret",
        json={
            "request_id": str(uuid4()),
            "channel": channel,
            "language": "en-IN",
            "utterance": "Need a tractor Friday",
        },
    )
    assert resp.status_code == 503
    body = resp.json()
    assert body["status"] == "CHANNEL_UNAVAILABLE"
    assert body["blocked_channel"] == channel
    assert body["downstream_writes"] == 0
    assert body["intents"] == []
    assert body["saathi_desk"]["support_path"].startswith("/support")


def test_local_supply_multi_intent_machine_labour_soil_proposal_only_and_dose_abstained():
    resp = client.post(
        "/internal/ai/interpret",
        json={
            "request_id": str(uuid4()),
            "channel": "TELEGRAM",
            "language": "mr-IN",
            "utterance": "Need a tractor Friday, 4 workers Saturday, and read my soil card",
            "soil_card_hint": {
                "has_unclear_unit": True,
                "agronomist_signed_off": False,
            },
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "PROPOSAL_READY"
    assert body["proposal_only"] is True
    assert body["downstream_writes"] == 0
    assert body["needs_review"] is True
    assert body["dose_guidance_abstained"] is True
    skills = [intent["skill"] for intent in body["intents"]]
    assert skills == ["MACHINE", "LABOUR", "SOIL"]
    assert "MITTI_DOSE_ABSTAINED_PENDING_AGRONOMIST" in body["risk_flags"]
