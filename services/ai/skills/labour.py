"""Labour domain skill (LAB-01..05, CH-01..04).

Produces non-binding draft proposals for farm labour requests, marks unknown worker
counts as missing, and calls only scoped read-only Rust tools (`search_crews`,
`get_quote_snapshot`) under budget.
"""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from services.ai.graph.retrieval import ScopedRustReadClient, ToolScopeViolationError
from services.ai.models.requests import DraftProposal, Intent


async def handle_labour_intent(
    intent: Intent,
    rust_client: ScopedRustReadClient,
    *,
    region: str,
) -> tuple[DraftProposal, list[str], list[str]]:
    """Build a non-binding labour draft proposal and return (draft, missing_fields, risk_flags)."""
    slot_map = {s.key: s for s in intent.slots}
    missing: list[str] = []
    risk_flags: list[str] = []

    if "worker_count" not in slot_map or slot_map["worker_count"].normalized is None:
        missing.append("worker_count")
    if "date" not in slot_map or slot_map["date"].normalized is None:
        missing.append("date")

    metadata: dict[str, str | int | float | bool | None] = {
        "region": region,
        "requires_provider_confirmation": True,
        "canonical_state": "DRAFT",
    }

    if "search_crews" in rust_client._token.allowed_tools:
        try:
            crew_data: dict[str, Any] = await rust_client.call_read_tool(
                "search_crews", {"region": region}
            )
            crews = crew_data.get("crews", [])
            metadata["matching_verified_crews"] = len(crews)
            if crews:
                metadata["sample_crew_capacity"] = int(crews[0].get("capacity", 0))
        except ToolScopeViolationError as exc:
            risk_flags.append(f"TOOL_BUDGET_OR_SCOPE:{exc}")

    worker_count_slot = slot_map.get("worker_count")
    date_slot = slot_map.get("date")
    count_str = (
        str(worker_count_slot.literal or worker_count_slot.normalized)
        if worker_count_slot and worker_count_slot.normalized is not None
        else "unspecified count"
    )
    date_str = str(date_slot.literal or date_slot.normalized) if date_slot else "unspecified date"

    draft = DraftProposal(
        draft_id=f"draft_labour_{uuid4().hex[:8]}",
        skill="LABOUR",
        action="CLARIFY" if missing else intent.action,
        summary=f"Labour draft proposal: {count_str} workers for {date_str} (awaiting confirmation and provider estimate).",
        slots=list(intent.slots),
        missing_fields=missing,
        uncertain_fields=list(intent.uncertain_fields),
        metadata=metadata,
    )
    return draft, missing, risk_flags
