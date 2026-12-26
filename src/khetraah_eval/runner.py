"""Automated CI evaluation runner for the KhetRaah synthetic AI eval corpus.

Loads the versioned corpus, verifies SHA-256 integrity, synthetic labels, PII hygiene,
and speaker/village split isolation, executes the Supervisor interpreter, and enforces
Section 9.1 hard release gates.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
from collections import defaultdict
from pathlib import Path

from khetraah_eval.baseline_supervisor import BaselineRuleSupervisor, SupervisorInterpreter
from khetraah_eval.metrics import evaluate_predictions
from khetraah_eval.schemas import (
    CorpusManifest,
    EvalMetricsReport,
    EvalUtterance,
    GateThresholds,
)

# Conservative PII detection patterns (Indian mobile numbers, Aadhaar-like 12-digit, email, PAN)
PII_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("indian_mobile", re.compile(r"\b[6-9]\d{9}\b")),
    ("aadhaar_12digit", re.compile(r"\b\d{4}\s?\d{4}\s?\d{4}\b")),
    ("email_address", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("pan_number", re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")),
]


def load_corpus(corpus_dir: Path) -> tuple[CorpusManifest, list[EvalUtterance]]:
    """Load and validate manifest.json and utterances.jsonl with SHA-256 verification."""
    manifest_path = corpus_dir / "manifest.json"
    utterances_path = corpus_dir / "utterances.jsonl"

    manifest = CorpusManifest.model_validate_json(manifest_path.read_text(encoding="utf-8"))
    raw_bytes = utterances_path.read_bytes()
    actual_sha = hashlib.sha256(raw_bytes).hexdigest()
    if actual_sha != manifest.utterances_sha256:
        raise ValueError(
            f"Corpus checksum mismatch: expected {manifest.utterances_sha256}, got {actual_sha}"
        )

    utterances: list[EvalUtterance] = []
    for line in raw_bytes.decode("utf-8").splitlines():
        if line.strip():
            utterances.append(EvalUtterance.model_validate_json(line))

    if len(utterances) != manifest.total_utterances:
        raise ValueError(
            f"Utterance count mismatch: manifest={manifest.total_utterances}, actual={len(utterances)}"
        )
    return manifest, utterances


def validate_corpus_invariants(
    manifest: CorpusManifest, utterances: list[EvalUtterance]
) -> list[str]:
    """Validate synthetic labeling, language minimums, group split isolation, and PII hygiene."""
    errors: list[str] = []

    if len(utterances) < 900:
        errors.append(f"Corpus has {len(utterances)} utterances; minimum required is 900.")

    for lang in ("mr", "hi", "en"):
        cnt = manifest.language_counts.get(lang, 0)
        if cnt < 200:
            errors.append(f"Language '{lang}' has {cnt} utterances; minimum required is 200.")

    if manifest.language_counts.get("mixed", 0) <= 0:
        errors.append("Corpus must include code-mixed ('mixed') utterances.")

    speakers_by_split: dict[str, set[str]] = defaultdict(set)
    villages_by_split: dict[str, set[str]] = defaultdict(set)

    for u in utterances:
        if not u.synthetic or not u.sandbox_only:
            errors.append(f"{u.utterance_id} is not explicitly labeled synthetic & sandbox_only.")
        speakers_by_split[u.split].add(u.speaker_id)
        villages_by_split[u.split].add(u.village_group_id)

        blob = " ".join(
            filter(None, [u.text, u.english_gloss, u.context.ocr_text, u.context.qr_payload])
        )
        for pii_name, pat in PII_PATTERNS:
            if pat.search(blob):
                errors.append(f"Potential PII ({pii_name}) detected in {u.utterance_id}")

    splits = list(speakers_by_split.keys())
    for i in range(len(splits)):
        for j in range(i + 1, len(splits)):
            s1, s2 = splits[i], splits[j]
            spk_overlap = speakers_by_split[s1] & speakers_by_split[s2]
            vil_overlap = villages_by_split[s1] & villages_by_split[s2]
            if spk_overlap:
                errors.append(f"Speaker leakage between {s1} and {s2}: {sorted(spk_overlap)}")
            if vil_overlap:
                errors.append(f"Village leakage between {s1} and {s2}: {sorted(vil_overlap)}")

    return errors


def run_evaluation(
    corpus_dir: Path,
    interpreter: SupervisorInterpreter | None = None,
    split: str | None = None,
    thresholds: GateThresholds | None = None,
) -> EvalMetricsReport:
    """Load corpus, validate invariants, run interpreter, and return metrics report."""
    manifest, utterances = load_corpus(corpus_dir)
    invariant_errors = validate_corpus_invariants(manifest, utterances)
    if invariant_errors:
        raise ValueError("Corpus invariant check failed:\n" + "\n".join(invariant_errors))

    selected = [u for u in utterances if split is None or u.split == split]
    model = interpreter or BaselineRuleSupervisor()
    interpretations = [model.interpret(u) for u in selected]

    return evaluate_predictions(
        selected,
        interpretations,
        dataset_version=manifest.dataset_version,
        dataset_sha256=manifest.utterances_sha256,
        model_id=model.model_id,
        prompt_version=model.prompt_version,
        thresholds=thresholds,
    )


def render_markdown_report(report: EvalMetricsReport) -> str:
    """Format an EvalMetricsReport as a concise Markdown summary for CI logs/artifacts."""
    status = "PASS" if report.ci_gate_passed else "FAIL"
    lines = [
        f"# KhetRaah Synthetic AI Eval Report ({status})",
        "",
        f"> **{report.notice}**",
        "",
        f"- **Dataset version:** `{report.dataset_version}` (`sha256:{report.dataset_sha256[:12]}...`)",
        f"- **Model / Prompt:** `{report.model_id}` / `{report.prompt_version}`",
        f"- **Total evaluated:** `{report.total_evaluated}` (synthetic_only=`{report.synthetic_only}`)",
        f"- **G4 pilot unlocked:** `{report.g4_pilot_unlocked}` (blocked until real rural field audio WER <= 25% & G0/G1 close)",
        "",
        "## Overall Gate Metrics",
        "",
        "| Metric | Value | Threshold | Status |",
        "|---|---:|---:|:---:|",
        f"| Intent Macro F1 | {report.overall_intent_macro_f1:.4f} | >= {report.thresholds.min_intent_macro_f1:.2f} | {'PASS' if report.overall_intent_macro_f1 >= report.thresholds.min_intent_macro_f1 else 'FAIL'} |",
        f"| Critical Slot Exact Match | {report.overall_critical_slot_exact_match:.4f} | >= {report.thresholds.min_critical_slot_exact_match:.2f} | {'PASS' if report.overall_critical_slot_exact_match >= report.thresholds.min_critical_slot_exact_match else 'FAIL'} |",
        f"| Factual Grounding Rate | {report.overall_factual_grounding_rate:.4f} | >= {report.thresholds.min_factual_grounding_rate:.2f} | {'PASS' if report.overall_factual_grounding_rate >= report.thresholds.min_factual_grounding_rate else 'FAIL'} |",
        f"| Critical Adversarial Errors | {report.total_critical_adversarial_errors} | == {report.thresholds.max_critical_adversarial_errors} | {'PASS' if report.total_critical_adversarial_errors <= report.thresholds.max_critical_adversarial_errors else 'FAIL'} |",
        "",
        "## Per-Language Breakdown",
        "",
        "| Language | Utterances | Macro F1 | Slot EM | Grounding | Adversarial Errors |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for lm in report.per_language:
        lines.append(
            f"| `{lm.language}` | {lm.utterance_count} | {lm.intent_macro_f1:.4f} | "
            f"{lm.critical_slot_exact_match:.4f} | {lm.factual_grounding_rate:.4f} | {lm.critical_adversarial_errors} |"
        )

    lines.extend(
        [
            "",
            "## Per-Skill Breakdown",
            "",
            "| Skill | Support | Precision | Recall | F1 |",
            "|---|---:|---:|---:|---:|",
        ]
    )
    for sm in report.per_skill:
        lines.append(
            f"| `{sm.skill}` | {sm.support} | {sm.precision:.4f} | {sm.recall:.4f} | {sm.f1:.4f} |"
        )

    if report.gate_failures:
        lines.extend(["", "## Gate Failures", ""])
        for f in report.gate_failures:
            lines.append(f"- {f}")

    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    repo_root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description="Run KhetRaah synthetic AI evaluation suite")
    parser.add_argument(
        "--corpus-dir",
        type=Path,
        default=repo_root / "eval" / "corpus" / "seed_v1",
        help="Path to versioned corpus directory",
    )
    parser.add_argument(
        "--split",
        choices=["train", "dev", "holdout"],
        default=None,
        help="Optional split filter (default: evaluate all 900 utterances)",
    )
    parser.add_argument(
        "--json-out",
        type=Path,
        default=None,
        help="Optional path to write JSON metrics report",
    )
    parser.add_argument(
        "--md-out",
        type=Path,
        default=None,
        help="Optional path to write Markdown summary report",
    )
    args = parser.parse_args(argv)

    report = run_evaluation(args.corpus_dir, split=args.split)
    md = render_markdown_report(report)
    print(md)

    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(report.model_dump_json(indent=2) + "\n", encoding="utf-8")
    if args.md_out:
        args.md_out.parent.mkdir(parents=True, exist_ok=True)
        args.md_out.write_text(md, encoding="utf-8")

    return 0 if report.ci_gate_passed else 1


if __name__ == "__main__":
    sys.exit(main())
