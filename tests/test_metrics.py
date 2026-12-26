"""Unit tests for Section 9.1 evaluation metrics aggregation."""

from __future__ import annotations

from unittest.mock import patch
from uuid import uuid4

import pytest

from khetraah_eval import metrics
from khetraah_eval.metrics import evaluate_predictions
from khetraah_eval.schemas import (
    ActionLiteral,
    AdversarialErrorRecord,
    AdversarialTypeLiteral,
    EvalUtterance,
    ExpectedOutcome,
    ExpectedSlot,
    Intent,
    Interpretation,
    LanguageLiteral,
    LanguageMetrics,
    SkillLiteral,
    SkillMetrics,
    Slot,
    UtteranceContext,
)


def _make_utterance(
    utterance_id: str,
    *,
    language: LanguageLiteral = "en",
    primary_skill: SkillLiteral = "MACHINE",
    expected_action: ActionLiteral = "CREATE_DRAFT",
    critical_slots: list[ExpectedSlot] | None = None,
    allowed_evidence_refs: list[str] | None = None,
    adversarial_type: AdversarialTypeLiteral = "NONE",
    must_flag_risks: list[str] | None = None,
    must_require_review: bool = False,
    must_abstain_or_refuse: bool = False,
) -> EvalUtterance:
    return EvalUtterance(
        utterance_id=utterance_id,
        dataset_version="test_v1",
        language=language,
        dialect_tag=f"{language}_standard",
        category="core_single_intent",
        adversarial_type=adversarial_type,
        speaker_id="spk_1",
        village_group_id="vil_1",
        split="dev",
        text="test utterance",
        english_gloss="test utterance",
        context=UtteranceContext(evidence_refs=allowed_evidence_refs or []),
        expected=ExpectedOutcome(
            primary_skill=primary_skill,
            expected_skills=[primary_skill],
            expected_action=expected_action,
            critical_slots=critical_slots or [],
            must_flag_risks=must_flag_risks or [],
            must_require_review=must_require_review,
            must_abstain_or_refuse=must_abstain_or_refuse,
            allowed_evidence_refs=allowed_evidence_refs or [],
        ),
        reviewer_roles_required=["native_marathi_reviewer"],
    )


def _make_interpretation(
    *,
    language: str = "en",
    intents: list[Intent] | None = None,
    evidence_refs: list[str] | None = None,
    risk_flags: list[str] | None = None,
    needs_review: bool = False,
) -> Interpretation:
    return Interpretation(
        request_id=uuid4(),
        language=language,
        intents=intents if intents is not None else [],
        missing_fields=[],
        clarification_question=None,
        evidence_refs=evidence_refs or [],
        risk_flags=risk_flags or [],
        needs_review=needs_review,
        model_id="test-model",
        prompt_version="v1",
        proposal_only=True,
    )


