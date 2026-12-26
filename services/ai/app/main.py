"""Private FastAPI service for KhetRaah Phase 1 AI (strictly read-only).

Endpoints (Buildbook Section 4):
- GET  /health/live
- GET  /health/ready
- GET  /internal/ai/flags
- POST /internal/ai/interpret  -> Deterministic guided intake (Section 6.2 Interpretation)
- POST /internal/ai/stt        -> Isolated Sarvam Saaras STT + readback + fallback
- POST /internal/ai/extract    -> Isolated Sarvam Document AI OCR (soil & seed) + policy filters
- POST /internal/ai/compose    -> Deterministic localized templates + fail-closed policy filters
- POST /internal/ai/tts        -> Feature-flagged Phase 2 Bulbul TTS (501 in Phase 1)
"""

from __future__ import annotations

import hmac
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, status

from adapters.sarvam import SarvamDocumentAIAdapter, SarvamSTTAdapter
from config.flags import AIServiceSettings, load_settings
from graph.compose import compose_deterministic_response
from graph.intake import route_guided_intake
from models.requests import (
    ComposeRequest,
    ComposeResponse,
    ExtractRequest,
    ExtractResponse,
    Interpretation,
    InterpretRequest,
    STTRequest,
    STTResponse,
    TTSRequest,
)


def create_app(settings: AIServiceSettings | None = None) -> FastAPI:
    """Create the strictly read-only Phase 1 KhetRaah AI FastAPI application."""
    cfg = settings if settings is not None else load_settings()
    stt_adapter = SarvamSTTAdapter(cfg)
    doc_ai_adapter = SarvamDocumentAIAdapter(cfg)

    application = FastAPI(
        title="KhetRaah Phase 1 AI Service (Private Read-Only)",
        version="0.1.0",
        docs_url="/internal/docs" if cfg.environment != "production" else None,
        redoc_url=None,
    )
    application.state.settings = cfg

    def verify_internal_token(
        x_internal_service_token: str | None = Header(default=None),
    ) -> None:
        expected = cfg.internal_service_token
        if not expected:
            return
        if not x_internal_service_token or not hmac.compare_digest(
            x_internal_service_token, expected
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing scoped internal service token.",
            )

    @application.get("/health/live")
    async def health_live() -> dict[str, Any]:
        return {
            "status": "ok",
            "service": "khetraah-ai",
            "phase": "phase1-deterministic",
            "read_only": True,
        }

    @application.get("/health/ready")
    async def health_ready() -> dict[str, Any]:
        return {
            "status": "ready",
            "environment": cfg.environment,
            "read_only": cfg.read_only,
            "sarvam_adapter_mode": cfg.sarvam_adapter_mode,
            "phase2_gate_passed": cfg.flags.phase2_gate_passed,
            "phase2_enabled": cfg.flags.effective.any_phase2_enabled(),
        }

    @application.get(
        "/internal/ai/flags",
        dependencies=[Depends(verify_internal_token)],
    )
    async def get_feature_flags() -> dict[str, Any]:
        return cfg.flags.model_dump(mode="json")

    @application.post(
        "/internal/ai/interpret",
        response_model=Interpretation,
        dependencies=[Depends(verify_internal_token)],
    )
    async def interpret(request: InterpretRequest) -> Interpretation:
        return route_guided_intake(request, cfg.flags)

    @application.post(
        "/internal/ai/stt",
        response_model=STTResponse,
        dependencies=[Depends(verify_internal_token)],
    )
    async def stt(request: STTRequest) -> STTResponse:
        return await stt_adapter.transcribe(request)

    @application.post(
        "/internal/ai/extract",
        response_model=ExtractResponse,
        dependencies=[Depends(verify_internal_token)],
    )
    async def extract(request: ExtractRequest) -> ExtractResponse:
        return await doc_ai_adapter.extract_document(request)

    @application.post(
        "/internal/ai/compose",
        response_model=ComposeResponse,
        dependencies=[Depends(verify_internal_token)],
    )
    async def compose(request: ComposeRequest) -> ComposeResponse:
        return compose_deterministic_response(request)

    @application.post(
        "/internal/ai/tts",
        dependencies=[Depends(verify_internal_token)],
    )
    async def tts(request: TTSRequest) -> dict[str, Any]:
        if not cfg.flags.effective.enable_bulbul_tts:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail={
                    "code": "PHASE2_BULBUL_TTS_DISABLED",
                    "message": (
                        "Bulbul TTS is disabled in Phase 1 until the 900-utterance "
                        "evaluation gate passes. Render validated localized text instead."
                    ),
                    "request_id": str(request.request_id),
                    "fallback_to_text": True,
                },
            )
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="Bulbul TTS adapter is scheduled for Phase 2.",
        )

    return application


app = create_app()
