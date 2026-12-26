"""Unit tests for deterministic guided intake router and localized template composer."""

from __future__ import annotations

from config.flags import load_settings
from graph.compose import compose_deterministic_response
from graph.intake import route_guided_intake
from models.requests import ComposeRequest, GuidedFormInput, InterpretRequest


def _test_settings():
    return load_settings({"KHETRAAH_ENV": "test", "SARVAM_ADAPTER_MODE": "deterministic"})


def test_guided_marathi_machine_intake_creates_typed_draft_with_confirmations() -> None:
    settings = _test_settings()
    req = InterpretRequest(
        channel="PWA",
        language="mr-IN",
        selected_skill="MACHINE",
        text="शुक्रवारी सकाळी पूर्व शेत 2 एकर साठी रोटाव्हेटर हवा आहे",
        transcript_provenance="ASR",
        transcript_confidence=0.91,
    )
    res = route_guided_intake(req, settings.flags)
    assert res.proposal_only is True
    assert len(res.intents) == 1
    intent = res.intents[0]
    assert intent.skill == "MACHINE"
    slot_map = {s.key: s for s in intent.slots}
    assert slot_map["operation"].normalized == "ROTAVATOR"
    assert str(slot_map["area"].normalized) == "2"
    assert slot_map["area"].unit == "acre"
    assert slot_map["area"].needs_confirmation is True
    assert "plot_ref" in slot_map


def test_guided_form_user_confirmed_fields_clear_confirmation_flag() -> None:
    settings = _test_settings()
    req = InterpretRequest(
        channel="PWA",
        language="en-IN",
        selected_skill="LABOUR",
        form_fields=GuidedFormInput(
            operation="MANUAL_CLEANUP",
            requested_date="2027-01-02",
            worker_count="4",
            user_confirmed_fields=["requested_date", "worker_count"],
        ),
    )
    res = route_guided_intake(req, settings.flags)
    assert res.intents[0].action == "CREATE_DRAFT"
    assert res.missing_fields == []
    slot_map = {s.key: s for s in res.intents[0].slots}
    assert slot_map["worker_count"].provenance == "USER_CONFIRMED"
    assert slot_map["worker_count"].needs_confirmation is False


def test_ambiguous_15_50_number_forces_clarification_and_readback() -> None:
    settings = _test_settings()
    req = InterpretRequest(
        channel="TELEGRAM",
        language="hi-IN",
        selected_skill="LABOUR",
        text="शनिवार के लिए 15/50 मजदूर चाहिए",
        transcript_provenance="ASR",
    )
    res = route_guided_intake(req, settings.flags)
    assert "AMBIGUOUS_NUMERIC_INPUT" in res.risk_flags
    assert res.intents[0].action == "CLARIFY"
    assert "ambiguous_number" in res.intents[0].uncertain_fields
    assert res.clarification_question is not None


def test_unsupported_locale_routes_to_human_help() -> None:
    settings = _test_settings()
    req = InterpretRequest(language="kn-IN", selected_skill="MACHINE", text="Need tractor")
    res = route_guided_intake(req, settings.flags)
    assert "UNSUPPORTED_LOCALE" in res.risk_flags
    assert res.needs_review is True
    assert res.intents[0].action == "HUMAN_HELP"


def test_phase1_blocks_freeform_multi_intent_without_guided_category() -> None:
    settings = _test_settings()
    req = InterpretRequest(
        language="en-IN",
        selected_skill=None,
        text="Need rotavator tractor Friday and 4 workers Saturday and soil card check",
    )
    res = route_guided_intake(req, settings.flags)
    assert "PHASE2_MULTI_INTENT_DISABLED" in res.risk_flags
    assert res.intents[0].action == "CLARIFY"
    assert "selected_skill" in res.missing_fields


def test_composer_rewrites_fabricated_confirmation_dosage_and_genuine_claims() -> None:
    # Fabricated confirmation
    c1 = compose_deterministic_response(
        ComposeRequest(
            language="en-IN",
            template_kind="DRAFT_SUMMARY",
            canonical_status="AWAITING_PROVIDER",
            candidate_text="Your tractor booking is confirmed automatically.",
        )
    )
    assert c1.policy_rewritten is True
    assert "FABRICATED_CONFIRMATION_BLOCKED" in c1.risk_flags
    assert "proposal only" in c1.message.lower()

    # Unsupported dosage
    c2 = compose_deterministic_response(
        ComposeRequest(
            language="mr-IN",
            template_kind="SOIL_SUMMARY",
            canonical_status="NEEDS_CORRECTION",
            candidate_text="Apply 50 kg/acre of urea immediately.",
        )
    )
    assert c2.policy_rewritten is True
    assert "UNSUPPORTED_DOSAGE_BLOCKED" in c2.risk_flags
    assert "50 kg" not in c2.message

    # Genuine seed claim
    c3 = compose_deterministic_response(
        ComposeRequest(
            language="hi-IN",
            template_kind="SEED_SUMMARY",
            canonical_status="MATCH_FOUND",
            candidate_text="This seed packet is 100% genuine.",
        )
    )
    assert c3.policy_rewritten is True
    assert "GENUINE_SEED_CLAIM_BLOCKED" in c3.risk_flags
    assert "NOT_ESTABLISHED" in c3.message
