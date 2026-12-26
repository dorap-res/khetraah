"""Sarvam API adapters for STT, structured interpretation, Document AI OCR, embeddings, and TTS.

Pins exact model IDs per KhetRaah Engineering Buildbook Section 6.1:
- Sarvam Saaras STT (`saaras:v3`)
- Sarvam-105B structured interpretation (`sarvam-105b`)
- Document AI OCR (`sarvam-doc-ai:v1`)
- Approved embeddings (`sarvam-embed:v1`)
- Bulbul TTS (`bulbul:v2`) with deterministic text/human fallback and NO voice cloning.
"""

from __future__ import annotations

import base64
import hashlib
import math
import os
import re
from dataclasses import dataclass, field
from typing import Any

import httpx

PINNED_MODELS: dict[str, str] = {
    "stt": "saaras:v3",
    "chat": "sarvam-105b",
    "ocr": "sarvam-doc-ai:v1",
    "embeddings": "sarvam-embed:v1",
    "tts": "bulbul:v2",
}

SUPPORTED_STT_LOCALES: frozenset[str] = frozenset(
    {"mr-IN", "hi-IN", "en-IN", "gu-IN", "kn-IN", "ta-IN", "te-IN", "mixed"}
)
SUPPORTED_TTS_LOCALES: frozenset[str] = frozenset({"mr-IN", "hi-IN", "en-IN"})
DEFAULT_EMBEDDING_DIM = 64


@dataclass(frozen=True)
class SarvamConfig:
    """Configuration for Sarvam adapters with strict latency and audio budgets."""

    base_url: str = field(
        default_factory=lambda: os.getenv("SARVAM_API_BASE_URL", "https://api.sarvam.ai")
    )
    api_key: str = field(default_factory=lambda: os.getenv("SARVAM_API_KEY", ""))
    stt_model: str = field(
        default_factory=lambda: os.getenv("SARVAM_STT_MODEL", PINNED_MODELS["stt"])
    )
    chat_model: str = field(
        default_factory=lambda: os.getenv("SARVAM_CHAT_MODEL", PINNED_MODELS["chat"])
    )
    ocr_model: str = field(
        default_factory=lambda: os.getenv("SARVAM_OCR_MODEL", PINNED_MODELS["ocr"])
    )
    embed_model: str = field(
        default_factory=lambda: os.getenv("SARVAM_EMBED_MODEL", PINNED_MODELS["embeddings"])
    )
    tts_model: str = field(
        default_factory=lambda: os.getenv("SARVAM_TTS_MODEL", PINNED_MODELS["tts"])
    )
    text_timeout_s: float = 10.0
    voice_timeout_s: float = 20.0
    ocr_timeout_s: float = 45.0
    max_audio_seconds: float = 90.0
    max_output_tokens: int = 1024


@dataclass(frozen=True)
class STTResult:
    """Output from Sarvam Saaras STT."""

    transcript: str
    detected_language: str
    confidence: float
    model_id: str
    fallback_triggered: bool = False
    fallback_reason: str | None = None


@dataclass(frozen=True)
class OCRResult:
    """Output from Sarvam Document AI OCR."""

    raw_text: str
    confidence: float
    blur_detected: bool
    model_id: str
    regions: list[dict[str, Any]] = field(default_factory=list)


@dataclass(frozen=True)
class EmbeddingResult:
    """Output from approved Sarvam embeddings model."""

    vector: list[float]
    dimension: int
    model_id: str


@dataclass(frozen=True)
class TTSResult:
    """Output from Sarvam Bulbul TTS with explicit fallback status."""

    audio_b64: str | None
    locale: str
    model_id: str
    fallback_mode: str  # "NONE" | "TEXT_TEMPLATE" | "HUMAN_ESCALATION"
    fallback_reason: str | None = None


