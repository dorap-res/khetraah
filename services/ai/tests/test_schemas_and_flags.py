"""Unit tests for Buildbook Section 6.2 Pydantic v2 schemas and Phase 2 feature-flag gates."""

from __future__ import annotations

from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError

from config.flags import (
    FeatureFlags,
    Phase2GateReport,
    assert_no_business_db_credentials,
    load_settings,
    resolve_feature_flags,
)
from graph.supervisor import Phase2LangGraphSupervisorStub, Phase2NotEnabledError
from models.requests import Intent, Interpretation, InterpretRequest, Slot


def test_section_6_2_schemas_accept_valid_payload() -> None:
    slot = Slot(
        key="area",
        literal="2 acre",
        normalized=Decimal("2"),
        unit="acre",
        provenance="ASR",
        needs_confirmation=True,
        evidence_ref="med_demo_001",
    )
    intent = Intent(
        skill="MACHINE",
        action="CREATE_DRAFT",
        slots=[slot],
        uncertain_fields=[],
    )
    interp = Interpretation(
        request_id=uuid4(),
        language="mr-IN",
        intents=[intent],
        missing_fields=["requested_date"],
        clarification_question="Which Friday date?",
        evidence_refs=["med_demo_001"],
        risk_flags=[],
        needs_review=False,
        model_id="khetraah-deterministic-intake-v1",
        prompt_version="phase1",
    )
    assert interp.proposal_only is True
    assert interp.intents[0].slots[0].normalized == Decimal("2")


def test_section_6_2_schemas_forbid_extra_fields_and_non_proposal() -> None:
    with pytest.raises(ValidationError):
        Slot.model_validate(
            {
                "key": "area",
                "provenance": "USER_TEXT",
                "needs_confirmation": True,
                "extra_key": "disallowed",
            }
        )

    with pytest.raises(ValidationError):
        Intent.model_validate(
            {
                "skill": "MACHINE",
                "action": "CREATE_DRAFT",
                "slots": [],
                "uncertain_fields": [],
                "auto_execute": True,
            }
        )

    with pytest.raises(ValidationError):
        Interpretation.model_validate(
            {
                "request_id": str(uuid4()),
                "language": "en-IN",
                "intents": [],
                "model_id": "test",
                "prompt_version": "v1",
                "proposal_only": False,
            }
        )


def test_read_only_service_rejects_business_db_credentials() -> None:
    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        assert_no_business_db_credentials({"DATABASE_URL": "postgres://user:pass@host/db"})

    with pytest.raises(RuntimeError, match="SQLX_DATABASE_URL"):
        load_settings({"SQLX_DATABASE_URL": "postgres://user:pass@host/db"})


def test_production_refuses_deterministic_mock_sarvam_adapter() -> None:
    with pytest.raises(ValueError, match="KR-21"):
        load_settings(
            {
                "KHETRAAH_ENV": "production",
                "SARVAM_ADAPTER_MODE": "deterministic",
            }
        )


def test_phase2_flags_blocked_in_staging_and_production_without_900_utterance_gate() -> None:
    requested = FeatureFlags(
        enable_langgraph_supervisor=True,
        enable_sarvam_105b_chat=True,
        enable_bulbul_tts=True,
        enable_pgvector_rag=True,
        enable_freeform_multi_intent=True,
    )

    for env in ("staging", "production"):
        resolved = resolve_feature_flags(env, requested, gate_report=None)  # type: ignore[arg-type]
        assert resolved.phase2_gate_passed is False
        assert resolved.effective.any_phase2_enabled() is False
        assert len(resolved.blocked_flags) == 5

    # Failing adversarial count blocks rollout even if macro F1 is high
    bad_adv = Phase2GateReport(
        total_utterances=950,
        marathi_utterances=250,
        hindi_utterances=250,
        english_utterances=250,
        intent_macro_f1=0.95,
        critical_slot_exact_match=0.98,
        noisy_stt_wer=0.15,
        factual_grounded_rate=0.99,
        critical_adversarial_failures=1,
        holdout_by_speaker_village=True,
        signed_by_ci=True,
    )
    resolved_bad = resolve_feature_flags("production", requested, gate_report=bad_adv)
    assert resolved_bad.phase2_gate_passed is False
    assert resolved_bad.effective.any_phase2_enabled() is False

    # Passing report unlocks Phase 2 flags
    good_report = Phase2GateReport(
        total_utterances=920,
        marathi_utterances=240,
        hindi_utterances=240,
        english_utterances=240,
        intent_macro_f1=0.92,
        critical_slot_exact_match=0.96,
        noisy_stt_wer=0.20,
        factual_grounded_rate=0.96,
        critical_adversarial_failures=0,
        holdout_by_speaker_village=True,
        signed_by_ci=True,
    )
    resolved_good = resolve_feature_flags("staging", requested, gate_report=good_report)
    assert resolved_good.phase2_gate_passed is True
    assert resolved_good.effective.enable_langgraph_supervisor is True
    assert resolved_good.blocked_flags == []


@pytest.mark.anyio
async def test_phase2_supervisor_stub_refuses_execution_when_blocked() -> None:
    settings = load_settings({"KHETRAAH_ENV": "test", "SARVAM_ADAPTER_MODE": "deterministic"})
    supervisor = Phase2LangGraphSupervisorStub(settings.flags)
    assert supervisor.is_enabled is False
    with pytest.raises(Phase2NotEnabledError):
        await supervisor.run(InterpretRequest(language="en-IN", text="Need tractor and crew"))
