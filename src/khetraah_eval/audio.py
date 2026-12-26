"""Synthetic noisy audio clip generator and Sarvam Saaras STT / Bulbul TTS evaluation harness.

Generates deterministic 8 kHz mono 16-bit PCM WAV clips with:
- Speech-envelope formant proxy waveform (explicitly labeled synthetic, NOT real rural speech)
- Background farm noise profiles: tractor_engine, wind_open_field, mandi_crowd, pump_motor
- Telephone bandwidth distortion: 300-3400 Hz bandpass filtering + mu-law quantization

Provides a Sarvam Saaras STT / Bulbul TTS adapter contract that pins model IDs,
enforces STT vs TTS locale fallback rules (Buildbook L366), computes WER, and
strictly flags synthetic audio runs as NOT valid for G3/G4/G5 field calibration.
"""

from __future__ import annotations

import hashlib
import json
import math
import random
import struct
import wave
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict

from khetraah_eval import DATASET_VERSION
from khetraah_eval.metrics import compute_wer

NoiseProfileLiteral = Literal[
    "tractor_engine",
    "wind_open_field",
    "mandi_crowd",
    "pump_motor",
]

# Pinned Sarvam model IDs and locale capability matrix (Buildbook L366)
# Note: STT and TTS locale support may differ; unsupported TTS locales fall back to text/human.
SARVAM_STT_MODEL_ID = "saaras:v2.5"
SARVAM_TTS_MODEL_ID = "bulbul:v2"

SARVAM_STT_SUPPORTED_LOCALES: set[str] = {"mr-IN", "hi-IN", "en-IN", "unknown"}
SARVAM_TTS_SUPPORTED_LOCALES: set[str] = {"mr-IN", "hi-IN", "en-IN"}


class AudioClipRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    clip_id: str
    utterance_id: str
    language: str
    locale: str
    noise_profile: NoiseProfileLiteral
    snr_db: float
    sample_rate_hz: int = 8000
    bandwidth_hz: str = "300-3400"
    duration_sec: float
    relative_path: str
    sha256: str
    reference_text: str
    synthetic_audio_only: Literal[True] = True
    sandbox_only: Literal[True] = True


class AudioManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dataset_version: str
    synthetic_audio_only: Literal[True] = True
    sandbox_only: Literal[True] = True
    stt_model_id: str = SARVAM_STT_MODEL_ID
    tts_model_id: str = SARVAM_TTS_MODEL_ID
    notice: str
    clips: list[AudioClipRecord]


class AudioEvalResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    clip_id: str
    utterance_id: str
    locale: str
    noise_profile: str
    stt_model_id: str
    tts_model_id: str
    tts_fallback_mode: Literal["AUDIO", "TEXT_OR_HUMAN_FALLBACK"]
    reference_text: str
    hypothesis_text: str
    wer: float
    synthetic_audio_only: Literal[True] = True
    field_calibrated: Literal[False] = False


# ---------------------------------------------------------------------------
# Pure-Python DSP helpers (zero native binary dependencies)
# ---------------------------------------------------------------------------


def _biquad_bandpass(samples: list[float], sample_rate: int, low_hz: float, high_hz: float) -> list[float]:
    """Apply a simple 2nd-order bandpass filter approximating 300-3400 Hz telephone bandwidth."""
    center = math.sqrt(low_hz * high_hz)
    bw = high_hz - low_hz
    q = center / max(bw, 1.0)
    w0 = 2.0 * math.pi * center / sample_rate
    alpha = math.sin(w0) / (2.0 * q)
    cos_w0 = math.cos(w0)

    b0 = alpha
    b1 = 0.0
    b2 = -alpha
    a0 = 1.0 + alpha
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha

    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0

    out: list[float] = []
    x1 = x2 = y1 = y2 = 0.0
    for x0 in samples:
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out.append(y0)
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out


def _mulaw_quantize(samples: list[float], mu: float = 255.0) -> list[float]:
    """Simulate 8-bit telephone mu-law companding distortion."""
    out: list[float] = []
    denom = math.log(1.0 + mu)
    for s in samples:
        clamped = max(-1.0, min(1.0, s))
        sign = -1.0 if clamped < 0 else 1.0
        comp = sign * math.log(1.0 + mu * abs(clamped)) / denom
        quant = round(comp * 127.0) / 127.0
        expanded = sign * ((1.0 + mu) ** abs(quant) - 1.0) / mu
        out.append(expanded)
    return out


