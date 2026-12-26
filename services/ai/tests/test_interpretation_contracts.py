"""Contract tests for generated Pydantic v2 Interpretation models."""

import pytest
from pydantic import ValidationError

from models.generated import (
    DependencyKind,
    DependencySource,
    IntentAction,
    Interpretation,
    QuantityUnit,
    RiskOverlay,
    SkillDomain,
    SlotProvenance,
)


def _reconciled_section_4_1_payload() -> dict:
    """Reconciled Section 4.1 interpretation payload matching crates/contracts."""
    return {
        "request_id": "019b5a00-0000-7000-8000-000000000010",
        "language": "mr-IN",
        "intents": [
            {
                "skill": "MACHINE",
                "action": "CREATE_DRAFT",
                "operation": "ROTAVATOR",
                "slots": [
                    {
                        "key": "plot_ref",
                        "literal": "East field",
                        "normalized": "east_field_demo",
                        "unit": None,
                        "provenance": "ASR",
                        "needs_confirmation": False,
                        "evidence_ref": None,
                    },
                    {
                        "key": "area",
                        "literal": "2 acre",
                        "normalized": "2",
                        "unit": "acre",
                        "provenance": "ASR",
                        "needs_confirmation": False,
                        "evidence_ref": None,
                    },
                    {
                        "key": "window_local",
                        "literal": "Friday morning",
                        "normalized": None,
                        "unit": None,
                        "provenance": "ASR",
                        "needs_confirmation": True,
                        "evidence_ref": None,
                    },
                ],
                "uncertain_fields": ["date", "duration"],
            },
            {
                "skill": "LABOUR",
                "action": "CREATE_DRAFT",
                "operation": "MANUAL_CLEANUP",
                "slots": [
                    {
                        "key": "requested_day",
                        "literal": "Saturday",
                        "normalized": None,
                        "unit": None,
                        "provenance": "ASR",
                        "needs_confirmation": True,
                        "evidence_ref": None,
                    }
                ],
                "uncertain_fields": ["shift", "count"],
            },
            {
                "skill": "SOIL",
                "action": "CREATE_DRAFT",
                "operation": "READ_CARD",
                "slots": [],
                "uncertain_fields": ["media", "crop"],
            },
        ],
        "proposed_edges": [
            {
                "predecessor": "task_machine",
                "successor": "task_labour",
                "kind": "REQUIRED",
                "source": "USER_CONFIRMATION_REQUIRED",
            }
        ],
        "missing_fields": ["date", "duration", "shift", "count", "media", "crop"],
        "clarification_question": "Which Friday date and how many workers?",
        "evidence_refs": ["med_demo_001"],
        "risk_flags": ["NONE"],
        "needs_review": False,
        "model_id": "sarvam-105b-v2",
        "prompt_version": "intake-v2.0",
        "proposal_only": True,
    }


def test_reconciled_section_4_1_payload_validates() -> None:
    payload = _reconciled_section_4_1_payload()
    parsed = Interpretation.model_validate(payload)
    assert parsed.language == "mr-IN"
    assert len(parsed.intents) == 3
    assert parsed.intents[0].skill == SkillDomain.MACHINE
    assert parsed.intents[0].action == IntentAction.CREATE_DRAFT
    assert parsed.intents[0].slots[1].unit == QuantityUnit.acre
    assert parsed.intents[0].slots[1].provenance == SlotProvenance.ASR
    assert len(parsed.proposed_edges) == 1
    assert parsed.proposed_edges[0].kind == DependencyKind.REQUIRED
    assert parsed.proposed_edges[0].source == DependencySource.USER_CONFIRMATION_REQUIRED
    assert parsed.risk_flags == [RiskOverlay.NONE]
    assert parsed.clarification_question == "Which Friday date and how many workers?"


def test_extra_forbid_rejects_unknown_fields() -> None:
    payload = _reconciled_section_4_1_payload()
    payload["unexpected_extra"] = "forbidden"
    with pytest.raises(ValidationError):
        Interpretation.model_validate(payload)

    nested = _reconciled_section_4_1_payload()
    nested["intents"][0]["extra_intent_field"] = True
    with pytest.raises(ValidationError):
        Interpretation.model_validate(nested)


def test_rejects_non_proposal_only() -> None:
    payload = _reconciled_section_4_1_payload()
    payload["proposal_only"] = False
    with pytest.raises(ValidationError):
        Interpretation.model_validate(payload)


def test_rejects_non_uuidv7_request_id() -> None:
    payload = _reconciled_section_4_1_payload()
    # UUIDv4 (version nibble is 4, not 7)
    payload["request_id"] = "550e8400-e29b-41d4-a716-446655440000"
    with pytest.raises(ValidationError):
        Interpretation.model_validate(payload)
