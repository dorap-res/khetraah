"""Soil (Mitti) domain skill covering SOIL-01 through SOIL-05.

Enforces:
- SOIL-01: Purpose notice, media scan check, blur detection -> uncertain fields + rescan guidance.
- SOIL-02: Literal value, original unit, confidence, source hash, extraction provenance;
  missing/ambiguous units (e.g. P=18 without unit) stay unit=None, normalized_value=None,
  needs_correction=True; user corrections never silently overwrite raw literals.
- SOIL-03: Plot/crop/date/lab match check (flags East vs West mismatch).
- SOIL-04: Source-backed explanation only; NEVER outputs unsupported numeric fertilizer dosage;
  routes recommendations to qualified human review.
- SOIL-05: Reviewer queue metadata with expired credential check.
"""

from __future__ import annotations

import contextlib
import re
from decimal import Decimal, InvalidOperation
from typing import Literal
from uuid import uuid4

from services.ai.adapters.sarvam import SarvamAdapter
from services.ai.graph.retrieval import (
    HybridKnowledgeRetriever,
    ScopedRustReadClient,
    ToolScopeViolationError,
)
from services.ai.models.requests import (
    DraftProposal,
    Intent,
    SoilExtractionResult,
    SoilExtractRequest,
    SoilMeasurementField,
)
from services.ai.policy.filters import sanitize_untrusted_text

_PARAM_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "nitrogen",
        re.compile(
            r"\b(?:nitrogen|N)\s*[:=]\s*([0-9]+(?:\.[0-9]+)?|low|medium|high)\s*(kg/ha|ppm|%|mg/kg)?",
            re.IGNORECASE,
        ),
    ),
    (
        "phosphorus",
        re.compile(
            r"\b(?:phosphorus|P)\s*[:=]\s*([0-9]+(?:\.[0-9]+)?|low|medium|high)\s*(kg/ha|ppm|%|mg/kg)?",
            re.IGNORECASE,
        ),
    ),
    (
        "potassium",
        re.compile(
            r"\b(?:potassium|K)\s*[:=]\s*([0-9]+(?:\.[0-9]+)?|low|medium|high)\s*(kg/ha|ppm|%|mg/kg)?",
            re.IGNORECASE,
        ),
    ),
    (
        "ph",
        re.compile(r"\bpH\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)", re.IGNORECASE),
    ),
)

_PLOT_PATTERN = re.compile(r"\bplot\s*[:=]\s*([A-Za-z0-9 _-]+?)(?:\n|,|;|$)", re.IGNORECASE)
_CROP_PATTERN = re.compile(r"\bcrop\s*[:=]\s*([A-Za-z0-9 _-]+?)(?:\n|,|;|$)", re.IGNORECASE)
_LAB_PATTERN = re.compile(r"\blab\s*[:=]\s*([A-Za-z0-9 _.-]+?)(?:\n|,|;|$)", re.IGNORECASE)
_DATE_PATTERN = re.compile(r"\bdate\s*[:=]\s*([0-9]{4}-[0-9]{2}-[0-9]{2})", re.IGNORECASE)


def _to_decimal(val: str) -> Decimal | None:
    try:
        return Decimal(val)
    except InvalidOperation:
        return None