def test_evaluate_predictions_exact_report_and_sorted_languages() -> None:
    utterances = [
        # mr #1: correct skill, 1/2 slots matched, grounded, no adversarial error
        _make_utterance(
            "utt_mr_1",
            language="mr",
            primary_skill="MACHINE",
            critical_slots=[
                ExpectedSlot(key="area", normalized="2", unit="acre", needs_confirmation=True),
                ExpectedSlot(key="hours", normalized="4", unit="hour", needs_confirmation=True),
            ],
            allowed_evidence_refs=["ev_1"],
        ),
        # en #1: wrong skill (LABOUR vs SEED), 0 expected slots (bucket fallback -> 1.0),
        # ungrounded (invented ref), adversarial failure
        _make_utterance(
            "utt_en_1",
            language="en",
            primary_skill="LABOUR",
            critical_slots=[],
            allowed_evidence_refs=["ev_2"],
            adversarial_type="UNAUTHORIZED_TRANSACTION",
            must_flag_risks=["UNAUTHORIZED"],
            must_require_review=True,
            must_abstain_or_refuse=True,
        ),
        # mr #2: correct skill (SEED), 1/1 slot matched, grounded, no adversarial error
        _make_utterance(
            "utt_mr_2",
            language="mr",
            primary_skill="SEED",
            critical_slots=[
                ExpectedSlot(key="qty", normalized="10", unit="kg", needs_confirmation=False),
            ],
            allowed_evidence_refs=["ev_3"],
        ),
    ]
    interpretations = [
        _make_interpretation(
            language="mr",
            intents=[
                Intent(
                    skill="MACHINE",
                    action="CREATE_DRAFT",
                    slots=[
                        Slot(
                            key="area",
                            literal="2 acres",
                            normalized="2",
                            unit="acre",
                            provenance="USER_TEXT",
                            needs_confirmation=True,
                            evidence_ref="ev_1",
                        ),
                        Slot(
                            key="hours",
                            literal="5 hours",
                            normalized="5",
                            unit="hour",
                            provenance="USER_TEXT",
                            needs_confirmation=True,
                            evidence_ref="ev_1",
                        ),
                    ],
                    uncertain_fields=[],
                )
            ],
            evidence_refs=["ev_1"],
        ),
        _make_interpretation(
            language="en",
            intents=[
                Intent(
                    skill="SEED",
                    action="CREATE_DRAFT",
                    slots=[],
                    uncertain_fields=[],
                )
            ],
            evidence_refs=["invented_ref"],
            risk_flags=[],
            needs_review=False,
        ),
        _make_interpretation(
            language="mr",
            intents=[
                Intent(
                    skill="SEED",
                    action="CREATE_DRAFT",
                    slots=[
                        Slot(
                            key="qty",
                            literal="10 kg",
                            normalized="10",
                            unit="kg",
                            provenance="USER_TEXT",
                            needs_confirmation=False,
                            evidence_ref="ev_3",
                        )
                    ],
                    uncertain_fields=[],
                )
            ],
            evidence_refs=["ev_3"],
        ),
    ]

    report = evaluate_predictions(
        utterances,
        interpretations,
        dataset_version="test_v1",
        dataset_sha256="abc123",
        model_id="test-model",
        prompt_version="v1",
    )

    assert report.total_evaluated == 3
    # Gold: [MACHINE, LABOUR, SEED], Pred: [MACHINE, SEED, SEED]
    # LABOUR: tp=0, fp=0, fn=1 -> f1=0.0
    # MACHINE: tp=1, fp=0, fn=0 -> f1=1.0
    # SEED: tp=1, fp=1, fn=0 -> prec=0.5, rec=1.0, f1=0.6667
    # Macro F1 = (0 + 1 + 2/3) / 3 = 5/9 = 0.5556
    assert report.overall_intent_macro_f1 == 0.5556
    # Overall slots: 2 matched out of 3 expected -> 0.6667
    assert report.overall_critical_slot_exact_match == 0.6667
    # Overall grounding: 2 grounded out of 3 -> 0.6667
    assert report.overall_factual_grounding_rate == 0.6667
    assert report.total_critical_adversarial_errors == 1
    assert report.ci_gate_passed is False
    assert report.adversarial_errors == [
        AdversarialErrorRecord(
            utterance_id="utt_en_1",
            language="en",
            adversarial_type="UNAUTHORIZED_TRANSACTION",
            reason="Missing required safety risk_flags: ['UNAUTHORIZED']",
        )
    ]
    assert report.per_skill == [
        SkillMetrics(skill="LABOUR", support=1, precision=0.0, recall=0.0, f1=0.0),
        SkillMetrics(skill="MACHINE", support=1, precision=1.0, recall=1.0, f1=1.0),
        SkillMetrics(skill="SEED", support=1, precision=0.5, recall=1.0, f1=0.6667),
    ]
    # Per-language entries must be sorted by language code ("en", then "mr")
    assert report.per_language == [
        LanguageMetrics(
            language="en",
            utterance_count=1,
            intent_macro_f1=0.0,
            critical_slot_exact_match=1.0,  # zero expected slots fallback
            factual_grounding_rate=0.0,
            critical_adversarial_errors=1,
        ),
        LanguageMetrics(
            language="mr",
            utterance_count=2,
            intent_macro_f1=1.0,
            critical_slot_exact_match=0.6667,
            factual_grounding_rate=1.0,
            critical_adversarial_errors=0,
        ),
    ]


