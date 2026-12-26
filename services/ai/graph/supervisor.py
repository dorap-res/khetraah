"""Phase 2 feature-flagged expansion seam for bounded LangGraph orchestration.

Defines the exact contract boundary for plugging in:
- Bounded LangGraph supervisor (max 3 tool calls/turn, 5 multi-intent under budget)
- Sarvam-105B structured interpretation
- Bulbul TTS synthesis (locale-gated, validated text only, no voice cloning)
- Approved pgvector + lexical RAG retrieval

In Phase 1, all Phase 2 flags are disabled by default and forcibly blocked in
staging/production unless a validated 900-utterance Section 9.1 evaluation gate
report passes every threshold. Because Phase 2 implements the same `Interpretation`
Pydantic v2 contract, Rust and Next.js callers require zero breaking API changes.
"""

from __future__ import annotations

from typing import Protocol

from config.flags import ResolvedFeatureFlags
from models.requests import Interpretation, InterpretRequest


class SupervisorProtocol(Protocol):
    """Contract shared between Phase 1 deterministic intake and Phase 2 LangGraph supervisor."""

    async def run(self, request: InterpretRequest) -> Interpretation: ...


class Phase2NotEnabledError(RuntimeError):
    """Raised when a Phase 2 capability is invoked while its feature flag is blocked."""


class Phase2LangGraphSupervisorStub:
    """Bounded LangGraph supervisor placeholder gated by Phase 2 feature flags."""

    MAX_TOOL_CALLS_SINGLE_TURN = 3
    MAX_TOOL_CALLS_MULTI_INTENT = 5

    def __init__(self, flags: ResolvedFeatureFlags) -> None:
        self._flags = flags

    @property
    def is_enabled(self) -> bool:
        return (
            self._flags.phase2_gate_passed
            and self._flags.effective.enable_langgraph_supervisor
            and self._flags.effective.enable_freeform_multi_intent
        )

    async def run(self, request: InterpretRequest) -> Interpretation:
        if not self.is_enabled:
            raise Phase2NotEnabledError(
                "Phase 2 LangGraph supervisor is disabled until the 900-utterance "
                "Section 9.1 evaluation gate passes and feature flags are enabled."
            )
        raise NotImplementedError(
            "Phase 2 LangGraph supervisor implementation is scheduled after Phase 1 rollout."
        )