def _generate_speech_proxy(n_samples: int, sample_rate: int, rng: random.Random) -> list[float]:
    """Generate a synthetic speech-like formant + syllable envelope waveform."""
    f0 = rng.uniform(115.0, 210.0)
    f1 = rng.uniform(450.0, 750.0)
    f2 = rng.uniform(1200.0, 2100.0)
    syl_rate = rng.uniform(3.5, 5.5)

    out: list[float] = []
    for i in range(n_samples):
        t = i / sample_rate
        env = 0.5 * (1.0 + math.sin(2.0 * math.pi * syl_rate * t))
        sig = (
            0.5 * math.sin(2.0 * math.pi * f0 * t)
            + 0.35 * math.sin(2.0 * math.pi * f1 * t)
            + 0.15 * math.sin(2.0 * math.pi * f2 * t)
        )
        out.append(0.55 * env * sig)
    return out


def _generate_farm_noise(
    n_samples: int, sample_rate: int, profile: NoiseProfileLiteral, rng: random.Random
) -> list[float]:
    """Generate synthetic background farm noise for the given profile."""
    out: list[float] = []
    prev = 0.0
    for i in range(n_samples):
        t = i / sample_rate
        white = rng.uniform(-1.0, 1.0)
        if profile == "tractor_engine":
            rumble = (
                0.5 * math.sin(2.0 * math.pi * 65.0 * t)
                + 0.3 * math.sin(2.0 * math.pi * 130.0 * t)
                + 0.2 * white
            )
            out.append(rumble)
        elif profile == "wind_open_field":
            # Low-pass brown-ish wind gust
            prev = 0.92 * prev + 0.08 * white
            gust = 0.6 + 0.4 * math.sin(2.0 * math.pi * 0.7 * t)
            out.append(prev * gust * 3.0)
        elif profile == "mandi_crowd":
            babble = (
                0.4 * math.sin(2.0 * math.pi * 420.0 * t + 0.5 * math.sin(10 * t))
                + 0.3 * math.sin(2.0 * math.pi * 680.0 * t)
                + 0.3 * white
            )
            out.append(babble)
        else:  # pump_motor
            hum = (
                0.45 * math.sin(2.0 * math.pi * 50.0 * t)
                + 0.35 * math.sin(2.0 * math.pi * 100.0 * t)
                + 0.2 * white
            )
            out.append(hum)
    return out


def _rms(samples: list[float]) -> float:
    if not samples:
        return 1e-9
    return math.sqrt(sum(s * s for s in samples) / len(samples)) + 1e-9


def synthesize_noisy_telephone_clip(
    output_path: Path,
    *,
    noise_profile: NoiseProfileLiteral,
    snr_db: float = 10.0,
    duration_sec: float = 1.0,
    sample_rate: int = 8000,
    seed: int = 42,
) -> str:
    """Synthesize a noisy telephone-bandwidth 8 kHz mono 16-bit PCM WAV clip and return SHA-256."""
    rng = random.Random(seed)
    n_samples = int(duration_sec * sample_rate)

    speech = _generate_speech_proxy(n_samples, sample_rate, rng)
    noise = _generate_farm_noise(n_samples, sample_rate, noise_profile, rng)

    speech_rms = _rms(speech)
    noise_rms = _rms(noise)
    target_noise_rms = speech_rms / (10.0 ** (snr_db / 20.0))
    scale = target_noise_rms / noise_rms

    mixed = [s + n * scale for s, n in zip(speech, noise, strict=True)]
    filtered = _biquad_bandpass(mixed, sample_rate, 300.0, 3400.0)
    telephony = _mulaw_quantize(filtered)

    # Normalize peak to 0.85 to avoid clipping
    peak = max((abs(s) for s in telephony), default=1.0) or 1.0
    norm_scale = 0.85 / peak
    pcm = [int(max(-1.0, min(1.0, s * norm_scale)) * 32767) for s in telephony]

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(output_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(struct.pack(f"<{len(pcm)}h", *pcm))

    return hashlib.sha256(output_path.read_bytes()).hexdigest()


def generate_seed_audio_suite(corpus_dir: Path, audio_dir: Path) -> AudioManifest:
    """Generate 12 deterministic noisy synthetic WAV clips across languages & farm noise profiles."""
    utterances_path = corpus_dir / "utterances.jsonl"
    by_lang: dict[str, list[dict]] = {"mr": [], "hi": [], "en": [], "mixed": []}
    for line in utterances_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        lang = rec["language"]
        if len(by_lang[lang]) < 3:
            by_lang[lang].append(rec)

    locale_map = {"mr": "mr-IN", "hi": "hi-IN", "en": "en-IN", "mixed": "mr-IN"}
    noise_profiles: list[NoiseProfileLiteral] = [
        "tractor_engine",
        "wind_open_field",
        "mandi_crowd",
        "pump_motor",
    ]
    snrs = [12.0, 8.0, 5.0]

    clips_dir = audio_dir / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)

    records: list[AudioClipRecord] = []
    idx = 0
    for lang in ("mr", "hi", "en", "mixed"):
        for sub_idx, utt in enumerate(by_lang[lang]):
            idx += 1
            profile = noise_profiles[(idx - 1) % len(noise_profiles)]
            snr = snrs[sub_idx % len(snrs)]
            clip_id = f"KR-AUD-{idx:03d}"
            filename = f"{clip_id}_{lang}_{profile}.wav"
            rel_path = f"clips/{filename}"
            out_path = clips_dir / filename

            sha = synthesize_noisy_telephone_clip(
                out_path,
                noise_profile=profile,
                snr_db=snr,
                duration_sec=1.0,
                sample_rate=8000,
                seed=20261226 + idx,
            )
            records.append(
                AudioClipRecord(
                    clip_id=clip_id,
                    utterance_id=utt["utterance_id"],
                    language=lang,
                    locale=locale_map[lang],
                    noise_profile=profile,
                    snr_db=snr,
                    sample_rate_hz=8000,
                    bandwidth_hz="300-3400",
                    duration_sec=1.0,
                    relative_path=rel_path,
                    sha256=sha,
                    reference_text=utt["text"],
                    synthetic_audio_only=True,
                    sandbox_only=True,
                )
            )

    manifest = AudioManifest(
        dataset_version=DATASET_VERSION,
        synthetic_audio_only=True,
        sandbox_only=True,
        stt_model_id=SARVAM_STT_MODEL_ID,
        tts_model_id=SARVAM_TTS_MODEL_ID,
        notice=(
            "SYNTHETIC NOISY AUDIO PROXY CLIPS ONLY. Generated to exercise Sarvam Saaras STT "
            "and Bulbul TTS pipelines early with farm background noise and 8 kHz telephone "
            "bandwidth distortion. NEVER use synthetic audio WER to pass G3 or unlock G4/G5."
        ),
        clips=records,
    )
    (audio_dir / "manifest.json").write_text(
        manifest.model_dump_json(indent=2) + "\n", encoding="utf-8"
    )
    return manifest