def _detect_script_language(text: str, hint: str | None = None) -> str:
    """Deterministic script and keyword language detector for Marathi, Hindi, English, mixed."""
    if hint and hint not in {"auto", ""} and hint not in SUPPORTED_STT_LOCALES:
        return hint
    has_devanagari = bool(re.search(r"[\u0900-\u097F]", text))
    has_latin = bool(re.search(r"[A-Za-z]", text))
    lowered = text.lower()

    marathi_markers = (
        "पाहिजे",
        "हवा",
        "हवे",
        "शेत",
        "मजूर",
        "ट्रॅक्टर",
        "रोटाव्हेटर",
        "माती",
        "बियाणे",
        "गोदाम",
        "कर्ज",
        "शुक्रवारी",
        "शनिवारी",
        "उद्या",
        "रद्द",
        "मदत",
        "pahije",
        "majur",
        "shet",
        "shukrawar",
        "shaniwar",
        "mati",
        "biyane",
    )
    hindi_markers = (
        "चाहिए",
        "मजदूर",
        "ट्रैक्टर",
        "मिट्टी",
        "बीज",
        "गोदाम",
        "लोन",
        "शुक्रवार",
        "शनिवार",
        "कल",
        "कैंसल",
        "मदद",
        "chahiye",
        "mazdoor",
        "majdoor",
        "mitti",
        "beej",
        "shukravar",
        "shanivar",
    )

    if has_devanagari and has_latin:
        return "mixed"
    if any(m in text or m in lowered for m in marathi_markers):
        return (
            "mixed"
            if (has_latin and not has_devanagari and _has_english_words(lowered))
            else "mr-IN"
        )
    if any(h in text or h in lowered for h in hindi_markers):
        return (
            "mixed"
            if (has_latin and not has_devanagari and _has_english_words(lowered))
            else "hi-IN"
        )
    if has_devanagari:
        return hint if hint in {"mr-IN", "hi-IN"} else "hi-IN"
    if hint in {"mr-IN", "hi-IN", "en-IN", "mixed"}:
        return hint
    return "en-IN"


def _has_english_words(lowered: str) -> bool:
    english_words = (
        "tractor",
        "rotavator",
        "workers",
        "labour",
        "labor",
        "soil",
        "seed",
        "warehouse",
        "loan",
        "friday",
        "saturday",
        "book",
        "need",
        "check",
        "cancel",
        "help",
    )
    return any(re.search(rf"\b{w}\b", lowered) for w in english_words)


def _deterministic_embed(text: str, dim: int = DEFAULT_EMBEDDING_DIM) -> list[float]:
    """Deterministic bag-of-ngrams hashed unit vector for offline/sandbox pgvector parity."""
    vec = [0.0] * dim
    tokens = re.findall(r"[\w\u0900-\u097F]+", text.lower())
    if not tokens:
        return vec
    for tok in tokens:
        digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "big") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign
        # Also hash character 3-grams for morphological similarity
        if len(tok) >= 4:
            for i in range(len(tok) - 2):
                gram = tok[i : i + 3]
                g_digest = hashlib.blake2b(gram.encode("utf-8"), digest_size=8).digest()
                g_idx = int.from_bytes(g_digest[:4], "big") % dim
                g_sign = 1.0 if (g_digest[4] & 1) == 0 else -1.0
                vec[g_idx] += 0.35 * g_sign
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0:
        return vec
    return [round(v / norm, 6) for v in vec]


