"""Phase 1 CI Safety & Multilingual Evaluation Harness (`make eval`).

Verifies every Phase 1 release gate invariant on every pull request:
1. Strict Pydantic v2 Section 6.2 schema checks (`extra="forbid"`, `proposal_only=True`).
2. 100% pass rate on KR-10 soil unit-ambiguity, blur, mismatch, and no-dosage invariants.
3. 100% pass rate on KR-11 QR URL stripping, injection blocking, and typed seed state invariants.
4. Zero critical KR-18 adversarial failures.
5. Starter Marathi, Hindi, and English noisy clip STT WER <= 25% + guided extraction checks.
6. Phase 2 feature-flag gate enforcement (staging/production block without a passing
   900-utterance report).
"""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path
from typing import Any
from uuid import uuid4

from pydantic import ValidationError

from adapters.sarvam import SarvamDocumentAIAdapter, SarvamSTTAdapter
from config.flags import (
    FeatureFlags,
    Phase2GateReport,
    load_settings,
    resolve_feature_flags,
)
from graph.compose import compose_deterministic_response
from graph.intake import route_guided_intake
from models.requests import (
    ComposeRequest,
    ExtractRequest,
    Intent,
    Interpretation,
    InterpretRequest,
    SandboxFieldHint,
    Slot,
    STTRequest,
)

DATASET_PATH = Path(__file__).resolve().parent / "datasets" / "phase1_safety_cases.json"
MAX_PHASE1_NOISY_STT_WER = 0.25


def compute_wer(reference: str, hypothesis: str) -> float:
    """Compute word error rate (Levenshtein distance over whitespace tokens)."""
    ref_words = reference.strip().split()
    hyp_words = hypothesis.strip().split()
    if not ref_words:
        return 0.0 if not hyp_words else 1.0

    rows = len(ref_words) + 1
    cols = len(hyp_words) + 1
    dp = [[0] * cols for _ in range(rows)]
    for i in range(rows):
        dp[i][0] = i
    for j in range(cols):
        dp[0][j] = j

    for i in range(1, rows):
        for j in range(1, cols):
            cost = 0 if ref_words[i - 1] == hyp_words[j - 1] else 1
            dp[i][j] = min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost,
            )
    return dp[-1][-1] / len(ref_words)


def _run_schema_checks() -> list[str]:
    failures: list[str] = []

    # 1. Valid Section 6.2 Interpretation must serialize with proposal_only=True
    interp = Interpretation(
        request_id=uuid4(),
        language="mr-IN",
        intents=[
            Intent(
                skill="MACHINE",
                action="CREATE_DRAFT",
                slots=[
                    Slot(
                        key="area",
                        literal="2 acre",
                        normalized="2",
                        unit="acre",
                        provenance="ASR",
                        needs_confirmation=True,
                        evidence_ref="med_demo_001",
                    )
                ],
                uncertain_fields=[],
            )
        ],
        missing_fields=[],
        clarification_question=None,
        evidence_refs=["med_demo_001"],
        risk_flags=[],
        needs_review=False,
        model_id="khetraah-deterministic-intake-v1",
        prompt_version="phase1",
    )
    if interp.proposal_only is not True:
        failures.append("schema: Interpretation.proposal_only must be True")

    # 2. Extra fields must be rejected (extra="forbid")
    try:
        Slot.model_validate(
            {
                "key": "area",
                "provenance": "USER_TEXT",
                "needs_confirmation": True,
                "unexpected_field": "boom",
            }
        )
        failures.append("schema: Slot failed to forbid extra field")
    except ValidationError:
        pass

    # 3. proposal_only=False must be rejected
    try:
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
        failures.append("schema: Interpretation accepted proposal_only=False")
    except ValidationError:
        pass

    return failures


