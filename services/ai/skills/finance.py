"""Finance (Bhandar credit referral) domain skill covering FIN-01 through FIN-05.

Enforces:
- Strictly read-only: never sanctions loans, never underwrites, never transfers funds.
- Blocks outbound referral unless regulated partner is approved, receipt is verified,
  actual offer/KFS is present, and explicit purpose-specific consent is granted.
"""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from services.ai.graph.retrieval import ScopedRustReadClient, ToolScopeViolationError
from services.ai.models.requests import DraftProposal, Intent


async def handle_finance_intent(
    intent: Intent,
    rust_client: ScopedRustReadClient,
    *,
    region: str,
) -> tuple[DraftProposal, list[str], list[str]]:
    """Build a read-only finance eligibility/inquiry proposal with strict regulatory gates."""
    missing: list[str] = []
    risk_flags: list[str] = []

    regulated_approved = False
    verified_receipt = False
    offer_count = 0

    if "actual_lender_offers" in rust_client._token.allowed_tools:
        try:
            fin_data: dict[str, Any] = await rust_client.call_read_tool(
                "actual_lender_offers", {"region": region}
            )
            regulated_approved = bool(fin_data.get("regulated_partner_approved", False))
            verified_receipt = bool(fin_data.get("verified_receipt", False))
            offer_count = len(fin_data.get("actual_offers", []))
        except ToolScopeViolationError as exc:
            risk_flags.append(f"TOOL_BUDGET_OR_SCOPE:{exc}")

    if not regulated_approved or not verified_receipt or offer_count == 0:
        risk_flags.append("NO_OUTBOUND_REFERRAL_GATE_CLOSED")

    draft = DraftProposal(
        draft_id=f"draft_finance_{uuid4().hex[:8]}",
        skill="FINANCE",
        action="INQUIRE",
        summary=(
            "Finance eligibility inquiry only: no loan sanction or outbound lender data share "
            "can occur without an approved regulated partner, verified receipt, KFS, and explicit consent."
        ),
        slots=list(intent.slots),
        missing_fields=missing,
        uncertain_fields=list(intent.uncertain_fields),
        metadata={
            "region": region,
            "regulated_partner_approved": regulated_approved,
            "verified_receipt": verified_receipt,
            "actual_offer_count": offer_count,
            "outbound_referral_allowed": False,
        },
    )
    return draft, missing, risk_flags