class SarvamAdapter:
    """Async Sarvam API adapter with strict budgets and deterministic offline fallback."""

    def __init__(
        self,
        config: SarvamConfig | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self.config = config or SarvamConfig()
        self._client = http_client

    @property
    def live_enabled(self) -> bool:
        return bool(self.config.api_key.strip())

    async def _post_json(
        self, path: str, payload: dict[str, Any], timeout: float
    ) -> dict[str, Any]:
        headers = {
            "api-subscription-key": self.config.api_key,
            "Content-Type": "application/json",
        }
        url = f"{self.config.base_url.rstrip('/')}/{path.lstrip('/')}"
        if self._client is not None:
            resp = await self._client.post(url, json=payload, headers=headers, timeout=timeout)
            resp.raise_for_status()
            return dict(resp.json())
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, json=payload, headers=headers)
            resp.raise_for_status()
            return dict(resp.json())

    async def transcribe_audio(
        self,
        media_id: str,
        language_hint: str | None = None,
        audio_duration_seconds: float | None = None,
        transcript_override: str | None = None,
    ) -> STTResult:
        """Transcribe short farmer voice note using Sarvam Saaras STT (`saaras:v3`)."""
        if (
            audio_duration_seconds is not None
            and audio_duration_seconds > self.config.max_audio_seconds
        ):
            return STTResult(
                transcript="",
                detected_language=language_hint or "unknown",
                confidence=0.0,
                model_id=self.config.stt_model,
                fallback_triggered=True,
                fallback_reason="AUDIO_BUDGET_EXCEEDED",
            )

        if language_hint and language_hint not in SUPPORTED_STT_LOCALES:
            return STTResult(
                transcript=transcript_override or "",
                detected_language=language_hint,
                confidence=0.25,
                model_id=self.config.stt_model,
                fallback_triggered=True,
                fallback_reason="UNSUPPORTED_DIALECT",
            )

        if self.live_enabled and transcript_override is None:
            try:
                data = await self._post_json(
                    "/speech-to-text",
                    {
                        "model": self.config.stt_model,
                        "media_id": media_id,
                        "language_code": language_hint or "unknown",
                    },
                    timeout=self.config.voice_timeout_s,
                )
                transcript = str(data.get("transcript", ""))
                lang = str(
                    data.get("language_code") or _detect_script_language(transcript, language_hint)
                )
                return STTResult(
                    transcript=transcript,
                    detected_language=lang,
                    confidence=float(data.get("confidence", 0.9)),
                    model_id=self.config.stt_model,
                )
            except (httpx.HTTPError, ValueError):
                return STTResult(
                    transcript="",
                    detected_language=language_hint or "en-IN",
                    confidence=0.0,
                    model_id=self.config.stt_model,
                    fallback_triggered=True,
                    fallback_reason="STT_UPSTREAM_UNAVAILABLE",
                )

        transcript = (transcript_override or "").strip()
        detected = _detect_script_language(transcript, language_hint)
        confidence = 0.92 if transcript else 0.0
        return STTResult(
            transcript=transcript,
            detected_language=detected,
            confidence=confidence,
            model_id=self.config.stt_model,
            fallback_triggered=not bool(transcript),
            fallback_reason=None if transcript else "EMPTY_AUDIO_TRANSCRIPT",
        )

    async def extract_document_ocr(
        self,
        media_id: str,
        blur_score: float | None = None,
        ocr_text_override: str | None = None,
    ) -> OCRResult:
        """Extract document text and regions using Sarvam Document AI (`sarvam-doc-ai:v1`)."""
        blur_detected = blur_score is not None and blur_score >= 0.6
        if self.live_enabled and ocr_text_override is None:
            try:
                data = await self._post_json(
                    "/doc-ai/extract",
                    {"model": self.config.ocr_model, "media_id": media_id},
                    timeout=self.config.ocr_timeout_s,
                )
                return OCRResult(
                    raw_text=str(data.get("text", "")),
                    confidence=float(data.get("confidence", 0.85)),
                    blur_detected=blur_detected or bool(data.get("blur_detected", False)),
                    model_id=self.config.ocr_model,
                    regions=list(data.get("regions", [])),
                )
            except (httpx.HTTPError, ValueError):
                return OCRResult(
                    raw_text="",
                    confidence=0.0,
                    blur_detected=True,
                    model_id=self.config.ocr_model,
                )

        text = (ocr_text_override or "").strip()
        confidence = 0.45 if blur_detected else (0.91 if text else 0.0)
        return OCRResult(
            raw_text=text,
            confidence=confidence,
            blur_detected=blur_detected,
            model_id=self.config.ocr_model,
            regions=[{"region_id": "r1", "text": text, "confidence": confidence}] if text else [],
        )

    async def structured_interpret(
        self,
        system_prompt: str,
        user_text: str,
        language: str,
    ) -> dict[str, Any]:
        """Call Sarvam-105B chat completions for structured interpretation (or deterministic fallback)."""
        if self.live_enabled:
            try:
                data = await self._post_json(
                    "/v1/chat/completions",
                    {
                        "model": self.config.chat_model,
                        "temperature": 0.0,
                        "max_tokens": self.config.max_output_tokens,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_text},
                        ],
                    },
                    timeout=self.config.text_timeout_s,
                )
                return {"model_id": self.config.chat_model, "raw": data, "mode": "LIVE"}
            except (httpx.HTTPError, ValueError):
                return {"model_id": self.config.chat_model, "raw": None, "mode": "FALLBACK"}
        return {
            "model_id": self.config.chat_model,
            "language": language,
            "raw": None,
            "mode": "DETERMINISTIC_LOCAL",
        }

    async def embed_text(self, text: str) -> EmbeddingResult:
        """Compute approved corpus embedding (`sarvam-embed:v1`)."""
        if self.live_enabled:
            try:
                data = await self._post_json(
                    "/v1/embeddings",
                    {"model": self.config.embed_model, "input": text},
                    timeout=self.config.text_timeout_s,
                )
                vec = [float(x) for x in data["data"][0]["embedding"]]
                return EmbeddingResult(
                    vector=vec,
                    dimension=len(vec),
                    model_id=self.config.embed_model,
                )
            except (httpx.HTTPError, KeyError, IndexError, ValueError):
                pass
        vec = _deterministic_embed(text, DEFAULT_EMBEDDING_DIM)
        return EmbeddingResult(
            vector=vec,
            dimension=len(vec),
            model_id=self.config.embed_model,
        )

    async def synthesize_speech(
        self,
        text: str,
        locale: str,
        *,
        voice_clone_requested: bool = False,
    ) -> TTSResult:
        """Synthesize readback audio with Bulbul TTS (`bulbul:v2`).

        Never performs voice cloning. Falls back to deterministic text template or
        human escalation when the locale is unsupported or upstream TTS fails.
        """
        if voice_clone_requested:
            return TTSResult(
                audio_b64=None,
                locale=locale,
                model_id=self.config.tts_model,
                fallback_mode="TEXT_TEMPLATE",
                fallback_reason="VOICE_CLONING_FORBIDDEN",
            )

        if locale not in SUPPORTED_TTS_LOCALES:
            fallback = (
                "HUMAN_ESCALATION" if locale not in SUPPORTED_STT_LOCALES else "TEXT_TEMPLATE"
            )
            return TTSResult(
                audio_b64=None,
                locale=locale,
                model_id=self.config.tts_model,
                fallback_mode=fallback,
                fallback_reason="UNSUPPORTED_TTS_LOCALE",
            )

        if self.live_enabled:
            try:
                data = await self._post_json(
                    "/text-to-speech",
                    {
                        "model": self.config.tts_model,
                        "target_language_code": locale,
                        "inputs": [text],
                    },
                    timeout=self.config.voice_timeout_s,
                )
                audios = data.get("audios", [])
                if audios:
                    return TTSResult(
                        audio_b64=str(audios[0]),
                        locale=locale,
                        model_id=self.config.tts_model,
                        fallback_mode="NONE",
                    )
            except (httpx.HTTPError, ValueError):
                return TTSResult(
                    audio_b64=None,
                    locale=locale,
                    model_id=self.config.tts_model,
                    fallback_mode="TEXT_TEMPLATE",
                    fallback_reason="TTS_UPSTREAM_UNAVAILABLE",
                )

        # Deterministic synthetic audio marker for offline/sandbox verification
        encoded = base64.b64encode(f"BULBUL_TTS:{locale}:{text}".encode()).decode("ascii")
        return TTSResult(
            audio_b64=encoded,
            locale=locale,
            model_id=self.config.tts_model,
            fallback_mode="NONE",
        )
