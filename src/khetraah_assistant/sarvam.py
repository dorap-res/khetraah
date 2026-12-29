"""Server-only Sarvam REST adapter. Never include upstream bodies in errors."""

import base64
import logging
import os
from typing import Any, NoReturn

import httpx
from fastapi import HTTPException

from .prompts import system_message

logger = logging.getLogger(__name__)

SPEAKERS = {
    "en-IN": "simran_en_narration",
    "mr-IN": "neha_mr_narration",
    "hi-IN": "simran_hi_narration",
}


def configured() -> bool:
    return bool(os.getenv("SARVAM_API_KEY", "").strip())


# Upstream credentials are the server's, not the farmer's. Never map a provider
# 401/403 to a session expiry or a consent withdrawal in the PWA.
_UPSTREAM_ERRORS = {
    400: (502, "request_rejected"),
    401: (503, "authentication_failed"),
    402: (503, "billing_required"),
    403: (503, "access_denied"),
    404: (502, "endpoint_or_model_not_found"),
    422: (502, "request_rejected"),
    429: (429, "rate_limited"),
}


def _fail(path: str, status: int, reason: str, upstream: int | None = None) -> NoReturn:
    # Only fixed reason codes, internal paths and HTTP statuses. Provider exceptions,
    # headers and response bodies can contain private prompts or credentials.
    logger.warning("Sarvam path=%s upstream=%s reason=%s", path, upstream, reason)
    raise HTTPException(
        status, detail=f"sarvam_{reason}", headers={"Cache-Control": "no-store"}
    ) from None


async def post(path: str, **kwargs: Any) -> dict:
    key = os.getenv("SARVAM_API_KEY", "").strip()
    if not key:
        _fail(path, 503, "not_configured")
    if not key.isascii() or not key.isprintable() or " " in key:
        _fail(path, 503, "invalid_key_format")
    try:
        async with httpx.AsyncClient(base_url="https://api.sarvam.ai", timeout=22) as client:
            response = await client.post(path, headers={"api-subscription-key": key}, **kwargs)
    except httpx.TimeoutException:
        _fail(path, 504, "timeout")
    except httpx.RequestError as exc:
        _fail(
            path,
            503,
            "connection_failed" if isinstance(exc, httpx.ConnectError) else "transport_error",
        )
    if not response.is_success:
        code = response.status_code
        status, reason = _UPSTREAM_ERRORS.get(
            code, (503, "unavailable") if code >= 500 else (502, "unexpected_status")
        )
        _fail(path, status, reason, code)
    try:
        body = response.json()
    except ValueError:
        _fail(path, 502, "invalid_json", response.status_code)
    if not isinstance(body, dict):
        _fail(path, 502, "invalid_response", response.status_code)
    return body


def text(value: Any, path: str) -> str:
    if not isinstance(value, str) or not value.strip():
        _fail(path, 502, "empty_response")
    return value.strip()


async def chat(locale: str, messages: list[dict[str, str]], photos: list[str] | None = None) -> str:
    instruction = system_message(locale, bool(photos))
    model = os.getenv("SARVAM_CHAT_MODEL", "").strip() or "sarvam-105b-conversations"
    path = "/v2/chat/completions"
    turns: list[dict[str, Any]] = list(messages)
    if photos:
        model = os.getenv("SARVAM_VISION_MODEL", "").strip() or "gemma4"
        parts: list[dict[str, Any]] = [{"type": "text", "text": messages[-1]["content"]}]
        for index, url in enumerate(photos, 1):
            parts.extend(
                [
                    {"type": "text", "text": f"Photo {index}"},
                    {"type": "image_url", "image_url": {"url": url}},
                ]
            )
        turns[-1] = {"role": "user", "content": parts}
    result = await post(
        path,
        json={
            "model": model,
            "messages": [{"role": "system", "content": instruction}, *turns],
            "max_tokens": 768 if photos else 512,
            # At the default (0.6) the same prompt often adds an Options line without a
            # question; a low temperature keeps the reply format steady between turns.
            "temperature": 0.2,
            "stream": False,
        },
    )
    try:
        return text(result["choices"][0]["message"]["content"], path)
    except (KeyError, IndexError, TypeError):
        _fail(path, 502, "invalid_chat_response")


async def transcribe(locale: str, audio: bytes, mime: str) -> str:
    result = await post(
        "/speech-to-text",
        data={
            "model": os.getenv("SARVAM_STT_MODEL", "saaras:v4"),
            "mode": "transcribe",
            "language_code": locale,
        },
        files={"file": (f"voice.{mime.split('/')[1]}", audio, mime)},
    )
    return text(result.get("transcript"), "/speech-to-text")


async def speak(locale: str, message: str) -> bytes:
    result = await post(
        "/text-to-speech",
        json={
            "model": "bulbul:v4-flash",
            "speaker": SPEAKERS[locale],
            "language_code": locale,
            "text": message,
            "output_audio_codec": "wav",
        },
    )
    try:
        audio = base64.b64decode(result["audios"][0], validate=True)
        if not audio.startswith(b"RIFF"):
            raise ValueError("Expected WAV")
        return audio
    except (KeyError, IndexError, TypeError, ValueError):
        _fail("/text-to-speech", 502, "invalid_audio_response")
