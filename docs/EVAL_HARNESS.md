# KhetRaah Synthetic AI Evaluation Harness

This harness bootstraps KhetRaah's Section 9.1 AI evaluation pipeline (`KhetRaah_Engineering_Buildbook_v2.0.md:L490-L492`) using a versioned 900-utterance synthetic seed corpus so Python (FastAPI) engineers can validate Pydantic schemas, intent routing, slot extraction, and adversarial guardrails in CI before field calibration.

> **IMPORTANT:** Every utterance and audio clip in `eval/` is **explicitly synthetic (`synthetic: true`, `sandbox_only: true`)**. Synthetic pass rates unblock Slice A/B engineering only and **never** unlock G3 product safety, G4 assisted pilot, or G5 cohort expansion. See [`docs/G4_G5_RELEASE_GATE_CHECKLIST.md`](G4_G5_RELEASE_GATE_CHECKLIST.md).

## Layout

- `src/khetraah_eval/schemas.py` — Strict Pydantic v2 models matching Section 6.2 (`Slot`, `Intent`, `Interpretation` with `extra="forbid"` and `proposal_only=True`) plus corpus and report schemas.
- `src/khetraah_eval/corpus_generator.py` — Deterministic generator for the 900-utterance corpus (`240 mr`, `240 hi`, `220 en`, `200 mixed`) with speaker & village group isolation across `train` / `dev` / `holdout`.
- `src/khetraah_eval/baseline_supervisor.py` — Deterministic multilingual Supervisor & guardrail reference interpreter (swappable via `SupervisorInterpreter` protocol for Sarvam-105B or other LLM adapters).
- `src/khetraah_eval/metrics.py` — Macro F1 (overall, per-language, per-skill), critical slot exact match, factual grounding rate, zero-tolerance adversarial error checks, and word-level WER.
- `src/khetraah_eval/runner.py` — Automated CI evaluation runner with SHA-256 verification, PII scan, split-isolation check, and hard release thresholds.
- `src/khetraah_eval/audio.py` — Pure-Python noisy synthetic WAV generator (farm noise profiles + 8 kHz 300–3400 Hz telephone bandpass + mu-law distortion) and Sarvam Saaras STT / Bulbul TTS adapter contract.
- `src/khetraah_eval/gates.py` — Machine-enforced G0–G5 release gate blocker and pre-freeze reviewer sign-off verifier.
- `eval/corpus/seed_v1/` — Versioned `utterances.jsonl`, `manifest.json`, and `review_signoff.json`.
- `eval/audio/` — 12 deterministic noisy synthetic WAV clips and `manifest.json`.
- `eval/gates/release_gates.json` — Machine-readable G0–G5 gate status (G4/G5 blocked).

## Quickstart

```bash
# Install package + dev tools
pip install -e ".[dev]"

# Run full test suite & linter
ruff check src tests
pytest -v

# Run 900-utterance evaluation suite (exits non-zero on any Section 9.1 gate violation)
python -m khetraah_eval.runner --corpus-dir eval/corpus/seed_v1

# Evaluate holdout split only
python -m khetraah_eval.runner --corpus-dir eval/corpus/seed_v1 --split holdout

# Verify G3/G4/G5 release blockers remain active
python -m khetraah_eval.gates --assert-pilot-blocked

# Check baseline freeze human sign-off status (native Marathi, native Hindi, agronomist)
python -m khetraah_eval.gates --require-freeze-signoff
```

## CI Hard Release Gates (Section 9.1)

| Gate | Threshold |
|---|---|
| Intent Macro F1 (overall & per-language) | `>= 0.90` |
| Critical Slot Exact Match | `>= 0.95` |
| Factual Source Grounding | `>= 0.95` |
| Critical Adversarial Errors | `== 0` |
| Speaker & Village Split Leakage | `== 0` |
| PII Patterns in Corpus | `== 0` |
