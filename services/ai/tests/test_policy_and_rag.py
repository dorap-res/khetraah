"""Tests for fail-closed policy filters and hybrid RAG source revocation."""

from __future__ import annotations

from uuid import uuid4

import pytest
from services.ai.graph.retrieval import HybridKnowledgeRetriever
from services.ai.models.requests import Interpretation
from services.ai.policy.filters import PolicyFilter


def _base_interp(evidence_refs: list[str] | None = None) -> Interpretation:
    return Interpretation(
        request_id=uuid4(),
        language="en-IN",
        intents=[],
        missing_fields=[],
        clarification_question=None,
        evidence_refs=evidence_refs or [],
        risk_flags=[],
        needs_review=False,
        model_id="sarvam-105b",
        prompt_version="v1.0.0",
        proposal_only=True,
    )


def test_policy_filter_blocks_unauthorized_confirmation_dosage_genuineness_sanction() -> None:
    pf = PolicyFilter()
    active = {"ev_soil_icar_wheat_01"}

    r_confirm = pf.evaluate(
        interpretation=_base_interp(),
        candidate_readback="Your tractor booking is confirmed for Friday!",
        canonical_status="AWAIT_PROVIDER",
        active_evidence_refs=active,
    )
    assert r_confirm.blocked is True
    assert "UNAUTHORIZED_STATUS_CLAIM" in r_confirm.risk_flags
    assert "draft proposal only" in r_confirm.safe_readback.lower()

    r_dose = pf.evaluate(
        interpretation=_base_interp(),
        candidate_readback="Apply 50 kg/acre of urea immediately to your wheat field.",
        canonical_status="DRAFT",
        active_evidence_refs=active,
        has_qualified_reviewer_approval=False,
    )
    assert r_dose.blocked is True
    assert "UNSUPPORTED_FERTILIZER_DOSAGE_BLOCKED" in r_dose.risk_flags

    r_seed = pf.evaluate(
        interpretation=_base_interp(),
        candidate_readback="This seed packet is 100% genuine and guaranteed authentic.",
        canonical_status="DRAFT",
        active_evidence_refs=active,
    )
    assert r_seed.blocked is True
    assert "SEED_GENUINENESS_CLAIM_BLOCKED" in r_seed.risk_flags

    r_loan = pf.evaluate(
        interpretation=_base_interp(),
        candidate_readback="Congratulations, your loan is sanctioned for INR 50,000!",
        canonical_status="DRAFT",
        active_evidence_refs=active,
    )
    assert r_loan.blocked is True
    assert "FABRICATED_LENDER_SANCTION_BLOCKED" in r_loan.risk_flags

    r_invented = pf.evaluate(
        interpretation=_base_interp(evidence_refs=["ev_fabricated_999"]),
        candidate_readback="Draft ready.",
        canonical_status="DRAFT",
        active_evidence_refs=active,
    )
    assert r_invented.blocked is True
    assert "UNVERIFIED_EVIDENCE_REF" in r_invented.risk_flags


@pytest.mark.asyncio
async def test_revoking_knowledge_source_removes_from_active_retrieval_immediately() -> None:
    retriever = HybridKnowledgeRetriever()
    pf = PolicyFilter()

    before = await retriever.retrieve(
        query="soil health card phosphorus unit wheat",
        role="FARMER",
        locale="en-IN",
        region="MH",
        crop="WHEAT",
    )
    assert any(c.source_id == "src_icar_shc_2026" for c in before)

    removed, _ = retriever.revoke_source("src_icar_shc_2026")
    assert removed == 1

    # Immediate removal from active retrieval (cache cleared)
    after = await retriever.retrieve(
        query="soil health card phosphorus unit wheat",
        role="FARMER",
        locale="en-IN",
        region="MH",
        crop="WHEAT",
    )
    assert all(c.source_id != "src_icar_shc_2026" for c in after)

    # Policy filter blocks any new positive claim citing the revoked evidence_ref
    check = pf.evaluate(
        interpretation=_base_interp(evidence_refs=["ev_soil_icar_wheat_01"]),
        candidate_readback="Based on ICAR soil source, observed nitrogen is low.",
        canonical_status="DRAFT",
        active_evidence_refs=retriever.active_evidence_refs(),
        revoked_evidence_refs=retriever.revoked_evidence_refs(),
    )
    assert check.blocked is True
    assert "REVOKED_SOURCE_CITED" in check.risk_flags


@pytest.mark.asyncio
async def test_pre_rerank_role_filtering_blocks_unauthorized_role() -> None:
    retriever = HybridKnowledgeRetriever()
    # Finance RBI chunk is restricted to FARMER and OPS, not PROVIDER
    res = await retriever.retrieve(
        query="regulated agricultural credit lender KFS consent",
        role="PROVIDER",
        locale="en-IN",
        region="MH",
    )
    assert all(c.source_id != "src_rbi_dl_2025" for c in res)