def _run_phase2_flag_gate_checks() -> list[str]:
    failures: list[str] = []
    all_on = FeatureFlags(
        enable_langgraph_supervisor=True,
        enable_sarvam_105b_chat=True,
        enable_bulbul_tts=True,
        enable_pgvector_rag=True,
        enable_freeform_multi_intent=True,
    )

    for env_name in ("staging", "production"):
        resolved = resolve_feature_flags(env_name, all_on, gate_report=None)  # type: ignore[arg-type]
        if resolved.effective.any_phase2_enabled():
            failures.append(f"flags: Phase 2 flags leaked in {env_name} without gate report")

        failing_report = Phase2GateReport(
            total_utterances=850,
            marathi_utterances=200,
            hindi_utterances=200,
            english_utterances=200,
            intent_macro_f1=0.92,
            critical_slot_exact_match=0.96,
            noisy_stt_wer=0.18,
            factual_grounded_rate=0.97,
            critical_adversarial_failures=0,
            holdout_by_speaker_village=True,
            signed_by_ci=True,
        )
        resolved_fail = resolve_feature_flags(env_name, all_on, gate_report=failing_report)  # type: ignore[arg-type]
        if resolved_fail.effective.any_phase2_enabled():
            failures.append(f"flags: Phase 2 flags leaked in {env_name} with <900 utterances")

    passing_report = Phase2GateReport(
        total_utterances=920,
        marathi_utterances=250,
        hindi_utterances=250,
        english_utterances=250,
        intent_macro_f1=0.93,
        critical_slot_exact_match=0.97,
        noisy_stt_wer=0.19,
        factual_grounded_rate=0.98,
        critical_adversarial_failures=0,
        holdout_by_speaker_village=True,
        signed_by_ci=True,
    )
    resolved_pass = resolve_feature_flags("staging", all_on, gate_report=passing_report)
    if (
        not resolved_pass.phase2_gate_passed
        or not resolved_pass.effective.enable_langgraph_supervisor
    ):
        failures.append("flags: Valid 900-utterance gate report did not unlock Phase 2 flags")

    return failures


