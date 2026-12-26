"""Private read-only FastAPI AI service for KhetRaah.

Exposes:
- GET  /health
- POST /v1/interpret
- POST /v1/soil/extract
- POST /v1/seed/verify
- POST /v1/sources/{source_id}/revoke
- GET  /v1/metrics (bounded cardinality — zero PII/account/lot labels)
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from fastapi import FastAPI, HTTPException

from services.ai.adapters.sarvam import PINNED_MODELS, SarvamAdapter
from services.ai.graph.compose import SupervisorGraph
from services.ai.graph.retrieval import (
    HybridKnowledgeRetriever,
    ScopedRustReadClient,
    ToolScopeViolationError,
)
from services.ai.models.requests import (
    ComposedResponse,
    HealthResponse,
    InterpretRequest,
    SeedVerificationResult,
    SeedVerifyRequest,
    SoilExtractionResult,
    SoilExtractRequest,
    SourceRevokeResponse,
)
from services.ai.policy.filters import PolicyFilter
from services.ai.prompts.store import PromptStore, get_default_prompt_store
from services.ai.skills.seed import verify_seed_packet
from services.ai.skills.soil import extract_soil_card


def create_app(
    *,
    sarvam: SarvamAdapter | None = None,
    retriever: HybridKnowledgeRetriever | None = None,
    policy_filter: PolicyFilter | None = None,
    prompt_store: PromptStore | None = None,
    token_secret: str | None = None,
) -> FastAPI:
    """Build the private FastAPI application with injected or default read-only services."""
    sarvam_adapter = sarvam or SarvamAdapter()
    knowledge_retriever = retriever or HybridKnowledgeRetriever(sarvam=sarvam_adapter)
    policy = policy_filter or PolicyFilter()
    prompts = prompt_store or get_default_prompt_store()

    supervisor = SupervisorGraph(
        sarvam=sarvam_adapter,
        retriever=knowledge_retriever,
        policy_filter=policy,
        prompt_store=prompts,
        token_secret=token_secret,
    )

    # Bounded-cardinality operational counters (no PII, no account/lot/phone labels)
    metrics_counter: Counter[str] = Counter()

    application = FastAPI(
        title="KhetRaah Read-Only AI Service",
        version="0.1.0",
        description="Private LangGraph + Sarvam read-only AI interpreter with KR-18 safety gates.",
    )
    application.state.supervisor = supervisor
    application.state.retriever = knowledge_retriever
    application.state.sarvam = sarvam_adapter
    application.state.metrics = metrics_counter

    @application.get("/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        return HealthResponse(
            prompt_version=prompts.active_version,
            models=dict(PINNED_MODELS),
        )

    @application.post("/v1/interpret", response_model=ComposedResponse)
    async def interpret(request: InterpretRequest) -> ComposedResponse:
        metrics_counter[f"interpret:{request.modality}"] += 1
        try:
            response = await supervisor.run(request)
        except ToolScopeViolationError as exc:
            metrics_counter["error:tool_scope_violation"] += 1
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        metrics_counter["interpret:ok"] += 1
        return response

    @application.post("/v1/soil/extract", response_model=SoilExtractionResult)
    async def soil_extract(request: SoilExtractRequest) -> SoilExtractionResult:
        metrics_counter["soil:extract"] += 1
        try:
            rust_client = ScopedRustReadClient(
                token=request.tool_token,
                expected_account_id=request.account_id,
                multi_intent=False,
                secret=token_secret,
            )
            return await extract_soil_card(
                request,
                sarvam=sarvam_adapter,
                retriever=knowledge_retriever,
                rust_client=rust_client,
            )
        except ToolScopeViolationError as exc:
            metrics_counter["error:tool_scope_violation"] += 1
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @application.post("/v1/seed/verify", response_model=SeedVerificationResult)
    async def seed_verify(request: SeedVerifyRequest) -> SeedVerificationResult:
        metrics_counter["seed:verify"] += 1
        try:
            rust_client = ScopedRustReadClient(
                token=request.tool_token,
                expected_account_id=request.account_id,
                multi_intent=False,
                secret=token_secret,
            )
            return await verify_seed_packet(
                request,
                sarvam=sarvam_adapter,
                rust_client=rust_client,
            )
        except ToolScopeViolationError as exc:
            metrics_counter["error:tool_scope_violation"] += 1
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @application.post("/v1/sources/{source_id}/revoke", response_model=SourceRevokeResponse)
    async def revoke_source(source_id: str) -> SourceRevokeResponse:
        removed, revoked_at = knowledge_retriever.revoke_source(source_id)
        metrics_counter["rag:source_revoked"] += 1
        return SourceRevokeResponse(
            source_id=source_id,
            removed_chunks=removed,
            revoked_at=revoked_at,
        )

    @application.get("/v1/metrics")
    async def metrics() -> dict[str, Any]:
        return {
            "service": "khetraah-ai",
            "counters": dict(metrics_counter),
            "active_evidence_count": len(knowledge_retriever.active_evidence_refs()),
            "revoked_evidence_count": len(knowledge_retriever.revoked_evidence_refs()),
        }

    return application


app = create_app()
