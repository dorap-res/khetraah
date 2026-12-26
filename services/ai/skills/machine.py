"""Machinery domain skill (MAC-01..05, CH-01..04).

Produces non-binding draft proposals for tractor/rotavator/machinery requests and calls
only scoped read-only Rust tools (`search_equipment`, `compatible_options`, `plan_impact`).
"""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from services.ai.graph.retrieval import ScopedRustReadClient, ToolScopeViolationError
from services.ai.models.requests import DraftProposal, Intent


async def handle_machine_intent(
    intent: Intent,
    rust_client: ScopedRustReadClient,
    *,
    region: str,
) -> tuple[DraftProposal, list[str], list[str]]:
    """Build a non-binding machinery draft proposal and return (draft, missing_fields, risk_flags)."""
    slot_map = {s.key: s for s in intent.slots}
    missing: list[str] = []
    risk_flags: list[str] = []

    if "operation" not in slot_map or slot_map["operation"].normalized is None:
        missing.append("operation")
    if "date" not in slot_map or slot_map["date"].normalized is None:
        missing.append("date")

    metadata: dict[str, str | int | float | bool | None] = {
        "region": region,
        "requires_provider_confirmation": True,
        "canonical_state": "DRAFT",
    }

    if "search_equipment" in rust_client._token.allowed_tools:
        try:
            op_val = (
                str(slot_map["operation"].normalized)
                if "operation" in slot_map and slot_map["operation"].normalized
                else "TRACTOR"
            )
            equip_data: dict[str, Any] = await rust_client.call_read_tool(
                "search_equipment", {"region": region, "operation": op_val}
            )
            items = equip_data.get("equipment", [])
            metadata["matching_verified_machines"] = len(items)
            if items:
                metadata["sample_estimate_paise"] = int(items[0].get("estimate_paise", 0))
        except ToolScopeViolationError as exc:
            risk_flags.append(f"TOOL_BUDGET_OR_SCOPE:{exc}")

    op_slot = slot_map.get("operation")
    date_slot = slot_map.get("date")
    op_str = str(op_slot.literal or op_slot.normalized) if op_slot else "machinery"
    date_str = str(date_slot.literal or date_slot.normalized) if date_slot else "unspecified date"

    draft = DraftProposal(
        draft_id=f"draft_machine_{uuid4().hex[:8]}",
        skill="MACHINE",
        action="CLARIFY" if missing else intent.action,
        summary=f"Machinery draft proposal: {op_str} on {date_str} (awaiting farmer confirmation and provider acceptance).",
        slots=list(intent.slots),
        missing_fields=missing,
        uncertain_fields=list(intent.uncertain_fields),
        metadata=metadata,
    )
    return draft, missing, risk_flags
