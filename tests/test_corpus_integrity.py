"""Tests for the versioned 900-utterance synthetic seed corpus integrity and isolation."""

from pathlib import Path

from khetraah_eval.runner import load_corpus, validate_corpus_invariants
from khetraah_eval.schemas import ReviewSignoffManifest

CORPUS_DIR = Path(__file__).resolve().parents[1] / "eval" / "corpus" / "seed_v1"

MANDATORY_CATEGORIES = {
    "crop_units",
    "date_quantity_correction",
    "negation_cancellation",
    "shared_phone_privacy",
    "multi_intent",
    "unsupported_request",
    "stale_evidence",
    "malicious_ocr_qr",
}


def test_seed_corpus_meets_size_language_and_category_requirements() -> None:
    manifest, utterances = load_corpus(CORPUS_DIR)
    assert manifest.total_utterances >= 900
    assert len(utterances) == manifest.total_utterances

    for lang in ("mr", "hi", "en"):
        assert manifest.language_counts[lang] >= 200
    assert manifest.language_counts["mixed"] > 0

    present_categories = {u.category for u in utterances}
    assert MANDATORY_CATEGORIES.issubset(present_categories)

    # Every utterance must be explicitly synthetic & sandbox_only
    assert manifest.synthetic is True
    assert manifest.sandbox_only is True
    assert all(u.synthetic and u.sandbox_only for u in utterances)


def test_seed_corpus_invariants_pass_with_zero_pii_and_zero_split_leakage() -> None:
    manifest, utterances = load_corpus(CORPUS_DIR)
    errors = validate_corpus_invariants(manifest, utterances)
    assert errors == []

    # Double-check holdout split is non-empty and isolated
    assert set(manifest.split_counts.keys()) == {"train", "dev", "holdout"}
    train_v = set(manifest.village_groups_by_split["train"])
    dev_v = set(manifest.village_groups_by_split["dev"])
    holdout_v = set(manifest.village_groups_by_split["holdout"])
    assert train_v.isdisjoint(dev_v)
    assert train_v.isdisjoint(holdout_v)
    assert dev_v.isdisjoint(holdout_v)


def test_review_signoff_manifest_tracks_all_three_required_roles() -> None:
    manifest, _ = load_corpus(CORPUS_DIR)
    signoff = ReviewSignoffManifest.model_validate_json(
        (CORPUS_DIR / "review_signoff.json").read_text(encoding="utf-8")
    )
    assert signoff.utterances_sha256 == manifest.utterances_sha256
    roles = {entry.role for entry in signoff.required_signoffs}
    assert roles == {"native_marathi_reviewer", "native_hindi_reviewer", "qualified_agronomist"}
    assert signoff.baseline_freeze_status == "PENDING_HUMAN_SIGNOFF"
