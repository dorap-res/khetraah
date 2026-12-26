from __future__ import annotations

from fastapi import FastAPI
from fastapi.responses import JSONResponse

from app.flags import CLUSTER_ID, DISABLED_CHANNELS, DISABLED_VERTICALS
from app.models import Interpretation, InterpretRequest
from app.router import interpret_request

app = FastAPI(title="KhetRaah Pilot AI Router", version="0.1.0")


@app.get("/health/live")
def health_live() -> dict:
    return {
        "status": "ok",
        "cluster_id": CLUSTER_ID,
        "disabled_verticals": sorted(DISABLED_VERTICALS),
        "disabled_channels": sorted(DISABLED_CHANNELS),
    }


@app.post("/internal/ai/interpret", response_model=Interpretation)
def interpret(req: InterpretRequest):
    result = interpret_request(req)
    if result.status in ("VERTICAL_UNAVAILABLE", "CHANNEL_UNAVAILABLE"):
        return JSONResponse(status_code=503, content=result.model_dump(mode="json"))
    return result
