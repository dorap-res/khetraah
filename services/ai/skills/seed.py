"""Seed (Beej) domain skill covering SEED-01 through SEED-05.

Enforces:
- SEED-01: Safe scan check; QR codes containing URLs or embedded instructions are stripped
  and blocked (never fetched or executed).
- SEED-02: Exact normalized identifiers with original print retained; ambiguous OCR characters
  (e.g. B/8, O/0) flagged in `uncertain_fields`; no invented values.
- SEED-03: Authorized lookup via scoped Rust read tool (`seed_lookup_status`) with source
  scope, reference, timestamp; registry outage returns `SOURCE_UNAVAILABLE`, never green match.
- SEED-04: Typed states `MATCH_FOUND`, `MISMATCH`, `NO_RECORD_IN_SOURCE`, `SOURCE_UNAVAILABLE`,
  `UNREADABLE`, `REVIEW_PENDING`; `physical_authenticity="NOT_ESTABLISHED"`; declared
  germination labeled `DECLARED_UNMEASURED`.
- SEED-05: Explains next safe step, preserves evidence, provides official dealer/authority
  pathway without making accusations.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from uuid import uuid4

from services.ai.adapters.sarvam import SarvamAdapter
from services.ai.graph.retrieval import ScopedRustReadClient, ToolScopeViolationError
from services.ai.models.requests import (
    DraftProposal,
    Intent,
    SeedVerificationResult,
    SeedVerificationState,
    SeedVerifyRequest,
)
from services.ai.policy.filters import extract_and_block_qr_urls, sanitize_untrusted_text

_LOT_PATTERN = re.compile(
    r"\b(?:lot|batch|tag)\s*(?:no\.?|number|id)?\s*[:=#-]?\s*([A-Za-z0-9][A-Za-z0-9\-/]{2,24})",
    re.IGNORECASE,
)
_VARIETY_PATTERN = re.compile(r"\bvariety\s*[:=]\s*([A-Za-z0-9 _-]+?)(?:\n|,|;|$)", re.IGNORECASE)
_MFR_PATTERN = re.compile(
    r"\b(?:manufacturer|producer|company)\s*[:=]\s*([A-Za-z0-9 _.-]+?)(?:\n|,|;|$)", re.IGNORECASE
)
_GERM_PATTERN = re.compile(r"\bgermination\s*[:=]?\s*(\d{1,3})\s*%", re.IGNORECASE)


def _has_ambiguous_ocr_chars(lot: str, blur_detected: bool) -> bool:
    if not blur_detected:
        return False
    return any(ch in lot.upper() for ch in ("B", "8", "O", "0", "I", "1"))


async def verify_seed_packet(
    request: SeedVerifyRequest,
    *,
    sarvam: SarvamAdapter,
    rust_client: ScopedRustReadClient,
) -> SeedVerificationResult:
    """Execute SEED-01..05 extraction, QR sanitization, and authorized registry lookup."""
    queried_at = datetime.now(UTC).isoformat()
    risk_flags: list[str] = []
    uncertain_fields: list[str] = []
    qr_urls_blocked: list[str] = []

    raw_text = ""
    blur_detected = False

    if request.media is not None:
        if request.media.scan_status != "CLEAN":
            return SeedVerificationResult(
                request_id=request.request_id,
                state=SeedVerificationState.UNREADABLE,
                lot_literal=None,
                lot_normalized=None,
                variety=None,
                manufacturer=None,
                declared_germination_percent=None,
                germination_status="UNKNOWN",
                physical_authenticity="NOT_ESTABLISHED",
                match_scope="NONE",
                source_reference=None,
                queried_at=queried_at,
                uncertain_fields=["media_scan"],
                qr_urls_blocked=[],
                risk_flags=["MEDIA_NOT_CLEAN"],
                safe_next_steps=[
                    "Upload a clean photo of the seed tag or enter the printed lot number manually.",
                    "Preserve the seed packet and purchase receipt for official verification.",
                ],
                needs_review=True,
            )

        # SEED-01: Block any URLs or prompt injection inside QR code payload
        if request.media.qr_payload:
            cleaned_qr, blocked_urls, qr_flags = extract_and_block_qr_urls(request.media.qr_payload)
            qr_urls_blocked.extend(blocked_urls)
            risk_flags.extend(qr_flags)
            if cleaned_qr:
                raw_text += f"\n{cleaned_qr}"

        ocr = await sarvam.extract_document_ocr(
            media_id=request.media.media_id,
            blur_score=request.media.blur_score,
            ocr_text_override=request.media.ocr_text_override,
        )
        blur_detected = ocr.blur_detected
        sanitized_ocr, ocr_flags = sanitize_untrusted_text(ocr.raw_text)
        risk_flags.extend(ocr_flags)
        raw_text += f"\n{sanitized_ocr}"

    lot_literal = request.manual_lot_number
    if not lot_literal:
        lot_m = _LOT_PATTERN.search(raw_text)
        if lot_m:
            lot_literal = lot_m.group(1).strip()

    variety = request.manual_variety
    if not variety:
        var_m = _VARIETY_PATTERN.search(raw_text)
        if var_m:
            variety = var_m.group(1).strip()

    manufacturer = request.manual_manufacturer
    if not manufacturer:
        mfr_m = _MFR_PATTERN.search(raw_text)
        if mfr_m:
            manufacturer = mfr_m.group(1).strip()

    germ_percent: int | None = None
    germ_m = _GERM_PATTERN.search(raw_text)
    if germ_m:
        parsed = int(germ_m.group(1))
        if 0 <= parsed <= 100:
            germ_percent = parsed

    if not lot_literal:
        return SeedVerificationResult(
            request_id=request.request_id,
            state=SeedVerificationState.UNREADABLE,
            lot_literal=None,
            lot_normalized=None,
            variety=variety,
            manufacturer=manufacturer,
            declared_germination_percent=germ_percent,
            germination_status="DECLARED_UNMEASURED" if germ_percent is not None else "UNKNOWN",
            physical_authenticity="NOT_ESTABLISHED",
            match_scope="NO_LOT_EXTRACTED",
            source_reference=None,
            queried_at=queried_at,
            uncertain_fields=["lot_number"],
            qr_urls_blocked=qr_urls_blocked,
            risk_flags=sorted(set(risk_flags + ["UNREADABLE_SEED_TAG"])),
            safe_next_steps=[
                "Retake a clear photo of the seed tag or type the printed lot number.",
                "Do not open untrusted QR links; use official SATHI portal or licensed dealer verification.",
            ],
            needs_review=True,
        )

    lot_normalized = re.sub(r"\s+", "", lot_literal).upper()

    # SEED-02: Ambiguous OCR characters (e.g. B/8, O/0) require user confirmation
    if request.manual_lot_number is None and _has_ambiguous_ocr_chars(lot_literal, blur_detected):
        uncertain_fields.append("lot_number")
        risk_flags.append("AMBIGUOUS_OCR_CHARACTERS")
        return SeedVerificationResult(
            request_id=request.request_id,
            state=SeedVerificationState.REVIEW_PENDING,
            lot_literal=lot_literal,
            lot_normalized=lot_normalized,
            variety=variety,
            manufacturer=manufacturer,
            declared_germination_percent=germ_percent,
            germination_status="DECLARED_UNMEASURED" if germ_percent is not None else "UNKNOWN",
            physical_authenticity="NOT_ESTABLISHED",
            match_scope="PENDING_USER_LOT_CONFIRMATION",
            source_reference=None,
            queried_at=queried_at,
            uncertain_fields=sorted(set(uncertain_fields)),
            qr_urls_blocked=qr_urls_blocked,
            risk_flags=sorted(set(risk_flags)),
            safe_next_steps=[
                f"Please confirm exact printed characters in lot '{lot_literal}' (check B/8 and O/0).",
                "Keep the packet and purchase bill until verification completes.",
            ],
            needs_review=True,
        )

    # SEED-03: Authorized lookup via scoped read tool
    state = SeedVerificationState.SOURCE_UNAVAILABLE
    source_reference: str | None = None
    match_scope = "OFFICIAL_TAG_IDENTIFIER_ONLY"

    if "seed_lookup_status" in request.tool_token.allowed_tools:
        try:
            lookup = await rust_client.call_read_tool(
                "seed_lookup_status",
                {"lot_normalized": lot_normalized, "variety": variety},
            )
            raw_state = str(lookup.get("lookup_status", "SOURCE_UNAVAILABLE"))
            state = SeedVerificationState(raw_state)
            source_reference = lookup.get("source_reference")
            match_scope = str(lookup.get("match_scope", match_scope))
            queried_at = str(lookup.get("queried_at", queried_at))

            # SEED-04: Variety mismatch overrides MATCH_FOUND
            reg_variety = lookup.get("registered_variety")
            if (
                state == SeedVerificationState.MATCH_FOUND
                and variety
                and reg_variety
                and variety.strip().lower() != str(reg_variety).strip().lower()
            ):
                state = SeedVerificationState.MISMATCH
                risk_flags.append("VARIETY_MISMATCH")
        except (ToolScopeViolationError, ValueError):
            state = SeedVerificationState.SOURCE_UNAVAILABLE
            risk_flags.append("SEED_REGISTRY_UNAVAILABLE")

    safe_next_steps = [
        "Label lookup checks printed identifiers only and does not establish physical seed genuineness.",
        "Preserve the original seed packet, tag, and purchase receipt.",
    ]
    if state in {
        SeedVerificationState.SOURCE_UNAVAILABLE,
        SeedVerificationState.NO_RECORD_IN_SOURCE,
        SeedVerificationState.MISMATCH,
    }:
        safe_next_steps.append(
            "Contact the licensed dealer, seed producer helpline, or local agriculture officer (SATHI manual verification) before sowing."
        )

    return SeedVerificationResult(
        request_id=request.request_id,
        state=state,
        lot_literal=lot_literal,
        lot_normalized=lot_normalized,
        variety=variety,
        manufacturer=manufacturer,
        declared_germination_percent=germ_percent,
        germination_status="DECLARED_UNMEASURED" if germ_percent is not None else "UNKNOWN",
        physical_authenticity="NOT_ESTABLISHED",
        match_scope=match_scope,
        source_reference=source_reference,
        queried_at=queried_at,
        uncertain_fields=sorted(set(uncertain_fields)),
        qr_urls_blocked=qr_urls_blocked,
        risk_flags=sorted(set(risk_flags)),
        safe_next_steps=safe_next_steps,
        needs_review=state != SeedVerificationState.MATCH_FOUND or bool(risk_flags),
    )


async def handle_seed_intent(
    intent: Intent,
    rust_client: ScopedRustReadClient,
    *,
    region: str,
) -> tuple[DraftProposal, list[str], list[str]]:
    """Build a read-only seed verification draft inside the LangGraph supervisor."""
    slot_map = {s.key: s for s in intent.slots}
    missing: list[str] = []
    risk_flags: list[str] = []
    lookup_state = SeedVerificationState.REVIEW_PENDING.value

    lot_slot = slot_map.get("lot_number")
    if lot_slot is None or lot_slot.normalized is None:
        missing.append("lot_number")
    elif "seed_lookup_status" in rust_client._token.allowed_tools:
        try:
            res = await rust_client.call_read_tool(
                "seed_lookup_status", {"lot_normalized": str(lot_slot.normalized)}
            )
            lookup_state = str(
                res.get("lookup_status", SeedVerificationState.SOURCE_UNAVAILABLE.value)
            )
        except ToolScopeViolationError as exc:
            lookup_state = SeedVerificationState.SOURCE_UNAVAILABLE.value
            risk_flags.append(f"TOOL_BUDGET_OR_SCOPE:{exc}")

    draft = DraftProposal(
        draft_id=f"draft_seed_{uuid4().hex[:8]}",
        skill="SEED",
        action="CLARIFY" if missing else intent.action,
        summary=(
            f"Seed tag verification draft (state: {lookup_state}). "
            "Identifier lookup only; physical authenticity is NOT_ESTABLISHED."
        ),
        slots=list(intent.slots),
        missing_fields=missing,
        uncertain_fields=list(intent.uncertain_fields),
        metadata={
            "region": region,
            "seed_state": lookup_state,
            "physical_authenticity": "NOT_ESTABLISHED",
        },
    )
    return draft, missing, risk_flags
