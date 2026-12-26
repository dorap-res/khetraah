"""Release gate blocker & pre-freeze reviewer sign-off verification for KhetRaah.

Enforces `KhetRaah_Product_PRD_v2.0.md:L64-L69` and `KhetRaah_Engineering_Buildbook_v2.0.md:L490-L496`:
- G3 product safety and G4/G5 pilot rollout MUST remain blocked on synthetic audio alone.
- G4 assisted pilot requires real consented rural recordings with noisy STT WER <= 25%
  AND closed G0 (reality check) and G1 (supply partner contracts) gates.
- Baseline corpus freeze requires sign-off from native Marathi reviewer, native Hindi
  reviewer, and a qualified agronomist matching the exact corpus SHA-256.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from pydantic import BaseModel, ConfigDict

from khetraah_eval.schemas import CorpusManifest, ReviewSignoffManifest


class FieldAudioCalibrationState(BaseModel):
    model_config = ConfigDict(extra="forbid")

    synthetic_audio_only: bool
    consented_rural_recordings_count: int
    min_required_consented_recordings: int = 150
    distinct_speakers_count: int
    distinct_villages_count: int
    noisy_stt_wer: float | None = None
    max_allowed_noisy_stt_wer: float = 0.25
    readback_comprehension_verified: bool = False


class PartnerGateState(BaseModel):
    model_config = ConfigDict(extra="forbid")

    closed: bool = False
    evidence_summary: str


class ReleaseGatesConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: int = 1
    product_stage: str
    g0_reality_check: PartnerGateState
    g1_supply_contracts: PartnerGateState
    g2_evidence_pathways: PartnerGateState
    g3_product_safety: PartnerGateState
    g4_assisted_pilot_blocker_active: bool = True
    g5_cohort_expansion_blocker_active: bool = True
    field_audio_calibration: FieldAudioCalibrationState


class GateEvaluationResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    g3_can_pass: bool
    g4_can_unlock: bool
    g5_can_unlock: bool
    g4_blockers: list[str]
    g5_blockers: list[str]
    baseline_freeze_ready: bool
    baseline_freeze_blockers: list[str]


def evaluate_release_gates(
    gates: ReleaseGatesConfig,
    manifest: CorpusManifest | None = None,
    signoff: ReviewSignoffManifest | None = None,
) -> GateEvaluationResult:
    """Evaluate hard G3/G4/G5 release blockers and baseline freeze sign-off requirements."""
    g4_blockers: list[str] = []
    cal = gates.field_audio_calibration

    if cal.synthetic_audio_only:
        g4_blockers.append(
            "SYNTHETIC_AUDIO_ONLY: G3 product safety and G4 pilot cannot unlock on synthetic audio alone."
        )
    if cal.consented_rural_recordings_count < cal.min_required_consented_recordings:
        g4_blockers.append(
            f"INSUFFICIENT_FIELD_AUDIO: {cal.consented_rural_recordings_count}/"
            f"{cal.min_required_consented_recordings} consented rural recordings collected."
        )
    if cal.noisy_stt_wer is None:
        g4_blockers.append(
            "FIELD_WER_UNMEASURED: Real noisy rural STT WER has not been measured yet (must be <= 0.25)."
        )
    elif cal.noisy_stt_wer > cal.max_allowed_noisy_stt_wer:
        g4_blockers.append(
            f"FIELD_WER_EXCEEDS_GATE: noisy_stt_wer={cal.noisy_stt_wer:.4f} > {cal.max_allowed_noisy_stt_wer:.2f}."
        )
    if not cal.readback_comprehension_verified:
        g4_blockers.append(
            "READBACK_UNVERIFIED: Rural Marathi/Hindi readback comprehension has not been field-verified."
        )
    if not gates.g0_reality_check.closed:
        g4_blockers.append(
            "G0_OPEN: G0 reality check (farmer/provider/FPO interviews) is not closed."
        )
    if not gates.g1_supply_contracts.closed:
        g4_blockers.append(
            "G1_OPEN: G1 supply onboarding & partner contracts are not signed/closed."
        )
    if not gates.g2_evidence_pathways.closed:
        g4_blockers.append(
            "G2_OPEN: G2 qualified agronomy/seed/warehouse evidence pathways are not closed."
        )
    if gates.g4_assisted_pilot_blocker_active:
        g4_blockers.append("G4_BLOCKER_FLAG_ACTIVE: Explicit release blocker flag keeps G4 closed.")

    g3_can_pass = (
        not cal.synthetic_audio_only
        and cal.noisy_stt_wer is not None
        and cal.noisy_stt_wer <= cal.max_allowed_noisy_stt_wer
        and cal.readback_comprehension_verified
        and gates.g3_product_safety.closed
    )
    g4_can_unlock = g3_can_pass and len(g4_blockers) == 0

    g5_blockers = list(g4_blockers)
    if gates.g5_cohort_expansion_blocker_active:
        g5_blockers.append("G5_BLOCKER_FLAG_ACTIVE: Explicit release blocker flag keeps G5 closed.")
    g5_can_unlock = g4_can_unlock and not gates.g5_cohort_expansion_blocker_active

    freeze_blockers: list[str] = []
    if manifest is not None and signoff is not None:
        if signoff.utterances_sha256 != manifest.utterances_sha256:
            freeze_blockers.append(
                "SIGNOFF_SHA_MISMATCH: review_signoff.json SHA-256 does not match current utterances.jsonl."
            )
        required_roles = {
            "native_marathi_reviewer",
            "native_hindi_reviewer",
            "qualified_agronomist",
        }
        approved_roles = {
            entry.role
            for entry in signoff.required_signoffs
            if entry.status == "APPROVED" and entry.reviewer_handle and entry.signed_at_utc
        }
        missing_roles = sorted(required_roles - approved_roles)
        if missing_roles:
            freeze_blockers.append(
                f"PENDING_HUMAN_SIGNOFF: Missing verified approvals from {missing_roles}."
            )
    else:
        freeze_blockers.append(
            "MISSING_SIGNOFF_MANIFEST: Corpus manifest or review_signoff.json not provided."
        )

    return GateEvaluationResult(
        g3_can_pass=g3_can_pass,
        g4_can_unlock=g4_can_unlock,
        g5_can_unlock=g5_can_unlock,
        g4_blockers=g4_blockers,
        g5_blockers=g5_blockers,
        baseline_freeze_ready=len(freeze_blockers) == 0,
        baseline_freeze_blockers=freeze_blockers,
    )


def main(argv: list[str] | None = None) -> int:
    repo_root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description="Verify KhetRaah G0-G5 release gate blockers")
    parser.add_argument(
        "--gates-file",
        type=Path,
        default=repo_root / "eval" / "gates" / "release_gates.json",
    )
    parser.add_argument(
        "--corpus-dir",
        type=Path,
        default=repo_root / "eval" / "corpus" / "seed_v1",
    )
    parser.add_argument(
        "--assert-pilot-blocked",
        action="store_true",
        help="Exit non-zero if G3/G4/G5 are prematurely unlocked while on synthetic audio.",
    )
    parser.add_argument(
        "--require-freeze-signoff",
        action="store_true",
        help="Exit non-zero unless native Marathi/Hindi reviewers and agronomist have signed off.",
    )
    args = parser.parse_args(argv)

    gates = ReleaseGatesConfig.model_validate_json(args.gates_file.read_text(encoding="utf-8"))
    manifest = CorpusManifest.model_validate_json(
        (args.corpus_dir / "manifest.json").read_text(encoding="utf-8")
    )
    signoff = ReviewSignoffManifest.model_validate_json(
        (args.corpus_dir / "review_signoff.json").read_text(encoding="utf-8")
    )
    result = evaluate_release_gates(gates, manifest, signoff)
    print(result.model_dump_json(indent=2))

    if args.assert_pilot_blocked and (
        result.g3_can_pass or result.g4_can_unlock or result.g5_can_unlock
    ):
        print(
            "ERROR: G3/G4/G5 must remain blocked while on synthetic audio and open G0/G1 gates!",
            file=sys.stderr,
        )
        return 1

    if args.require_freeze_signoff and not result.baseline_freeze_ready:
        print(
            "ERROR: Baseline freeze blocked pending required human reviewer sign-offs.",
            file=sys.stderr,
        )
        return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
