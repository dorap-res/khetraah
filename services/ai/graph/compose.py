"""Bounded LangGraph supervisor workflow and localized response composer.

Wires explicit bounded nodes using `langgraph.graph.StateGraph`:
  intake -> dispatch_skills -> retrieve_evidence -> policy_filter -> compose_response

Enforces:
- Max 3 Rust read tool calls for single-intent turns, max 5 for multi-intent turns
- Fail-closed policy filtering before emitting any readback or TTS audio
- Localized readback templates (Marathi, Hindi, English, mixed) with Bulbul TTS fallback
- Strict `proposal_only=True` invariant on all outputs
"""

from __future__ import annotations

import time
from typing import Any, Literal, TypedDict
from uuid import uuid4

from langgraph.graph import END, START, StateGraph

from services.ai.adapters.sarvam import SarvamAdapter
from services.ai.graph.intake import IntakeResult, run_intake_node
from services.ai.graph.retrieval import HybridKnowledgeRetriever, ScopedRustReadClient
from services.ai.models.requests import (
    ComposedResponse,
    DraftProposal,
    EvidenceCitation,
    Interpretation,
    InterpretRequest,
    PolicyDecision,
)
from services.ai.policy.filters import PolicyFilter
from services.ai.prompts.store import PromptStore, get_default_prompt_store
from services.ai.skills.finance import handle_finance_intent
from services.ai.skills.labour import handle_labour_intent
from services.ai.skills.machine import handle_machine_intent
from services.ai.skills.seed import handle_seed_intent
from services.ai.skills.soil import handle_soil_intent
from services.ai.skills.warehouse import handle_warehouse_intent


class SupervisorState(TypedDict, total=False):
    """Typed LangGraph state for a single bounded supervisor turn."""

    request: InterpretRequest
    intake: IntakeResult
    rust_client: ScopedRustReadClient
    drafts: list[DraftProposal]
    missing_fields: list[str]
    risk_flags: list[str]
    citations: list[EvidenceCitation]
    interpretation: Interpretation
    candidate_readback: str
    safe_readback: str
    policy_decisions: list[PolicyDecision]
    escalate_to_human: bool
    tts_audio_b64: str | None
    tts_fallback_mode: Literal["NONE", "TEXT_TEMPLATE", "HUMAN_ESCALATION"]
    started_at: float
    response: ComposedResponse


def _build_clarification(language: str, missing_fields: list[str]) -> str | None:
    if not missing_fields:
        return None
    fields_str = ", ".join(missing_fields)
    if language == "mr-IN":
        return f"कृपया खालील माहिती स्पष्ट करा: {fields_str}."
    if language == "hi-IN":
        return f"कृपया यह जानकारी स्पष्ट करें: {fields_str}."
    return f"Please clarify the following missing details before confirmation: {fields_str}."


def _build_localized_readback(
    *,
    language: str,
    drafts: list[DraftProposal],
    missing_fields: list[str],
    clarification: str | None,
    escalate_to_human: bool,
) -> str:
    if escalate_to_human:
        if language == "mr-IN":
            return "आपली विनंती सुरक्षिततेसाठी किंवा स्पष्टतेसाठी मानवी सहाय्याकडे (FPO/सपोर्ट) पाठवली आहे. कोणतीही बुकिंग अद्याप निश्चित नाही."
        if language == "hi-IN":
            return "आपका अनुरोध स्पष्टता या सुरक्षा के लिए मानव सहायता (FPO/सपोर्ट) को भेजा गया है। अभी कोई बुकिंग पक्की नहीं है।"
        return "Your request has been routed to human support (FPO/ops) for assistance. No booking or action has been confirmed."

    count = len(drafts)
    summaries = " ".join(d.summary for d in drafts)
    if language == "mr-IN":
        base = f"{count} मसुदा प्रस्ताव तयार आहेत (अद्याप निश्चित नाही): {summaries}"
    elif language == "hi-IN":
        base = f"{count} ड्राफ्ट प्रस्ताव तैयार हैं (अभी पक्का नहीं है): {summaries}"
    else:
        base = f"Prepared {count} draft proposal(s) (not confirmed yet): {summaries}"

    if clarification:
        return f"{base} {clarification}"
    if missing_fields:
        return f"{base} Missing: {', '.join(missing_fields)}."
    return base