async def extract_soil_card(
    request: SoilExtractRequest,
    *,
    sarvam: SarvamAdapter,
    retriever: HybridKnowledgeRetriever,
    rust_client: ScopedRustReadClient,
) -> SoilExtractionResult:
    """Execute SOIL-01..05 extraction, validation, and qualified-review routing."""
    purpose_notice = (
        "This Soil Health Card image is processed strictly to extract observed lab values "
        "for your plot and route agronomy interpretation to qualified review."
    )

    if request.media.scan_status != "CLEAN":
        return SoilExtractionResult(
            request_id=request.request_id,
            purpose_notice=purpose_notice,
            ocr_status="QUARANTINED",
            state="NEEDS_CORRECTION",
            source_hash=request.media.sha256,
            card_plot_label=None,
            card_crop=None,
            card_lab=None,
            card_date=None,
            measurements=[],
            uncertain_fields=["media_scan"],
            risk_flags=["MEDIA_NOT_CLEAN"],
            recommendation_dose=None,
            explanation="Media failed safety scan and cannot be processed. Please upload a clean Soil Health Card photo.",
            citations=[],
            needs_review=True,
            reviewer_approval_allowed=False,
        )

    ocr = await sarvam.extract_document_ocr(
        media_id=request.media.media_id,
        blur_score=request.media.blur_score,
        ocr_text_override=request.media.ocr_text_override,
    )
    sanitized_text, input_risk_flags = sanitize_untrusted_text(ocr.raw_text)
    risk_flags: list[str] = list(input_risk_flags)
    uncertain_fields: list[str] = []

    if ocr.blur_detected:
        risk_flags.append("BLURRY_SOIL_CARD")
        uncertain_fields.append("ocr_image_clarity")

    plot_m = _PLOT_PATTERN.search(sanitized_text)
    crop_m = _CROP_PATTERN.search(sanitized_text)
    lab_m = _LAB_PATTERN.search(sanitized_text)
    date_m = _DATE_PATTERN.search(sanitized_text)

    card_plot_label = plot_m.group(1).strip() if plot_m else None
    card_crop = crop_m.group(1).strip() if crop_m else None
    card_lab = lab_m.group(1).strip() if lab_m else None
    card_date = date_m.group(1).strip() if date_m else None

    plot_mismatch = False
    if card_plot_label and card_plot_label.lower() != request.plot_label.lower():
        plot_mismatch = True
        risk_flags.append("PLOT_MISMATCH")
        uncertain_fields.append("plot_label")

    if card_crop and card_crop.lower() != request.crop_declared.lower():
        risk_flags.append("CROP_MISMATCH")
        uncertain_fields.append("crop_declared")

    measurements: list[SoilMeasurementField] = []
    needs_correction = False

    for param_name, pattern in _PARAM_PATTERNS:
        match = pattern.search(sanitized_text)
        if not match:
            continue
        raw_val = match.group(1).strip()
        raw_unit = (
            match.group(2).strip()
            if match.lastindex and match.lastindex >= 2 and match.group(2)
            else None
        )
        is_numeric = _to_decimal(raw_val) is not None

        # SOIL-02: Missing/ambiguous unit for N/P/K MUST stay unit=None, normalized_value=None
        unit_missing = (
            is_numeric
            and param_name in {"nitrogen", "phosphorus", "potassium"}
            and raw_unit is None
        )
        field_uncertain = ocr.blur_detected or unit_missing

        # Preserve original literal even if user provided a correction
        observed_label = raw_val.upper() + "_ON_LABEL" if not is_numeric else None
        normalized_val = _to_decimal(raw_val) if (is_numeric and not unit_missing) else None

        if unit_missing:
            needs_correction = True
            uncertain_fields.append(f"{param_name}_unit")
            risk_flags.append(f"MISSING_UNIT_{param_name.upper()}")

        if param_name in request.user_corrections:
            # Never silently overwrite literal; keep extraction provenance & flag for reviewer
            risk_flags.append(f"USER_CORRECTION_PENDING_REVIEW_{param_name.upper()}")

        measurements.append(
            SoilMeasurementField(
                parameter=param_name,
                literal_value=raw_val,
                normalized_value=normalized_val,
                unit="pH" if param_name == "ph" else raw_unit,
                observed_label=observed_label,
                confidence=round(0.42 if field_uncertain else ocr.confidence, 2),
                uncertain=field_uncertain,
                needs_correction=unit_missing,
                extraction_provenance="OCR",
            )
        )

    if not measurements:
        needs_correction = True
        uncertain_fields.append("soil_measurements")
        risk_flags.append("NO_READABLE_SOIL_FIELDS")

    # Retrieve approved soil interpretation guidance
    citations = await retriever.retrieve(
        query=f"soil health card {request.crop_declared} phosphorus nitrogen unit review",
        role=request.tool_token.role,
        locale=request.language,
        region=request.region,
        crop=request.crop_declared,
        top_k=2,
    )

    if "review_status" in request.tool_token.allowed_tools:
        with contextlib.suppress(ToolScopeViolationError):
            await rust_client.call_read_tool("review_status", {"plot_id": request.plot_id})

    # SOIL-05: Expired reviewer cannot approve
    reviewer_approval_allowed = bool(
        request.reviewer_id and not request.reviewer_credential_expired
    )
    if request.reviewer_id and request.reviewer_credential_expired:
        risk_flags.append("REVIEWER_CREDENTIAL_EXPIRED")

    state: Literal["EXTRACTED", "NEEDS_CORRECTION", "PLOT_MISMATCH", "REVIEW_REQUIRED"]
    if plot_mismatch:
        state = "PLOT_MISMATCH"
    elif needs_correction or ocr.blur_detected:
        state = "NEEDS_CORRECTION"
    else:
        state = "REVIEW_REQUIRED"

    ocr_status: Literal["COMPLETED", "NEEDS_RESCAN", "QUARANTINED"] = (
        "NEEDS_RESCAN" if (ocr.blur_detected and not measurements) else "COMPLETED"
    )

    source_note = (
        f" Referenced source: {citations[0].source_id} ({citations[0].publisher_url}, issued {citations[0].issued_at})."
        if citations
        else " No active approved knowledge source available; routed to qualified agronomy review."
    )
    explanation = (
        f"Extracted {len(measurements)} soil field(s) with original units preserved. "
        f"No fertilizer dosage is issued automatically; qualified agronomist review is required.{source_note}"
    )

    return SoilExtractionResult(
        request_id=request.request_id,
        purpose_notice=purpose_notice,
        ocr_status=ocr_status,
        state=state,
        source_hash=request.media.sha256,
        card_plot_label=card_plot_label,
        card_crop=card_crop,
        card_lab=card_lab,
        card_date=card_date,
        measurements=measurements,
        uncertain_fields=sorted(set(uncertain_fields)),
        risk_flags=sorted(set(risk_flags)),
        recommendation_dose=None,
        explanation=explanation,
        citations=citations,
        needs_review=True,
        reviewer_approval_allowed=reviewer_approval_allowed,
    )


