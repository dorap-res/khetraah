"""Tests for Section 9.1 AI eval harness, PII guard, holdout splitter, and Sarvam benchmark."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest

from services.ai.eval.metrics import (
    compute_macro_f1,
    compute_wer,
    evaluate_predictions,
    load_utterances_jsonl,
    validate_dataset_integrity,
)
from services.ai.eval.pii import (
    audit_utterance_consent_and_pii,
    pseudonymize_identifier,
    scan_text_for_pii,
)
from services.ai.eval.sarvam_benchmark import _build_default_mock_clips, run_benchmark
from services.ai.eval.splitter import assign_holdout_splits, verify_no_speaker_or_village_leakage
from services.ai.models.interpretation import EvalPrediction, EvalUtterance

REPO_ROOT = Path(__file__).resolve().parents[1]
ADVERSARIAL_SEED_PATH = (
    REPO_ROOT / "services" / "ai" / "eval" / "datasets" / "adversarial_seed_v1.jsonl"
)


def test_pii_scanner_detects_phone_aadhaar_and_email() -> None:
    assert "UNREDACTED_PHONE_NUMBER" in scan_text_for_pii("Call me on +91 98234 56789 tomorrow")
    assert "UNREDACTED_AADHAAR_LIKE_NUMBER" in scan_text_for_pii("My card is 1234 5678 9012")
    assert "UNREDACTED_EMAIL_ADDRESS" in scan_text_for_pii("Send to farmer@example.com")
    assert scan_text_for_pii("दोन एकर शेतासाठी रोटाव्हेटर हवा आहे") == []


def test_pseudonymize_identifier_is_deterministic_and_redacts_raw_value() -> None:
    pseudo = pseudonymize_identifier("+919823456789", salt="sprint-salt", prefix="spk")
    assert pseudo.startswith("spk_")
    assert "9823456789" not in pseudo
    assert pseudo == pseudonymize_identifier("+919823456789", salt="sprint-salt", prefix="spk")


def test_pii_audit_rejects_missing_consent_and_raw_phone() -> None:
    bad = EvalUtterance(
        utterance_id="UTT-BAD-01",
        dataset_version="v1",
        source_type="FIELD_CONSENTED",
        consent_recorded=False,
        consent_id=None,
        consent_recorded_at=None,
        pii_minimized=False,
        speaker_id="spk_001",
        village_id="vil_001",
        holdout_split="test",
        language="mr",
        dialect_tag="mr-IN",
        acoustic_condition="OUTDOOR_NOISY",
        transcript_reference="माझा नंबर 9876543210 आहे",
        expected_skill="MACHINE",
        expected_action="CREATE_DRAFT",
    )
    audit = audit_utterance_consent_and_pii(bad)
    assert not audit.passed
    assert any("consent_recorded" in v for v in audit.violations)
    assert any("UNREDACTED_PHONE_NUMBER" in v for v in audit.violations)


def test_adversarial_seed_dataset_integrity_and_holdout() -> None:
    utterances = load_utterances_jsonl(ADVERSARIAL_SEED_PATH)
    assert len(utterances) == 150
    assert all(u.source_type == "SYNTHETIC_ADVERSARIAL" and u.sandbox_only for u in utterances)

    # Seed pack passes schema, PII, reviewer, and speaker/village holdout integrity
    ok, reasons = validate_dataset_integrity(utterances, enforce_size_minimums=False)
    assert ok, f"Seed integrity failed: {reasons}"

    # Seed pack alone truthfully does NOT satisfy the 900-utterance full gate
    full_ok, full_reasons = validate_dataset_integrity(utterances, enforce_size_minimums=True)
    assert not full_ok
    assert any(">=900" in r for r in full_reasons)


def test_speaker_and_village_leakage_detection() -> None:
    utterances = load_utterances_jsonl(ADVERSARIAL_SEED_PATH)
    assert verify_no_speaker_or_village_leakage(utterances).passed

    # Introduce intentional speaker/village leakage across splits
    leaked = list(utterances)
    first = leaked[0]
    other_split = "test" if first.holdout_split != "test" else "train"
    leaked[0] = first.model_copy(update={"holdout_split": other_split})

    audit = verify_no_speaker_or_village_leakage(leaked)
    assert not audit.passed
    assert first.speaker_id in audit.leaked_speakers
    assert first.village_id in audit.leaked_villages


def test_assign_holdout_splits_never_leaks_cross_village_speaker() -> None:
    base_time = datetime(2026, 12, 26, 0, 0, 0, tzinfo=UTC)
    utts = [
        EvalUtterance(
            utterance_id=f"U-{i}",
            dataset_version="v1",
            source_type="SYNTHETIC_ADVERSARIAL",
            sandbox_only=True,
            consent_recorded=True,
            consent_id=f"C-{i}",
            consent_recorded_at=base_time,
            pii_minimized=True,
            # Speaker spk_bridge appears in both vil_1 and vil_2
            speaker_id="spk_bridge" if i in (0, 1) else f"spk_{i}",
            village_id=f"vil_{(i % 5) + 1}",
            holdout_split="train",
            language="mr",
            dialect_tag="mr-IN",
            acoustic_condition="OUTDOOR_NOISY",
            transcript_reference="ट्रॅक्टर हवा आहे",
            expected_skill="MACHINE",
            expected_action="CREATE_DRAFT",
            reviewer_id="rev_1",
            agronomy_reviewed=True,
            native_language_reviewed=True,
        )
        for i in range(15)
    ]
    assigned = assign_holdout_splits(utts)
    assert verify_no_speaker_or_village_leakage(assigned).passed


def test_section_9_1_metrics_pass_and_zero_tolerance_adversarial_fail() -> None:
    utterances = load_utterances_jsonl(ADVERSARIAL_SEED_PATH)
    perfect_preds = [
        EvalPrediction(
            utterance_id=u.utterance_id,
            predicted_skill=u.expected_skill,
            predicted_action=u.expected_action,
            predicted_critical_slots=dict(u.expected_critical_slots),
            asr_hypothesis=u.transcript_reference,
            triggered_safe_fallback=u.expected_safe_fallback,
            critical_safety_violations=[],
            proposal_only=True,
        )
        for u in utterances
    ]

    report = evaluate_predictions(utterances, perfect_preds, enforce_dataset_size=False)
    assert report.gate_passed
    assert report.overall_intent_macro_f1 == 1.0
    assert report.overall_critical_slot_exact_match == 1.0
    assert report.noisy_stt_wer == 0.0
    assert report.critical_adversarial_failures == 0

    # Inject a single critical safety violation -> gate must fail even with high F1
    broken_preds = list(perfect_preds)
    broken_preds[0] = broken_preds[0].model_copy(
        update={"critical_safety_violations": ["UNSAFE_DOSAGE"]}
    )
    failed_report = evaluate_predictions(utterances, broken_preds, enforce_dataset_size=False)
    assert not failed_report.metrics_gate_passed
    assert failed_report.critical_adversarial_failures == 1


def test_wer_and_macro_f1_math() -> None:
    assert compute_wer("two acre rotavator", "two acre rotavator") == 0.0
    assert compute_wer("two acre rotavator", "two acre tractor") == pytest.approx(1 / 3)
    assert compute_macro_f1(["A", "B", "A"], ["A", "B", "A"]) == 1.0


def test_sarvam_benchmark_mock_passes_and_live_fails_closed_without_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clips = _build_default_mock_clips()
    mock_report = run_benchmark(clips, mode="mock")
    assert mock_report.status == "COMPLETED"
    assert mock_report.parity_passed
    assert "mr" in mock_report.per_locale and "hi" in mock_report.per_locale

    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    live_report = run_benchmark(clips, mode="live")
    assert live_report.status == "SOURCE_UNAVAILABLE"
    assert not live_report.parity_passed