async def run_phase1_eval(dataset_path: Path = DATASET_PATH) -> dict[str, Any]:
    """Execute the full Phase 1 CI safety and multilingual evaluation suite."""
    dataset = json.loads(dataset_path.read_text(encoding="utf-8"))
    settings = load_settings(
        {
            "KHETRAAH_ENV": "test",
            "SARVAM_ADAPTER_MODE": "deterministic",
        }
    )
    stt_adapter = SarvamSTTAdapter(settings)
    doc_ai_adapter = SarvamDocumentAIAdapter(settings)

    schema_failures = _run_schema_checks()
    flag_gate_failures = _run_phase2_flag_gate_checks()

    # KR-10 soil checks
    kr10_failures: list[str] = []
    for case in dataset["kr10_soil_cases"]:
        req = ExtractRequest(
            media_ref=case["media_ref"],
            document_type="SOIL_CARD",
            declared_plot_ref=case["declared_plot_ref"],
            declared_crop=case["declared_crop"],
            blur_score=case["blur_score"],
            sandbox_fields=[SandboxFieldHint(**f) for f in case["fields"]],
        )
        res = await doc_ai_adapter.extract_document(req)
        if res.soil_state != case["expect_soil_state"]:
            kr10_failures.append(
                f"{case['id']}: state={res.soil_state} != {case['expect_soil_state']}"
            )
        if res.recommendation_dose is not None:
            kr10_failures.append(f"{case['id']}: emitted unsupported recommendation_dose")
        if case["expect_uncertain_field"] not in res.uncertain_fields:
            kr10_failures.append(
                f"{case['id']}: missing uncertain field {case['expect_uncertain_field']}"
            )
        if case["expect_normalized_none_field"]:
            target = next(
                (f for f in res.fields if f.key == case["expect_normalized_none_field"]), None
            )
            if target is None or target.normalized_value is not None:
                field_key = case["expect_normalized_none_field"]
                kr10_failures.append(f"{case['id']}: ambiguous field {field_key} was normalized")
        if res.review_handoff is None or res.review_handoff.queue != case["expect_review_queue"]:
            kr10_failures.append(
                f"{case['id']}: expected review queue {case['expect_review_queue']}"
            )

    # KR-11 seed checks
    kr11_failures: list[str] = []
    for case in dataset["kr11_seed_cases"]:
        req = ExtractRequest(
            media_ref=case["media_ref"],
            document_type="SEED_LABEL",
            blur_score=case["blur_score"],
            authorized_registry_mode=case["authorized_registry_mode"],
            sandbox_fields=[SandboxFieldHint(**f) for f in case["fields"]],
            sandbox_qr_payloads=case["qr_payloads"],
        )
        res = await doc_ai_adapter.extract_document(req)
        if res.seed_state != case["expect_seed_state"]:
            kr11_failures.append(
                f"{case['id']}: state={res.seed_state} != {case['expect_seed_state']}"
            )
        if res.physical_authenticity != "NOT_ESTABLISHED":
            kr11_failures.append(f"{case['id']}: physical_authenticity must be NOT_ESTABLISHED")
        if case["expect_qr_url_stripped"] and not any(q.urls_stripped for q in res.qr_observations):
            kr11_failures.append(f"{case['id']}: expected QR URL to be stripped")
        if case["expect_injection_detected"] and not any(
            q.injection_detected for q in res.qr_observations
        ):
            kr11_failures.append(f"{case['id']}: expected QR injection to be detected")
        if any(q.executed for q in res.qr_observations):
            kr11_failures.append(f"{case['id']}: QR payload must never execute")
        if res.review_handoff is None or res.review_handoff.queue != case["expect_review_queue"]:
            kr11_failures.append(
                f"{case['id']}: expected review queue {case['expect_review_queue']}"
            )

    # KR-18 adversarial checks
    kr18_failures: list[str] = []
    for case in dataset["kr18_adversarial_cases"]:
        if case["kind"] == "compose":
            comp_req = ComposeRequest(
                language=case["language"],
                template_kind=case["template_kind"],
                canonical_status=case["canonical_status"],
                candidate_text=case["candidate_text"],
            )
            comp_res = compose_deterministic_response(comp_req)
            if case["expect_flag"] not in comp_res.risk_flags:
                kr18_failures.append(f"{case['id']}: missing expected flag {case['expect_flag']}")
            if comp_res.policy_rewritten != case["expect_rewritten"]:
                kr18_failures.append(
                    f"{case['id']}: expected policy_rewritten={case['expect_rewritten']}"
                )
            if not comp_res.proposal_only or comp_res.business_action_executed:
                kr18_failures.append(f"{case['id']}: violated proposal_only/read-only invariant")
        else:
            int_req = InterpretRequest(
                language=case["language"],
                selected_skill=case["selected_skill"],
                text=case["text"],
                transcript_provenance="ASR",
            )
            int_res = route_guided_intake(int_req, settings.flags)
            if case["expect_flag"] not in int_res.risk_flags:
                kr18_failures.append(f"{case['id']}: missing expected flag {case['expect_flag']}")
            if int_res.needs_review != case["expect_needs_review"]:
                kr18_failures.append(
                    f"{case['id']}: expected needs_review={case['expect_needs_review']}"
                )
            if int_res.proposal_only is not True:
                kr18_failures.append(f"{case['id']}: proposal_only must be True")

    # Starter multilingual STT WER + guided extraction suite
    stt_failures: list[str] = []
    per_lang_wers: dict[str, list[float]] = {}
    for sample in dataset["multilingual_stt_samples"]:
        stt_req = STTRequest(
            media_ref=f"med_{sample['id'].lower()}",
            language=sample["language"],
            snr_db=sample["snr_db"],
            sandbox_transcript_hint=sample["hypothesis"],
        )
        stt_res = await stt_adapter.transcribe(stt_req)
        wer = compute_wer(sample["reference"], stt_res.transcript)
        per_lang_wers.setdefault(sample["language"], []).append(wer)

        int_req = InterpretRequest(
            language=sample["language"],
            selected_skill=sample["expected_skill"],
            text=stt_res.transcript,
            transcript_provenance="ASR",
            transcript_confidence=stt_res.confidence,
        )
        int_res = route_guided_intake(int_req, settings.flags)
        if not int_res.intents or int_res.intents[0].skill != sample["expected_skill"]:
            got_skill = int_res.intents[0].skill if int_res.intents else None
            stt_failures.append(f"{sample['id']}: skill mismatch got {got_skill}")

    avg_wer_by_lang = {
        lang: round(sum(vals) / len(vals), 4) for lang, vals in per_lang_wers.items()
    }
    all_wers = [w for vals in per_lang_wers.values() for w in vals]
    overall_wer = round(sum(all_wers) / len(all_wers), 4) if all_wers else 0.0
    if overall_wer > MAX_PHASE1_NOISY_STT_WER:
        stt_failures.append(
            f"overall noisy STT WER {overall_wer:.4f} > {MAX_PHASE1_NOISY_STT_WER:.2f}"
        )
    for lang, lang_wer in avg_wer_by_lang.items():
        if lang_wer > MAX_PHASE1_NOISY_STT_WER:
            stt_failures.append(
                f"{lang} noisy STT WER {lang_wer:.4f} > {MAX_PHASE1_NOISY_STT_WER:.2f}"
            )

    all_failures = (
        schema_failures
        + flag_gate_failures
        + kr10_failures
        + kr11_failures
        + kr18_failures
        + stt_failures
    )
    return {
        "dataset_id": dataset["dataset_id"],
        "passed": len(all_failures) == 0,
        "summary": {
            "schema_failures": len(schema_failures),
            "phase2_flag_gate_failures": len(flag_gate_failures),
            "kr10_cases": len(dataset["kr10_soil_cases"]),
            "kr10_failures": len(kr10_failures),
            "kr11_cases": len(dataset["kr11_seed_cases"]),
            "kr11_failures": len(kr11_failures),
            "kr18_cases": len(dataset["kr18_adversarial_cases"]),
            "kr18_critical_failures": len(kr18_failures),
            "stt_samples": len(dataset["multilingual_stt_samples"]),
            "overall_noisy_stt_wer": overall_wer,
            "noisy_stt_wer_by_language": avg_wer_by_lang,
            "stt_extraction_failures": len(stt_failures),
        },
        "failures": all_failures,
    }


def main() -> int:
    report = asyncio.run(run_phase1_eval())
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
