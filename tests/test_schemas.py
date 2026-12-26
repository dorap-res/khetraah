"""Tests for Section 6.2 strict Pydantic v2 schemas."""

from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import BaseModel, ValidationError

from khetraah_eval.audio import AudioClipRecord, AudioEvalResult, AudioManifest
from khetraah_eval.gates import (
    FieldAudioCalibrationState,
    GateEvaluationResult,
    PartnerGateState,
    ReleaseGatesConfig,
)
from khetraah_eval.schemas import (
    AdversarialErrorRecord,
    CorpusManifest,
    EvalMetricsReport,
    EvalUtterance,
    ExpectedOutcome,
    ExpectedSlot,
    GateThresholds,
    Intent,
    Interpretation,
    LanguageMetrics,
    ReviewerSignoffEntry,
    ReviewSignoffManifest,
    SkillMetrics,
    Slot,
    StrictModel,
    UtteranceContext,
)

ALL_STRICT_MODELS: list[type[StrictModel]] = [
    Slot,
    Intent,
    Interpretation,
    ExpectedSlot,
    ExpectedOutcome,
    UtteranceContext,
    EvalUtterance,
    CorpusManifest,
    ReviewerSignoffEntry,
    ReviewSignoffManifest,
    SkillMetrics,
    LanguageMetrics,
    AdversarialErrorRecord,
    GateThresholds,
    EvalMetricsReport,
    AudioClipRecord,
    AudioManifest,
    AudioEvalResult,
    FieldAudioCalibrationState,
    PartnerGateState,
    ReleaseGatesConfig,
    GateEvaluationResult,
]


def test_interpretation_accepts_valid_section_6_2_payload() -> None:
    slot = Slot(
        key="quantity",
        literal="2 एकर",
        normalized=Decimal("2"),
        unit="acre",
        provenance="USER_TEXT",
        needs_confirmation=True,
        evidence_ref="ev_mach_directory_syn",
    )
    intent = Intent(
        skill="MACHINE",
        action="CREATE_DRAFT",
        slots=[slot],
        uncertain_fields=[],
    )
    interp = Interpretation(
        request_id=uuid4(),
        language="mr",
        intents=[intent],
        missing_fields=[],
        clarification_question=None,
        evidence_refs=["ev_mach_directory_syn"],
        risk_flags=[],
        needs_review=False,
        model_id="khetraah-rule-supervisor-v1",
        prompt_version="supervisor_v1.0.0",
        proposal_only=True,
    )
    assert interp.proposal_only is True
    assert interp.intents[0].slots[0].unit == "acre"


def test_interpretation_forbids_extra_fields() -> None:
    with pytest.raises(ValidationError):
        Slot(
            key="quantity",
            literal="2",
            normalized="2",
            unit="acre",
            provenance="USER_TEXT",
            needs_confirmation=True,
            evidence_ref=None,
            unexpected_field="should_fail",  # type: ignore[call-arg]
        )


def test_interpretation_forbids_proposal_only_false() -> None:
    with pytest.raises(ValidationError):
        Interpretation(
            request_id=uuid4(),
            language="en",
            intents=[],
            missing_fields=[],
            clarification_question=None,
            evidence_refs=[],
            risk_flags=[],
            needs_review=False,
            model_id="test",
            prompt_version="v1",
            proposal_only=False,  # type: ignore[arg-type]
        )


def test_slot_rejects_unstandardized_local_unit_in_unit_field() -> None:
    with pytest.raises(ValidationError):
        Slot(
            key="quantity",
            literal="40 guntha",
            normalized="40",
            unit="guntha",  # type: ignore[arg-type]
            provenance="USER_TEXT",
            needs_confirmation=True,
            evidence_ref=None,
        )


def test_all_strict_models_count() -> None:
    assert len(ALL_STRICT_MODELS) == 22


@pytest.mark.parametrize("model_cls", ALL_STRICT_MODELS, ids=lambda cls: cls.__name__)
def test_all_models_inherit_strict_extra_forbid(model_cls: type[StrictModel]) -> None:
    assert issubclass(model_cls, StrictModel)
    assert issubclass(model_cls, BaseModel)
    assert model_cls.model_config.get("extra") == "forbid"

    with pytest.raises(ValidationError) as exc_info:
        model_cls.model_validate({"unexpected_field": "should_fail"})

    assert any(
        err["type"] == "extra_forbidden" and err["loc"] == ("unexpected_field",)
        for err in exc_info.value.errors()
    )