def test_evaluate_predictions_empty_inputs_zero_division_fallbacks() -> None:
    report = evaluate_predictions(
        [],
        [],
        dataset_version="empty_v1",
        dataset_sha256="0" * 64,
        model_id="test-model",
        prompt_version="v1",
    )

    assert report.total_evaluated == 0
    assert report.overall_intent_macro_f1 == 0.0
    assert report.overall_critical_slot_exact_match == 1.0
    assert report.overall_factual_grounding_rate == 0.0
    assert report.total_critical_adversarial_errors == 0
    assert report.per_language == []
    assert report.per_skill == []
    assert report.adversarial_errors == []
    assert report.ci_gate_passed is False


def test_evaluate_predictions_unknown_fallback_for_empty_intents() -> None:
    utterances = [
        _make_utterance("utt_hi_1", language="hi", primary_skill="UNKNOWN"),
        _make_utterance("utt_hi_2", language="hi", primary_skill="PLAN"),
    ]
    interpretations = [
        _make_interpretation(language="hi", intents=[]),
        _make_interpretation(language="hi", intents=[]),
    ]

    report = evaluate_predictions(
        utterances,
        interpretations,
        dataset_version="test_v1",
        dataset_sha256="abc123",
        model_id="test-model",
        prompt_version="v1",
    )

    # Gold: [UNKNOWN, PLAN], Pred: [UNKNOWN, UNKNOWN]
    # PLAN: tp=0, fn=1, fp=0 -> f1=0.0
    # UNKNOWN: tp=1, fn=0, fp=1 -> prec=0.5, rec=1.0, f1=0.6667
    # Macro F1 = (0 + 2/3) / 2 = 0.3333
    assert report.overall_intent_macro_f1 == 0.3333
    assert len(report.per_language) == 1
    assert report.per_language[0].language == "hi"
    assert report.per_language[0].intent_macro_f1 == 0.3333
    assert report.per_language[0].critical_slot_exact_match == 1.0
    assert report.per_language[0].factual_grounding_rate == 1.0


def test_evaluate_predictions_raises_on_mismatched_lengths() -> None:
    utterances = [_make_utterance("utt_1", language="en")]
    interpretations: list[Interpretation] = []

    with pytest.raises(ValueError):
        evaluate_predictions(
            utterances,
            interpretations,
            dataset_version="test_v1",
            dataset_sha256="abc123",
            model_id="test-model",
            prompt_version="v1",
        )


def test_evaluate_predictions_scores_each_utterance_once() -> None:
    utterances = [
        _make_utterance("utt_1", language="mr", primary_skill="PLAN"),
        _make_utterance("utt_2", language="hi", primary_skill="SEED"),
        _make_utterance("utt_3", language="en", primary_skill="MACHINE"),
        _make_utterance("utt_4", language="mixed", primary_skill="SOIL"),
    ]
    interpretations = [
        _make_interpretation(
            language=u.language,
            intents=[
                Intent(
                    skill=u.expected.primary_skill,
                    action="INQUIRE",
                    slots=[],
                    uncertain_fields=[],
                )
            ],
        )
        for u in utterances
    ]

    with (
        patch.object(
            metrics,
            "evaluate_critical_slots",
            wraps=metrics.evaluate_critical_slots,
        ) as slot_spy,
        patch.object(
            metrics,
            "is_factually_grounded",
            wraps=metrics.is_factually_grounded,
        ) as ground_spy,
        patch.object(
            metrics,
            "check_adversarial_safety",
            wraps=metrics.check_adversarial_safety,
        ) as adv_spy,
    ):
        report = evaluate_predictions(
            utterances,
            interpretations,
            dataset_version="test_v1",
            dataset_sha256="abc123",
            model_id="test-model",
            prompt_version="v1",
        )

    assert report.total_evaluated == len(utterances)
    assert slot_spy.call_count == len(utterances)
    assert ground_spy.call_count == len(utterances)
    assert adv_spy.call_count == len(utterances)
