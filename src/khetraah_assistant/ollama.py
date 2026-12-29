"""Operator-selected Ollama on the API host. No model pulls, cloud aliases or proxy forwarding."""

import os
from typing import Any

import httpx
from fastapi import HTTPException

from .prompts import system_message

HOST = "http://127.0.0.1:11434"


def model_name() -> str:
    return os.getenv("OLLAMA_MODEL", "").strip()


async def capabilities(model: str) -> set[str]:
    if not model or "cloud" in model.lower():
        return set()
    try:
        async with httpx.AsyncClient(base_url=HOST, trust_env=False, timeout=2) as client:
            res = await client.post("/api/show", json={"model": model})
            res.raise_for_status()
            data = res.json()
    except (ValueError, httpx.HTTPError):
        return set()
    if not isinstance(data, dict) or data.get("remote_host") or data.get("remote_model"):
        return set()
    features = data.get("capabilities")
    if not isinstance(features, list) or "completion" not in features:
        return set()
    return {"completion", "vision"} if "vision" in features else {"completion"}


async def chat(
    model: str, locale: str, messages: list[dict[str, str]], photos: list[str] | None = None
) -> str:
    turns: list[dict[str, Any]] = [
        {"role": "system", "content": system_message(locale, bool(photos))},
        *messages,
    ]
    if photos:
        turns[-1] = {**turns[-1], "images": [url.split(",", 1)[1] for url in photos]}
    try:
        async with httpx.AsyncClient(base_url=HOST, trust_env=False, timeout=55) as client:
            res = await client.post(
                "/api/chat",
                json={
                    "model": model,
                    "messages": turns,
                    "stream": False,
                    "options": {"num_predict": 768},
                },
            )
            res.raise_for_status()
            reply = res.json()["message"]["content"]
    except httpx.TimeoutException:
        raise HTTPException(504, "ollama_timeout") from None
    except httpx.HTTPError:
        raise HTTPException(503, "ollama_unavailable") from None
    except (KeyError, TypeError, ValueError):
        raise HTTPException(502, "ollama_invalid_response") from None
    if not isinstance(reply, str) or not reply.strip():
        raise HTTPException(502, "ollama_empty_response")
    return reply.strip()
