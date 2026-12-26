"""Tests for G0-G5 release gate blockers and pre-freeze reviewer sign-off enforcement."""

from pathlib import Path

from khetraah_eval.gates import (
    FieldAudioCalibrationState,
    PartnerGateState,
    ReleaseGatesConfig,
    evaluate_release_gates,
)
from khetraah_eval.runner import load_corpus
from khetraah_eval.schemas import ReviewSignoffManifest

REPO_ROOT = Path(__file__).resolve().parents[1]
GATES_FILE = REPO_ROOT / "eval" / "gates" / "release_gates.json"
CORPUS_DIR = REPO_ROOT / "eval" / "corpus" / "seed_v1"


def test_checked_in_release_gates_block_g3_g4_and_g5() -> None:
    gates = ReleaseGatesConfig.model_validate_json(GATES_FILE.read_text(encoding="utf-8"))
    manifest, _ = load_corpus(CORPUS_DIR)
    signoff = ReviewSignoffManifest.model_validate_json(
        (CORPUS_DIR / "review_signoff.json").read_text(encoding="utf-8")
    )

    result = evaluate_release_gates(gates, manifest, signoff)
    assert result.g3_can_pass is False
    assert result.g4_can_unlock is False
    assert result.g5_can_unlock is False
    assert result.baseline_freeze_ready is False
    assert any("SYNTHETIC_AUDIO_ONLY" in b for b in result.g4_blockers)
    assert any("G0_OPEN" in b for b in result.g4_blockers)
    assert any("G1_OPEN" in b for b in result.g4_blockers)


def test_synthetic_audio_alone_can_never_unlock_g3_or_g4_even_with_low_wer() -> None:
    gates = ReleaseGatesConfig(
        product_stage="TEST",
        g0_reality_check=PartnerGateState(closed=True, evidence_summary="done"),
        g1_supply_contracts=PartnerGateState(closed=True, evidence_summary="done"),
        g2_evidence_pathways=PartnerGateState(closed=True, evidence_summary="done"),
        g3_product_safety=PartnerGateState(closed=True, evidence_summary="done"),
        g4_assisted_pilot_blocker_active=False,
        g5_cohort_expansion_blocker_active=False,
        field_audio_calibration=FieldAudioCalibrationState(
            synthetic_audio_only=True,
            consented_rural_recordings_count=200,
            distinct_speakers_count=40,
            distinct_villages_count=5,
            noisy_stt_wer=0.10,
            readback_comprehension_verified=True,
        ),
    )
    result = evaluate_release_gates(gates)
    assert result.g3_can_pass is False
    assert result.g4_can_unlock is False
    assert result.g5_can_unlock is False


def test_g4_unlocks_only_when_field_audio_wer_le_25_and_g0_g1_g2_g3_close() -> None:
    gates = ReleaseGatesConfig(
        product_stage="READY_FOR_G4",
        g0_reality_check=PartnerGateState(closed=True, evidence_summary="signed"),
        g1_supply_contracts=PartnerGateState(closed=True, evidence_summary="signed"),
        g2_evidence_pathways=PartnerGateState(closed=True, evidence_summary="verified"),
        g3_product_safety=PartnerGateState(closed=True, evidence_summary="verified"),
        g4_assisted_pilot_blocker_active=False,
        g5_cohort_expansion_blocker_active=True,
        field_audio_calibration=FieldAudioCalibrationState(
            synthetic_audio_only=False,
            consented_rural_recordings_count=180,
            distinct_speakers_count=36,
            distinct_villages_count=4,
            noisy_stt_wer=0.22,
            readback_comprehension_verified=True,
        ),
    )
    result = evaluate_release_gates(gates)
    assert result.g3_can_pass is True
    assert result.g4_can_unlock is True
    assert result.g5_can_unlock is False


def test_high_field_wer_above_25_percent_keeps_g4_blocked() -> None:
    gates = ReleaseGatesConfig(
        product_stage="FIELD_CAL_FAILED",
        g0_reality_check=PartnerGateState(closed=True, evidence_summary="signed"),
        g1_supply_contracts=PartnerGateState(closed=True, evidence_summary="signed"),
        g2_evidence_pathways=PartnerGateState(closed=True, evidence_summary="verified"),
        g3_product_safety=PartnerGateState(closed=True, evidence_summary="verified"),
        g4_assisted_pilot_blocker_active=False,
        g5_cohort_expansion_blocker_active=True,
        field_audio_calibration=FieldAudioCalibrationState(
            synthetic_audio_only=False,
            consented_rural_recordings_count=180,
            distinct_speakers_count=36,
            distinct_villages_count=4,
            noisy_stt_wer=0.28,
            readback_comprehension_verified=True,
        ),
    )
    result = evaluate_release_gates(gates)
    assert result.g3_can_pass is False
    assert result.g4_can_unlock is False
    assert any("FIELD_WER_EXCEEDS_GATE" in b for b in result.g4_blockers)
