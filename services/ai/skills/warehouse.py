"""Warehouse (Bhandar storage) domain skill covering WH-01 through WH-04.

Enforces:
- Declares quantity with original unit preserved (e.g. 20 quintal -> 2000 kg) and grade unknown.
- Treats stale capacity snapshots as INQUIRY_ONLY.
- Never issues or verifies official e-NWR receipts from uploaded photos alone.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any
from uuid import uuid4

from services.ai.graph.retrieval import ScopedRustReadClient, ToolScopeViolationError
from services.ai.models.requests import DraftProposal, Intent


async def handle_warehouse_intent(
    intent: Intent,
    rust_client: ScopedRustReadClient,
    *,
    region: str,
) -> tuple[DraftProposal, list[str], list[str]]:
    """Build a non-binding warehouse storage inquiry/draft proposal."""
    slot_map = {s.key: s for s in intent.slots}
    missing: list[str] = []
    risk_flags: list[str] = []

    qty_slot = slot_map.get("quantity")
    normalized_kg: str | None = None
    if qty_slot is None or qty_slot.normalized is None:
        missing.append("quantity")
    elif qty_slot.unit == "quintal":
        normalized_kg = str(Decimal(str(qty_slot.normalized)) * Decimal("100"))
    elif qty_slot.unit == "kg":
        normalized_kg = str(Decimal(str(qty_slot.normalized)))

    recommended_action = "INQUIRY_ONLY"
    metadata: dict[str, str | int | float | bool | None] = {
        "region": region,
        "normalized_kg": normalized_kg,
        "grade_status": "UNKNOWN_UNASSAYED",
        "official_receipt_verified": False,
        "recommended_action": recommended_action,
    }

    if "verified_warehouse" in rust_client._token.allowed_tools:
        try:
            wh_data: dict[str, Any] = await rust_client.call_read_tool(
                "verified_warehouse", {"region": region}
            )
            if wh_data.get("capacity_freshness") == "STALE":
                risk_flags.append("STALE_WAREHOUSE_CAPACITY")
                recommended_action = "INQUIRY_ONLY"
            metadata["capacity_freshness"] = str(wh_data.get("capacity_freshness", "UNKNOWN"))
            metadata["recommended_action"] = recommended_action
        except ToolScopeViolationError as exc:
            risk_flags.append(f"TOOL_BUDGET_OR_SCOPE:{exc}")

    draft = DraftProposal(
        draft_id=f"draft_storage_{uuid4().hex[:8]}",
        skill="STORAGE",
        action="CLARIFY" if missing else "INQUIRE",
        summary=(
            "Warehouse storage inquiry draft (grade unassayed; partner confirmation required "
            "for capacity and official repository receipt)."
        ),
        slots=list(intent.slots),
        missing_fields=missing,
        uncertain_fields=list(intent.uncertain_fields),
        metadata=metadata,
    )
    return draft, missing, risk_flags
