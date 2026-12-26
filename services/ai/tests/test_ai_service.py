from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient

from app.adapters.sarvam import SessionBudgetLedger, interpret_explicit_voice_utterance
from app.main import app, budget_ledger
from app.models import InterpretRequest

client = TestClient(app)


def test_explicit_action_required_and_proposal_only() -> None:
    # Missing explicit_action -> 422 rejected by strict Pydantic schema
    bad = client.post(
        "/internal/ai/interpret",
        json={
            "request_id": str(uuid4()),
            "session_id": "s-bad",
            "locale": "mr-IN",
            "utterance": "2 acres rotavator Friday",
        },
    )
    assert bad.status_code == 422

    # Explicit TAP_SPEAK -> allowed, proposal_only=True, business_action_executed=False
    ok = client.post(
        "/internal/ai/interpret",
        json={
            "request_id": str(uuid4()),
            "session_id": f"s-ok-{uuid4()}",
            "explicit_action": "TAP_SPEAK",
            "locale": "mr-IN",
            "utterance": "मला शुक्रवारी 2 एकर शेतासाठी रोटाव्हेटर हवा आहे",
        },
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["proposal_only"] is True
    assert body["business_action_executed"] is False
    assert body["cost_paise"] == 550
    assert body["intents"][0]["skill"] == "MACHINE"


def test_session_cost_cap_enforced() -> None:
    session_id = f"s-cap-{uuid4()}"
    # Cap is 1500 paise; each voice interpret costs 550 paise -> 2 succeed (1100), 3rd fails (429)
    for _ in range(2):
        r = client.post(
            "/internal/ai/interpret",
            json={
                "request_id": str(uuid4()),
                "session_id": session_id,
                "explicit_action": "TAP_SPEAK",
                "locale": "hi-IN",
                "utterance": "शुक्रवार को 2 एकड़ के लिए रोटावेटर चाहिए",
            },
        )
        assert r.status_code == 200

    r3 = client.post(
        "/internal/ai/interpret",
        json={
            "request_id": str(uuid4()),
            "session_id": session_id,
            "explicit_action": "TAP_SPEAK",
            "locale": "hi-IN",
            "utterance": "शनिवार को 4 मजदूर चाहिए",
        },
    )
    assert r3.status_code == 429


def test_explicit_ocr_never_generates_dosage_or_authenticity_claim() -> None:
    soil = client.post(
        "/internal/ai/ocr",
        json={
            "request_id": str(uuid4()),
            "session_id": f"s-ocr-{uuid4()}",
            "explicit_action": "UPLOAD_SOIL_CARD",
            "media_ref": "med_soil_001",
            "locale": "mr-IN",
        },
    )
    assert soil.status_code == 200
    assert soil.json()["dosage_generated"] is False
    assert soil.json()["needs_human_review"] is True

    seed = client.post(
        "/internal/ai/ocr",
        json={
            "request_id": str(uuid4()),
            "session_id": f"s-seed-{uuid4()}",
            "explicit_action": "UPLOAD_SEED_PACK",
            "media_ref": "med_seed_001",
            "locale": "mr-IN",
        },
    )
    assert seed.status_code == 200
    assert seed.json()["physical_authenticity_claimed"] is False


def test_multilingual_critical_slot_accuracy_exceeds_95_percent() -> None:
    """PRD Section 13.3 acceptance: >=95% critical slot accuracy on Marathi/Hindi/English."""
    eval_cases = [
        ("mr-IN", "मला शुक्रवारी 2 एकर शेतासाठी रोटाव्हेटर हवा आहे", "MACHINE", "Friday"),
        ("mr-IN", "शनिवार साठी 4 मजूर सफाई कामाला हवेत", "LABOUR", "Saturday"),
        ("hi-IN", "शुक्रवार को 2 एकड़ के लिए रोटावेटर चाहिए", "MACHINE", "Friday"),
        ("hi-IN", "शनिवार को 4 मजदूर सफाई के लिए चाहिए", "LABOUR", "Saturday"),
        ("en-IN", "Need rotavator for 2 acres on Friday", "MACHINE", "Friday"),
        ("en-IN", "Need 4 workers for manual cleanup Saturday", "LABOUR", "Saturday"),
        ("mr-IN", "उद्या 3 एकर साठी ट्रॅक्टर हवा आहे", "MACHINE", "Tomorrow"),
        ("hi-IN", "कल 5 मजदूर निराई के लिए चाहिए", "LABOUR", "Tomorrow"),
        ("en-IN", "Book cultivator for 1.5 acres Monday", "MACHINE", "Monday"),
        ("en-IN", "Need 6 workers for weeding Tuesday", "LABOUR", "Tuesday"),
    ]

    ledger = SessionBudgetLedger(cap_paise=100_000)
    total_slots = 0
    correct_slots = 0
    for idx, (locale, utterance, expected_skill, expected_day) in enumerate(eval_cases):
        res = interpret_explicit_voice_utterance(
            InterpretRequest(
                request_id=uuid4(),
                session_id=f"eval-{idx}",
                explicit_action="TAP_SPEAK",
                locale=locale,  # type: ignore[arg-type]
                utterance=utterance,
            ),
            ledger,
        )
        total_slots += 2
        if res.intents and res.intents[0].skill == expected_skill:
            correct_slots += 1
        day_slots = [s for s in res.intents[0].slots if s.key == "requested_day"]
        if day_slots and day_slots[0].normalized == expected_day:
            correct_slots += 1

    accuracy = correct_slots / total_slots
    assert accuracy >= 0.95, f"Expected >=95% critical slot accuracy, got {accuracy:.2%}"
