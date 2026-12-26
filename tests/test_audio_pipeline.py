"""Tests for synthetic noisy audio clips and Sarvam STT/TTS pipeline harness."""

import hashlib
import wave
from pathlib import Path

from khetraah_eval.audio import (
    SARVAM_STT_MODEL_ID,
    SARVAM_TTS_MODEL_ID,
    AudioManifest,
    MockSarvamPipeline,
)
from khetraah_eval.metrics import compute_wer

AUDIO_DIR = Path(__file__).resolve().parents[1] / "eval" / "audio"


def test_audio_manifest_and_wav_clips_are_valid_and_synthetic_labeled() -> None:
    manifest = AudioManifest.model_validate_json(
        (AUDIO_DIR / "manifest.json").read_text(encoding="utf-8")
    )
    assert manifest.synthetic_audio_only is True
    assert manifest.sandbox_only is True
    assert manifest.stt_model_id == SARVAM_STT_MODEL_ID
    assert manifest.tts_model_id == SARVAM_TTS_MODEL_ID
    assert len(manifest.clips) == 12

    profiles_seen = set()
    langs_seen = set()
    pipeline = MockSarvamPipeline()

    for clip in manifest.clips:
        wav_path = AUDIO_DIR / clip.relative_path
        assert wav_path.exists()
        assert hashlib.sha256(wav_path.read_bytes()).hexdigest() == clip.sha256

        with wave.open(str(wav_path), "rb") as wf:
            assert wf.getnchannels() == 1
            assert wf.getsampwidth() == 2
            assert wf.getframerate() == 8000
            assert wf.getnframes() == 8000

        res = pipeline.evaluate_clip(clip, wav_path)
        assert res.synthetic_audio_only is True
        assert res.field_calibrated is False
        assert res.tts_fallback_mode == "AUDIO"
        assert 0.0 <= res.wer <= 1.0

        profiles_seen.add(clip.noise_profile)
        langs_seen.add(clip.language)

    assert profiles_seen == {"tractor_engine", "wind_open_field", "mandi_crowd", "pump_motor"}
    assert langs_seen == {"mr", "hi", "en", "mixed"}


def test_tts_unsupported_locale_falls_back_to_text_or_human() -> None:
    pipeline = MockSarvamPipeline()
    assert pipeline.resolve_tts_mode("mr-IN") == "AUDIO"
    assert pipeline.resolve_tts_mode("te-IN-rural-unverified") == "TEXT_OR_HUMAN_FALLBACK"


def test_wer_calculation() -> None:
    assert compute_wer("two acre tractor friday", "two acre tractor friday") == 0.0
    assert compute_wer("two acre tractor friday", "two acre rotavator friday") == 0.25
    assert compute_wer("one two", "") == 1.0