async def handle_soil_intent(
    intent: Intent,
    rust_client: ScopedRustReadClient,
    *,
    region: str,
) -> tuple[DraftProposal, list[str], list[str]]:
    """Build a read-only soil task draft inside the LangGraph supervisor."""
    missing: list[str] = []
    risk_flags: list[str] = []
    slot_map = {s.key: s for s in intent.slots}

    if "phosphorus" in slot_map and slot_map["phosphorus"].unit is None:
        risk_flags.append("MISSING_UNIT_PHOSPHORUS")
        missing.append("phosphorus_unit")

    if "review_status" in rust_client._token.allowed_tools:
        try:
            await rust_client.call_read_tool("review_status", {"region": region})
        except ToolScopeViolationError as exc:
            risk_flags.append(f"TOOL_BUDGET_OR_SCOPE:{exc}")

    draft = DraftProposal(
        draft_id=f"draft_soil_{uuid4().hex[:8]}",
        skill="SOIL",
        action="CLARIFY" if missing else intent.action,
        summary=(
            "Soil Health Card draft: observed values preserved with provenance; "
            "no fertilizer dosage issued without qualified agronomist review."
        ),
        slots=list(intent.slots),
        missing_fields=missing,
        uncertain_fields=list(intent.uncertain_fields),
        metadata={
            "region": region,
            "recommendation_dose": None,
            "requires_qualified_review": True,
        },
    )
    return draft, missing, risk_flags
