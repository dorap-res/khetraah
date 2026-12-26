"""Tests for strict Pydantic v2 contracts (extra='forbid', proposal_only=True)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError
from services.ai.graph.retrieval import sign_tool_token
from services.ai.models.requests import (
    Intent,
    Interpretation,
    InterpretRequest,
    MediaRef,
    Slot,
)


def test_slot_forbids_extra_fields_and_preserves_decimal() -> None:
    slot = Slot(
        key="area",
        literal="2 acre",
        normalized=Decimal("2"),
        unit="acre",
        provenance="ASR",
        needs_confirmation=True,
        evidence_ref=None,
    )
    assert slot.normalized == Decimal("2")

    with pytest.raises(ValidationError):
        Slot(
            key="area",
            literal="2 acre",
            normalized=Decimal("2"),
            unit="acre",
            provenance="ASR",
            needs_confirmation=True,
            evidence_ref=None,
            unexpected_field="boom",  # type: ignore[call-arg]
        )


def test_intent_forbids_extra_fields() -> None:
    with pytest.raises(ValidationError):
        Intent(
            skill="MACHINE",
            action="CREATE_DRAFT",
            slots=[],
            uncertain_fields=[],
            extra_key=123,  # type: ignore[call-arg]
        )


def test_interpretation_locks_proposal_only_true_and_forbids_extra() -> None:
    interp = Interpretation(
        request_id=uuid4(),
        language="mr-IN",
        intents=[],
        missing_fields=[],
        clarification_question=None,
        evidence_refs=[],
        risk_flags=[],
        needs_review=False,
        model_id="sarvam-105b",
        prompt_version="v1.0.0",
    )
    assert interp.proposal_only is True

    with pytest.raises(ValidationError):
        Interpretation(
            request_id=uuid4(),
            language="mr-IN",
            intents=[],
            missing_fields=[],
            clarification_question=None,
            evidence_refs=[],
            risk_flags=[],
            needs_review=False,
            model_id="sarvam-105b",
            prompt_version="v1.0.0",
            proposal_only=False,
        )

    with pytest.raises(ValidationError):
        Interpretation(
            request_id=uuid4(),
            language="mr-IN",
            intents=[],
            missing_fields=[],
            clarification_question=None,
            evidence_refs=[],
            risk_flags=[],
            needs_review=False,
            model_id="sarvam-105b",
            prompt_version="v1.0.0",
            rogue="disallowed",  # type: ignore[call-arg]
        )


def test_media_ref_rejects_raw_urls_and_path_traversal() -> None:
    with pytest.raises(ValidationError):
        MediaRef(
            media_id="https://evil.example/img.jpg",
            mime_type="image/jpeg",
            sha256="a" * 64,
            purpose="SOIL_CARD",
        )

    with pytest.raises(ValidationError):
        MediaRef(
            media_id="../../etc/passwd",
            mime_type="text/plain",
            sha256="a" * 64,
            purpose="OTHER",
        )


def test_interpret_request_locks_proposal_only() -> None:
    tok = sign_tool_token(
        token_id="t1",
        account_id="acc_1",
        purpose="interpret",
        allowed_tools=["search_equipment"],
        expires_at=datetime.now(UTC) + timedelta(minutes=5),
    )
    with pytest.raises(ValidationError):
        InterpretRequest(
            account_id="acc_1",
            text="tractor on Friday",
            tool_token=tok,
            proposal_only=False,
        )
