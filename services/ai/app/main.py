from __future__ import annotations

from fastapi import FastAPI, HTTPException

from app.adapters.sarvam import (
    DEFAULT_SESSION_CAP_PAISE,
    SessionBudgetError,
    SessionBudgetLedger,
    interpret_explicit_voice_utterance,
    run_explicit_document_ocr,
)
from app.models import Interpretation, InterpretRequest, OcrExtractionResult, OcrRequest

app = FastAPI(
    title="KhetRaah Isolated AI Orchestration (Gated)",
    version="2.0.0",
    description="Private read-only AI service gated behind explicit user actions with per-session paise cost caps.",
)

budget_ledger = SessionBudgetLedger(cap_paise=DEFAULT_SESSION_CAP_PAISE)


@app.get("/health")
def health() -> dict[str, object]:
    return {"status": "ok", "service": "khetraah-ai-gated", "proposal_only": True}


@app.post("/internal/ai/interpret", response_model=Interpretation)
def interpret(req: InterpretRequest) -> Interpretation:
    if req.explicit_action != "TAP_SPEAK":
        raise HTTPException(
            status_code=422,
            detail="Voice/LLM interpretation is strictly gated behind explicit TAP_SPEAK action.",
        )
    try:
        return interpret_explicit_voice_utterance(req, budget_ledger)
    except SessionBudgetError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/internal/ai/ocr", response_model=OcrExtractionResult)
def ocr(req: OcrRequest) -> OcrExtractionResult:
    try:
        return run_explicit_document_ocr(req, budget_ledger)
    except SessionBudgetError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
