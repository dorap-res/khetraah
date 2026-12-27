"""Server-only Sarvam REST adapter. Never include upstream bodies in errors."""

import base64
import os
from typing import Any

import httpx
from fastapi import HTTPException

LANGUAGES = {"en-IN": "English", "mr-IN": "Marathi", "hi-IN": "Hindi"}
SPEAKERS = {
    "en-IN": "simran_en_narration",
    "mr-IN": "neha_mr_narration",
    "hi-IN": "simran_hi_narration",
}


def configured() -> bool:
    return bool(os.getenv("SARVAM_API_KEY", "").strip())


async def post(path: str, **kwargs: Any) -> dict:
    key = os.getenv("SARVAM_API_KEY", "").strip()
    if not key:
        raise HTTPException(503, "Sarvam is not configured")
    headers = {"api-subscription-key": key}
    if path == "/v1/chat/completions":
        headers["Authorization"] = f"Bearer {key}"
    try:
        async with httpx.AsyncClient(base_url="https://api.sarvam.ai", timeout=22) as client:
            response = await client.post(path, headers=headers, **kwargs)
            response.raise_for_status()
            body = response.json()
            if isinstance(body, dict):
                return body
    except httpx.TimeoutException as exc:
        raise HTTPException(504, "Sarvam timed out") from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "Sarvam could not process the request") from exc
    raise HTTPException(502, "Invalid Sarvam response")


def text(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise HTTPException(502, "Empty Sarvam response")
    return value.strip()


async def chat(locale: str, messages: list[dict[str, str]]) -> str:
    instruction = (
        f"You are KhetRaah, an Indian farm education assistant. Reply in {LANGUAGES[locale]} "
        "in plain text, in under 120 words. Ask for missing crop context. Never request personal "
        "or financial identifiers. You have no live data or tools. Never claim to make bookings, "
        "approve loans, decide eligibility, set wages, grant access, delete records or take actions. "
        "Refer the user to the relevant app section for those requests. Do not prescribe pesticide "
        "dosages. Refer safety critical decisions to a local qualified expert."
    )
    result = await post(
        "/v1/chat/completions",
        json={
            "model": os.getenv("SARVAM_CHAT_MODEL", "sarvam-105b-conversations"),
            "messages": [{"role": "system", "content": instruction}, *messages],
            "max_tokens": 512,
            "stream": False,
        },
    )
    try:
        return text(result["choices"][0]["message"]["content"])
    except (KeyError, IndexError, TypeError) as exc:
        raise HTTPException(502, "Invalid Sarvam chat response") from exc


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
    return text(result.get("transcript"))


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
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise HTTPException(502, "Invalid Sarvam audio response") from exc