class SupervisorGraph:
    """Compiled bounded LangGraph supervisor."""

    def __init__(
        self,
        *,
        sarvam: SarvamAdapter | None = None,
        retriever: HybridKnowledgeRetriever | None = None,
        policy_filter: PolicyFilter | None = None,
        prompt_store: PromptStore | None = None,
        token_secret: str | None = None,
        rust_fixture_overrides: dict[str, Any] | None = None,
    ) -> None:
        self.sarvam = sarvam or SarvamAdapter()
        self.retriever = retriever or HybridKnowledgeRetriever(sarvam=self.sarvam)
        self.policy_filter = policy_filter or PolicyFilter()
        self.prompt_store = prompt_store or get_default_prompt_store()
        self._token_secret = token_secret
        self._rust_overrides = rust_fixture_overrides
        self._graph = self._compile()

    def _compile(self) -> Any:
        builder = StateGraph(SupervisorState)
        builder.add_node("intake_node", self._node_intake)
        builder.add_node("dispatch_skills_node", self._node_dispatch_skills)
        builder.add_node("retrieve_evidence_node", self._node_retrieve_evidence)
        builder.add_node("policy_filter_node", self._node_policy_filter)
        builder.add_node("compose_response_node", self._node_compose_response)

        builder.add_edge(START, "intake_node")
        builder.add_edge("intake_node", "dispatch_skills_node")
        builder.add_edge("dispatch_skills_node", "retrieve_evidence_node")
        builder.add_edge("retrieve_evidence_node", "policy_filter_node")
        builder.add_edge("policy_filter_node", "compose_response_node")
        builder.add_edge("compose_response_node", END)
        return builder.compile()

    async def _node_intake(self, state: SupervisorState) -> SupervisorState:
        req = state["request"]
        intake = await run_intake_node(req, sarvam=self.sarvam, prompt_store=self.prompt_store)
        multi_intent = len(intake.intents) > 1
        rust_client = ScopedRustReadClient(
            token=req.tool_token,
            expected_account_id=req.account_id,
            multi_intent=multi_intent,
            secret=self._token_secret,
            fixture_overrides=self._rust_overrides,
        )
        return {
            "intake": intake,
            "rust_client": rust_client,
            "missing_fields": list(intake.missing_fields),
            "risk_flags": list(intake.risk_flags),
            "escalate_to_human": intake.escalate_to_human,
        }

    async def _node_dispatch_skills(self, state: SupervisorState) -> SupervisorState:
        req = state["request"]
        intake = state["intake"]
        rust_client = state["rust_client"]

        drafts: list[DraftProposal] = []
        missing = set(state.get("missing_fields", []))
        risks = set(state.get("risk_flags", []))

        for intent in intake.intents:
            if intent.skill == "LABOUR":
                draft, m, r = await handle_labour_intent(intent, rust_client, region=req.region)
            elif intent.skill == "MACHINE":
                draft, m, r = await handle_machine_intent(intent, rust_client, region=req.region)
            elif intent.skill == "SOIL":
                draft, m, r = await handle_soil_intent(intent, rust_client, region=req.region)
            elif intent.skill == "SEED":
                draft, m, r = await handle_seed_intent(intent, rust_client, region=req.region)
            elif intent.skill == "STORAGE":
                draft, m, r = await handle_warehouse_intent(intent, rust_client, region=req.region)
            elif intent.skill == "FINANCE":
                draft, m, r = await handle_finance_intent(intent, rust_client, region=req.region)
            elif intent.skill == "PLAN":
                draft = DraftProposal(
                    draft_id=f"draft_plan_{uuid4().hex[:8]}",
                    skill="PLAN",
                    action=intent.action,
                    summary="Farm season plan draft (read-only proposal; farmer confirmation required per task).",
                    slots=list(intent.slots),
                    missing_fields=[],
                    uncertain_fields=list(intent.uncertain_fields),
                )
                m, r = [], []
            elif intent.skill == "SUPPORT":
                draft = DraftProposal(
                    draft_id=f"draft_support_{uuid4().hex[:8]}",
                    skill="SUPPORT",
                    action="HUMAN_HELP",
                    summary="Human support / FPO assistance request queued.",
                    slots=list(intent.slots),
                    missing_fields=[],
                    uncertain_fields=list(intent.uncertain_fields),
                )
                m, r = [], []
            else:
                draft = DraftProposal(
                    draft_id=f"draft_unknown_{uuid4().hex[:8]}",
                    skill="UNKNOWN",
                    action=intent.action,
                    summary="Could not determine farm task; clarification or human support required.",
                    slots=[],
                    missing_fields=[],
                    uncertain_fields=list(intent.uncertain_fields),
                )
                m, r = [], []

            drafts.append(draft)
            missing.update(m)
            risks.update(r)

        return {
            "drafts": drafts,
            "missing_fields": sorted(missing),
            "risk_flags": sorted(risks),
        }

    async def _node_retrieve_evidence(self, state: SupervisorState) -> SupervisorState:
        req = state["request"]
        intake = state["intake"]
        skills = {i.skill for i in intake.intents}
        citations: list[EvidenceCitation] = []

        if skills.intersection({"SOIL", "SEED", "STORAGE", "FINANCE", "MACHINE"}):
            query_terms = [intake.normalized_text] + sorted(skills)
            citations = await self.retriever.retrieve(
                query=" ".join(query_terms),
                role=req.tool_token.role,
                locale=intake.language,
                region=req.region,
                crop=req.crop_declared or req.tool_token.crop,
                top_k=3,
            )

        return {"citations": citations}

    async def _node_policy_filter(self, state: SupervisorState) -> SupervisorState:
        req = state["request"]
        intake = state["intake"]
        drafts = state.get("drafts", [])
        citations = state.get("citations", [])
        missing = state.get("missing_fields", [])
        risks = state.get("risk_flags", [])
        escalate = state.get("escalate_to_human", False)

        clarification = _build_clarification(intake.language, missing)
        needs_review = (
            escalate
            or bool(risks)
            or any(i.skill in {"SOIL", "SEED", "FINANCE"} for i in intake.intents)
        )

        preliminary_interpretation = Interpretation(
            request_id=req.request_id,
            language=intake.language,
            intents=intake.intents,
            missing_fields=missing,
            clarification_question=clarification,
            evidence_refs=[c.evidence_ref for c in citations],
            risk_flags=risks,
            needs_review=needs_review,
            model_id=intake.model_id,
            prompt_version=intake.prompt_version,
            proposal_only=True,
        )

        candidate_readback = _build_localized_readback(
            language=intake.language,
            drafts=drafts,
            missing_fields=missing,
            clarification=clarification,
            escalate_to_human=escalate,
        )

        policy_res = self.policy_filter.evaluate(
            interpretation=preliminary_interpretation,
            candidate_readback=candidate_readback,
            canonical_status=req.canonical_status,
            active_evidence_refs=self.retriever.active_evidence_refs(),
            revoked_evidence_refs=self.retriever.revoked_evidence_refs(),
            has_qualified_reviewer_approval=False,
            input_risk_flags=risks,
        )

        final_interpretation = preliminary_interpretation.model_copy(
            update={
                "risk_flags": policy_res.risk_flags,
                "needs_review": policy_res.needs_review,
            }
        )

        return {
            "interpretation": final_interpretation,
            "candidate_readback": candidate_readback,
            "safe_readback": policy_res.safe_readback,
            "policy_decisions": policy_res.decisions,
            "escalate_to_human": escalate or policy_res.escalate_to_human,
        }

    async def _node_compose_response(self, state: SupervisorState) -> SupervisorState:
        req = state["request"]
        interpretation = state["interpretation"]
        safe_readback = state["safe_readback"]
        rust_client = state["rust_client"]
        escalate = state.get("escalate_to_human", False)

        tts_audio_b64: str | None = None
        tts_fallback_mode: Literal["NONE", "TEXT_TEMPLATE", "HUMAN_ESCALATION"] = "NONE"

        if req.wants_tts:
            voice_clone_flag = "VOICE_CLONING_FORBIDDEN" in interpretation.risk_flags
            tts = await self.sarvam.synthesize_speech(
                safe_readback,
                locale=interpretation.language,
                voice_clone_requested=voice_clone_flag,
            )
            tts_audio_b64 = tts.audio_b64
            tts_fallback_mode = tts.fallback_mode  # type: ignore[assignment]
            if tts.fallback_mode == "HUMAN_ESCALATION":
                escalate = True

        latency_ms = round((time.perf_counter() - state["started_at"]) * 1000.0, 2)
        response = ComposedResponse(
            interpretation=interpretation,
            drafts=state.get("drafts", []),
            citations=state.get("citations", []),
            readback_text=safe_readback,
            tts_audio_b64=tts_audio_b64,
            tts_fallback_mode=tts_fallback_mode,
            escalate_to_human=escalate,
            tool_calls_used=rust_client.calls_used,
            latency_ms=latency_ms,
            policy_decisions=state.get("policy_decisions", []),
            proposal_only=True,
        )
        return {"response": response}

    async def run(self, request: InterpretRequest) -> ComposedResponse:
        final_state: SupervisorState = await self._graph.ainvoke(
            {"request": request, "started_at": time.perf_counter()}
        )
        return final_state["response"]


async def run_supervisor_turn(
    request: InterpretRequest,
    *,
    supervisor: SupervisorGraph | None = None,
) -> ComposedResponse:
    """Convenience entry point to execute a single bounded LangGraph supervisor turn."""
    graph = supervisor or SupervisorGraph()
    return await graph.run(request)