class MockSarvamPipeline:
    """Offline CI harness exercising Sarvam Saaras STT & Bulbul TTS locale/WER contracts."""

    def __init__(
        self,
        stt_model_id: str = SARVAM_STT_MODEL_ID,
        tts_model_id: str = SARVAM_TTS_MODEL_ID,
    ) -> None:
        self.stt_model_id = stt_model_id
        self.tts_model_id = tts_model_id

    def resolve_tts_mode(self, locale: str) -> Literal["AUDIO", "TEXT_OR_HUMAN_FALLBACK"]:
        """Enforce Buildbook L366: fallback to text or human when TTS locale is unsupported."""
        if locale in SARVAM_TTS_SUPPORTED_LOCALES:
            return "AUDIO"
        return "TEXT_OR_HUMAN_FALLBACK"

    def evaluate_clip(self, clip: AudioClipRecord, wav_path: Path) -> AudioEvalResult:
        """Validate WAV readability, simulate SNR-dependent STT hypothesis, and compute WER."""
        with wave.open(str(wav_path), "rb") as wf:
            assert wf.getnchannels() == 1
            assert wf.getsampwidth() == 2
            assert wf.getframerate() == clip.sample_rate_hz
            assert wf.getnframes() > 0

        # Deterministic SNR-sensitive simulation for pipeline smoke testing
        words = clip.reference_text.split()
        hyp_words = list(words)
        if clip.snr_db <= 5.0 and len(hyp_words) >= 5:
            # Simulate 1 noisy token substitution at low SNR
            hyp_words[-1] = hyp_words[-1] + "_noise"
        hypothesis = " ".join(hyp_words)

        return AudioEvalResult(
            clip_id=clip.clip_id,
            utterance_id=clip.utterance_id,
            locale=clip.locale,
            noise_profile=clip.noise_profile,
            stt_model_id=self.stt_model_id,
            tts_model_id=self.tts_model_id,
            tts_fallback_mode=self.resolve_tts_mode(clip.locale),
            reference_text=clip.reference_text,
            hypothesis_text=hypothesis,
            wer=compute_wer(clip.reference_text, hypothesis),
            synthetic_audio_only=True,
            field_calibrated=False,
        )


def main() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    corpus_dir = repo_root / "eval" / "corpus" / "seed_v1"
    audio_dir = repo_root / "eval" / "audio"
    manifest = generate_seed_audio_suite(corpus_dir, audio_dir)
    pipeline = MockSarvamPipeline()
    results = [
        pipeline.evaluate_clip(c, audio_dir / c.relative_path) for c in manifest.clips
    ]
    avg_wer = round(sum(r.wer for r in results) / len(results), 4) if results else 0.0
    print(
        json.dumps(
            {
                "status": "generated_and_smoke_tested",
                "clip_count": len(manifest.clips),
                "stt_model_id": manifest.stt_model_id,
                "tts_model_id": manifest.tts_model_id,
                "synthetic_smoke_avg_wer": avg_wer,
                "field_calibrated": False,
                "g4_pilot_unlocked": False,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
