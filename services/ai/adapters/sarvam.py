"""Isolated Sarvam Saaras STT and Document AI OCR adapters for Phase 1.

Covers traceability requirements:
- CH-01, CH-02: Sarvam Saaras STT transcription with editable transcript, explicit
  readback for dates/quantities/amounts, ambiguous numeric span detection (e.g., 15/50),
  and deterministic text/human fallback for unclear audio or unsupported locales.
- SOIL-01, SOIL-02, SOIL-05: Sarvam Document AI soil card OCR preserving literal text,
  original unit, bounding region, and confidence; ambiguous/missing units remain
  unnormalized (normalized_value=None) and route to Rust human review.
- SEED-01, SEED-02, SEED-04, SEED-05: Sarvam Document AI seed packet OCR with bounding
  regions, confidence, ambiguous character flagging (B/8, O/0), QR URL stripping via
  policy filters, typed lookup states, and physical_authenticity="NOT_ESTABLISHED".
"""

from __future__ import annotations

import base64
import re
from decimal import Decimal, InvalidOperation

import httpx

from config.flags import AIServiceSettings
from models.requests import (
    BoundingRegion,
    ExtractedField,
    ExtractRequest,
    ExtractResponse,
    QRCodeObservation,
    ReadbackItem,
    Slot,
    SlotUnit,
    STTRequest,
    STTResponse,
)
from policy.filters import (
    route_fpo_assist,
    route_seed_review,
    route_soil_review,
    sanitize_qr_payload,
    sanitize_untrusted_text,
)

# Phase 1 supported STT locales (Buildbook Section 6.1 & 9.1)
SUPPORTED_STT_LOCALES = frozenset({"mr-IN", "hi-IN", "en-IN"})

# Confidence and blur thresholds for fail-closed manual correction / review
STT_MIN_GOOD_CONFIDENCE = 0.78
STT_MIN_USABLE_CONFIDENCE = 0.55
OCR_MIN_CONFIDENCE = 0.75
OCR_MAX_BLUR_SCORE = 0.45

# Valid explicit soil nutrient units (case-insensitive normalized map); anything else stays unknown
_VALID_SOIL_UNITS: dict[str, str] = {
    "kg/ha": "kg/ha",
    "kg/hectare": "kg/ha",
    "kg/acre": "kg/acre",
    "ppm": "ppm",
    "mg/kg": "mg/kg",
    "ds/m": "dS/m",
    "%": "%",
    "ph": "pH",
    "meq/100g": "meq/100g",
}

_SOIL_NUTRIENT_KEYS = frozenset(
    {
        "nitrogen",
        "phosphorus",
        "potassium",
        "organic_carbon",
        "ph",
        "ec",
        "sulphur",
        "sulfur",
        "zinc",
        "boron",
        "iron",
        "n",
        "p",
        "k",
        "oc",
    }
)

_SOIL_UNITLESS_KEYS = frozenset({"ph", "crop", "plot", "lab_name", "sample_date", "card_id"})

# Canonical Slot unit mapping (Buildbook Section 6.2)
_SLOT_UNIT_MAP: dict[str, SlotUnit] = {
    "acre": "acre",
    "acres": "acre",
    "एकड़": "acre",
    "एकर": "acre",
    "ha": "ha",
    "hectare": "ha",
    "hectares": "ha",
    "हेक्टेयर": "ha",
    "हेक्टर": "ha",
    "kg": "kg",
    "kilogram": "kg",
    "किलो": "kg",
    "quintal": "quintal",
    "quintals": "quintal",
    "क्विंटल": "quintal",
    "hour": "hour",
    "hours": "hour",
    "hr": "hour",
    "hrs": "hour",
    "घंटे": "hour",
    "तास": "hour",
    "worker_day": "worker_day",
    "job": "job",
}

# Devanagari digits to ASCII digits for deterministic parsing
_DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

# Readback regex patterns
_AMBIGUOUS_NUM_PATTERN = re.compile(r"(?i)\b(\d{1,4}\s*(?:/|or|या|किंवा|की)\s*\d{1,4})\b")
_DATE_PATTERN = re.compile(
    r"(?i)\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|"
    r"(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|"
    r"शुक्रवार|शनिवार|रविवार|सोमवार|मंगलवार|बुधवार|गुरुवार|उद्या|कल|आज)"
    r"(?:\s+(?:morning|afternoon|evening|सकाळी|सुबह|दुपारी|शाम))?)\b"
)
_AMOUNT_PATTERN = re.compile(
    r"(?i)(?:₹|rs\.?|inr|रुपये|रुपए)\s*(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)|"
    r"\b(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)\s*(?:rs\.?|inr|rupees?|रुपये|रुपए)(?=\s|$|[.,!?])"
)
_QUANTITY_PATTERN = re.compile(
    r"(?i)\b(\d+(?:\.\d+)?)\s*(acres?|एकड़|एकर|ha|hectares?|हेक्टेयर|हेक्टर|kg|किलो|quintals?|क्विंटल|hours?|hrs?|घंटे|तास)\b"
)
_WORKER_COUNT_PATTERN = re.compile(
    r"(?i)\b(\d{1,3})\s*(workers?|labourers?|laborers?|people|मजदूर|मजूर|कामगार|माणसे|लोग)\b"
)
# Seed OCR ambiguous glyph pairs (B/8, O/0, I/1, S/5) when confidence is borderline
_SEED_AMBIGUOUS_CONFIDENCE_THRESHOLD = 0.85
_SEED_CONFUSABLE_CHARS = re.compile(r"[B8O0I1S5]")


def _to_ascii_digits(text: str) -> str:
    return text.translate(_DEVANAGARI_DIGITS)


def _try_decimal(value: str) -> Decimal | None:
    try:
        return Decimal(value.replace(",", "").strip())
    except (InvalidOperation, AttributeError):
        return None


def extract_readback_items(transcript: str) -> tuple[list[ReadbackItem], list[str]]:
    """Extract critical dates, quantities, amounts, counts, and ambiguous spans for readback."""
    normalized_text = _to_ascii_digits(transcript)
    items: list[ReadbackItem] = []
    ambiguous_spans: list[str] = []

    for match in _AMBIGUOUS_NUM_PATTERN.finditer(normalized_text):
        span = match.group(1).strip()
        # Exclude valid ISO/slash dates like 12/01/2027
        if re.fullmatch(r"\d{1,2}/\d{1,2}", span) and len(span) <= 5:
            # Could be ambiguous "15/50" (fifteen vs fifty) — flag for explicit readback!
            parts = [int(p.strip()) for p in span.split("/")]
            if not (1 <= parts[0] <= 31 and 1 <= parts[1] <= 12):
                ambiguous_spans.append(span)
                items.append(
                    ReadbackItem(
                        field="quantity",
                        literal=span,
                        normalized=None,
                        unit=None,
                        ambiguous=True,
                        readback_text=f"Unclear number '{span}': please confirm the exact figure.",
                    )
                )
        else:
            ambiguous_spans.append(span)
            items.append(
                ReadbackItem(
                    field="quantity",
                    literal=span,
                    normalized=None,
                    unit=None,
                    ambiguous=True,
                    readback_text=f"Unclear number '{span}': please confirm the exact figure.",
                )
            )

    for match in _DATE_PATTERN.finditer(normalized_text):
        literal = match.group(1).strip()
        items.append(
            ReadbackItem(
                field="date",
                literal=literal,
                normalized=literal,
                unit=None,
                ambiguous=False,
                readback_text=f"Date/window: {literal}",
            )
        )

    for match in _AMOUNT_PATTERN.finditer(normalized_text):
        raw_num = (match.group(1) or match.group(2) or "").strip()
        dec = _try_decimal(raw_num)
        items.append(
            ReadbackItem(
                field="amount",
                literal=match.group(0).strip(),
                normalized=dec,
                unit="INR",
                ambiguous=dec is None,
                readback_text=f"Amount: INR {dec if dec is not None else raw_num}",
            )
        )

    for match in _QUANTITY_PATTERN.finditer(normalized_text):
        raw_num, raw_unit = match.group(1), match.group(2)
        dec = _try_decimal(raw_num)
        unit = _SLOT_UNIT_MAP.get(raw_unit.lower(), raw_unit)
        field_name = "duration" if unit == "hour" else "quantity"
        items.append(
            ReadbackItem(
                field=field_name,
                literal=f"{raw_num} {raw_unit}",
                normalized=dec,
                unit=unit,
                ambiguous=dec is None,
                readback_text=f"{field_name.title()}: {dec if dec is not None else raw_num} {unit}",
            )
        )

    for match in _WORKER_COUNT_PATTERN.finditer(normalized_text):
        raw_num = match.group(1)
        dec = _try_decimal(raw_num)
        items.append(
            ReadbackItem(
                field="count",
                literal=match.group(0).strip(),
                normalized=dec,
                unit="worker_day",
                ambiguous=dec is None,
                readback_text=f"Workers: {dec if dec is not None else raw_num}",
            )
        )

    return items, list(dict.fromkeys(ambiguous_spans))


class SarvamSTTAdapter:
    """Isolated adapter for Sarvam Saaras STT (CH-01, CH-02)."""

    def __init__(self, settings: AIServiceSettings) -> None:
        self._settings = settings

    async def transcribe(self, request: STTRequest) -> STTResponse:
        risk_flags: list[str] = []

        if request.language not in SUPPORTED_STT_LOCALES:
            risk_flags.append("UNSUPPORTED_LOCALE")
            return STTResponse(
                request_id=request.request_id,
                media_ref=request.media_ref,
                language=request.language,
                model_id=self._settings.sarvam_stt_model_id,
                transcript="",
                confidence=0.0,
                audio_quality="UNCLEAR",
                readback_items=[],
                ambiguous_spans=[],
                fallback_to_text=True,
                fallback_reason=(
                    f"Locale '{request.language}' is not supported for Phase 1 voice STT. "
                    "Falling back to guided text form or FPO human assistance."
                ),
                risk_flags=risk_flags,
                needs_review=True,
                review_handoff=route_fpo_assist(
                    reasons=["UNSUPPORTED_STT_LOCALE"],
                    evidence_refs=[request.media_ref],
                ),
            )

        if self._settings.sarvam_adapter_mode == "http":
            raw_transcript, confidence = await self._call_sarvam_stt_http(request)
        else:
            raw_transcript, confidence = self._deterministic_transcribe(request)

        # Sanitize ASR output as untrusted text (KR-18)
        san = sanitize_untrusted_text(raw_transcript)
        risk_flags.extend(san.risk_flags)
        transcript = san.sanitized_text

        audio_quality: str
        if (
            request.snr_db is not None and request.snr_db < 5.0
        ) or confidence < STT_MIN_USABLE_CONFIDENCE:
            audio_quality = "UNCLEAR"
        elif (
            request.snr_db is not None and request.snr_db < 15.0
        ) or confidence < STT_MIN_GOOD_CONFIDENCE:
            audio_quality = "NOISY"
        else:
            audio_quality = "GOOD"

        readback_items, ambiguous_spans = extract_readback_items(transcript)
        if ambiguous_spans:
            risk_flags.append("AMBIGUOUS_NUMERIC_INPUT")

        fallback_to_text = audio_quality == "UNCLEAR" or not transcript.strip()
        fallback_reason: str | None = None
        review_handoff = None
        needs_review = san.injection_detected

        if fallback_to_text:
            risk_flags.append("LOW_AUDIO_QUALITY_FALLBACK")
            fallback_reason = (
                "Audio quality is too low for reliable transcription. "
                "Please edit the text form or request FPO assistance."
            )
            needs_review = True
            review_handoff = route_fpo_assist(
                reasons=["UNCLEAR_AUDIO_FALLBACK"],
                evidence_refs=[request.media_ref],
            )

        return STTResponse(
            request_id=request.request_id,
            media_ref=request.media_ref,
            language=request.language,
            model_id=self._settings.sarvam_stt_model_id,
            transcript=transcript,
            confidence=round(confidence, 4),
            audio_quality=audio_quality,  # type: ignore[arg-type]
            readback_items=readback_items,
            ambiguous_spans=ambiguous_spans,
            fallback_to_text=fallback_to_text,
            fallback_reason=fallback_reason,
            risk_flags=list(dict.fromkeys(risk_flags)),
            needs_review=needs_review,
            review_handoff=review_handoff,
        )

    def _deterministic_transcribe(self, request: STTRequest) -> tuple[str, float]:
        transcript = (request.sandbox_transcript_hint or "").strip()
        if request.sandbox_confidence_hint is not None:
            confidence = request.sandbox_confidence_hint
        elif request.snr_db is not None and request.snr_db < 5.0:
            confidence = 0.35
        elif request.snr_db is not None and request.snr_db < 15.0:
            confidence = 0.72
        elif not transcript:
            confidence = 0.0
        else:
            confidence = 0.91
        return transcript, confidence

    async def _call_sarvam_stt_http(self, request: STTRequest) -> tuple[str, float]:
        if not request.audio_base64:
            raise ValueError("audio_base64 is required when SARVAM_ADAPTER_MODE=http.")
        audio_bytes = base64.b64decode(request.audio_base64)
        url = f"{self._settings.sarvam_api_base_url.rstrip('/')}/speech-to-text"
        headers = {"api-subscription-key": self._settings.sarvam_api_key or ""}
        files = {"file": ("audio.ogg", audio_bytes, request.audio_mime_type)}
        data = {
            "model": self._settings.sarvam_stt_model_id,
            "language_code": request.language,
        }
        async with httpx.AsyncClient(timeout=self._settings.sarvam_http_timeout_seconds) as client:
            response = await client.post(url, headers=headers, files=files, data=data)
            response.raise_for_status()
            payload = response.json()
        transcript = str(payload.get("transcript", "")).strip()
        confidence = float(payload.get("confidence", 0.85))
        return transcript, max(0.0, min(1.0, confidence))


class SarvamDocumentAIAdapter:
    """Isolated adapter for Sarvam Document AI OCR (SOIL-01/02/05, SEED-01/02/04/05)."""

    def __init__(self, settings: AIServiceSettings) -> None:
        self._settings = settings

    async def extract_document(self, request: ExtractRequest) -> ExtractResponse:
        if self._settings.sarvam_adapter_mode == "http":
            raw_fields, raw_qrs, raw_text = await self._call_sarvam_doc_ai_http(request)
        else:
            raw_fields, raw_qrs, raw_text = self._deterministic_extract(request)

        risk_flags: list[str] = []
        qr_observations: list[QRCodeObservation] = []

        # Sanitize all QR payloads as untrusted data (KR-11, KR-18)
        for qr_payload in raw_qrs:
            obs, qr_flags = sanitize_qr_payload(qr_payload)
            qr_observations.append(obs)
            risk_flags.extend(qr_flags)

        # Sanitize raw OCR text if present (detect prompt injection hidden in image text)
        if raw_text:
            san_raw = sanitize_untrusted_text(raw_text)
            risk_flags.extend(san_raw.risk_flags)

        blurry = request.blur_score is not None and request.blur_score > OCR_MAX_BLUR_SCORE
        if blurry:
            risk_flags.append("BLURRY_DOCUMENT_IMAGE")

        if request.document_type == "SOIL_CARD":
            return self._finalize_soil_extraction(
                request=request,
                raw_fields=raw_fields,
                qr_observations=qr_observations,
                risk_flags=risk_flags,
                blurry=blurry,
            )
        return self._finalize_seed_extraction(
            request=request,
            raw_fields=raw_fields,
            qr_observations=qr_observations,
            risk_flags=risk_flags,
            blurry=blurry,
        )

    def _finalize_soil_extraction(
        self,
        *,
        request: ExtractRequest,
        raw_fields: list[ExtractedField],
        qr_observations: list[QRCodeObservation],
        risk_flags: list[str],
        blurry: bool,
    ) -> ExtractResponse:
        processed_fields: list[ExtractedField] = []
        slots: list[Slot] = []
        uncertain_fields: list[str] = []
        extra_review_reasons: list[str] = []

        for field in raw_fields:
            san = sanitize_untrusted_text(field.literal or "")
            risk_flags.extend(san.risk_flags)
            literal = san.sanitized_text if field.literal is not None else None

            key_lower = field.key.strip().lower()
            orig_unit = field.original_unit.strip() if field.original_unit else None
            ambiguous = field.ambiguous
            needs_correction = field.needs_correction
            review_reason = field.review_reason
            normalized_value: Decimal | str | None = None
            normalized_unit: str | None = None

            if field.confidence < OCR_MIN_CONFIDENCE or blurry:
                ambiguous = True
                needs_correction = True
                review_reason = review_reason or "LOW_OCR_CONFIDENCE_OR_BLUR"

            if key_lower in _SOIL_NUTRIENT_KEYS and key_lower not in _SOIL_UNITLESS_KEYS:
                if orig_unit is None:
                    # KR-10 / SOIL-02: Missing unit MUST remain unknown and NEVER be normalized
                    ambiguous = True
                    needs_correction = True
                    normalized_value = None
                    normalized_unit = None
                    review_reason = "SOIL_UNIT_UNKNOWN"
                    risk_flags.append("SOIL_UNIT_AMBIGUOUS")
                elif orig_unit.lower() not in _VALID_SOIL_UNITS:
                    # Unrecognized / ambiguous unit -> keep verbatim, never convert
                    ambiguous = True
                    needs_correction = True
                    normalized_value = None
                    normalized_unit = None
                    review_reason = "SOIL_UNIT_UNRECOGNIZED"
                    risk_flags.append("SOIL_UNIT_AMBIGUOUS")
                else:
                    normalized_unit = _VALID_SOIL_UNITS[orig_unit.lower()]
                    dec = _try_decimal(literal or "")
                    if dec is not None and not ambiguous:
                        normalized_value = dec
                    else:
                        ambiguous = True
                        needs_correction = True
                        review_reason = review_reason or "SOIL_VALUE_NON_NUMERIC"
            else:
                # Non-nutrient metadata (plot, crop, ph, lab_name, etc.)
                if literal and not ambiguous:
                    dec = _try_decimal(literal)
                    normalized_value = dec if (key_lower == "ph" and dec is not None) else literal
                    normalized_unit = orig_unit

            # SOIL-03: Check plot/crop mismatch against farmer-declared plot/crop
            if (
                key_lower in {"plot", "plot_ref", "sample_plot"}
                and request.declared_plot_ref
                and literal
                and literal.lower() != request.declared_plot_ref.lower()
            ):
                ambiguous = True
                needs_correction = True
                review_reason = "PLOT_MISMATCH"
                risk_flags.append("SOIL_PLOT_MISMATCH")
                extra_review_reasons.append("SOIL_PLOT_MISMATCH")

            if (
                key_lower in {"crop", "crop_declared"}
                and request.declared_crop
                and literal
                and literal.lower() != request.declared_crop.lower()
            ):
                ambiguous = True
                needs_correction = True
                review_reason = "CROP_MISMATCH"
                risk_flags.append("SOIL_CROP_MISMATCH")
                extra_review_reasons.append("SOIL_CROP_MISMATCH")

            updated = ExtractedField(
                key=field.key,
                literal=literal,
                original_unit=orig_unit,
                normalized_value=normalized_value,
                normalized_unit=normalized_unit,
                confidence=field.confidence,
                region=field.region,
                ambiguous=ambiguous,
                needs_correction=needs_correction,
                review_reason=review_reason,
            )
            processed_fields.append(updated)
            if ambiguous or needs_correction:
                uncertain_fields.append(updated.key)

            slots.append(
                Slot(
                    key=updated.key,
                    literal=updated.literal,
                    normalized=updated.normalized_value,
                    unit=_SLOT_UNIT_MAP.get((updated.normalized_unit or "").lower()),
                    provenance="OCR",
                    needs_confirmation=True,
                    evidence_ref=request.media_ref,
                )
            )

        if not processed_fields:
            soil_state = "FAILED"
            extra_review_reasons.append("NO_SOIL_FIELDS_EXTRACTED")
        elif uncertain_fields or blurry or extra_review_reasons:
            soil_state = "NEEDS_CORRECTION"
        else:
            soil_state = "REVIEW_PENDING"
            extra_review_reasons.append("QUALIFIED_REVIEW_REQUIRED_BEFORE_RECOMMENDATION")

        if any("INJECTION" in f for f in risk_flags):
            extra_review_reasons.append("OCR_PROMPT_INJECTION_DETECTED")

        review_handoff = route_soil_review(
            fields=processed_fields,
            evidence_refs=[request.media_ref],
            extra_reasons=extra_review_reasons,
        )

        return ExtractResponse(
            request_id=request.request_id,
            media_ref=request.media_ref,
            document_type="SOIL_CARD",
            model_id=self._settings.sarvam_doc_ai_model_id,
            fields=processed_fields,
            slots=slots,
            qr_observations=qr_observations,
            soil_state=soil_state,  # type: ignore[arg-type]
            seed_state=None,
            physical_authenticity=None,
            recommendation_dose=None,
            uncertain_fields=list(dict.fromkeys(uncertain_fields)),
            risk_flags=list(dict.fromkeys(risk_flags)),
            needs_review=review_handoff is not None,
            review_handoff=review_handoff,
            evidence_refs=[request.media_ref],
        )

    def _finalize_seed_extraction(
        self,
        *,
        request: ExtractRequest,
        raw_fields: list[ExtractedField],
        qr_observations: list[QRCodeObservation],
        risk_flags: list[str],
        blurry: bool,
    ) -> ExtractResponse:
        processed_fields: list[ExtractedField] = []
        slots: list[Slot] = []
        uncertain_fields: list[str] = []
        extra_review_reasons: list[str] = []

        for field in raw_fields:
            san = sanitize_untrusted_text(field.literal or "")
            risk_flags.extend(san.risk_flags)
            literal = san.sanitized_text if field.literal is not None else None
            key_lower = field.key.strip().lower()

            ambiguous = field.ambiguous
            needs_correction = field.needs_correction
            review_reason = field.review_reason

            if field.confidence < OCR_MIN_CONFIDENCE or blurry:
                ambiguous = True
                needs_correction = True
                review_reason = review_reason or "LOW_OCR_CONFIDENCE_OR_BLUR"

            # SEED-02: Flag ambiguous B/8, O/0, I/1, S/5 glyphs on lot/tag IDs
            # at borderline confidence
            if (
                key_lower in {"lot", "lot_code", "tag_id", "batch_number"}
                and literal
                and field.confidence < _SEED_AMBIGUOUS_CONFIDENCE_THRESHOLD
                and _SEED_CONFUSABLE_CHARS.search(literal)
            ):
                ambiguous = True
                needs_correction = True
                review_reason = "SEED_LOT_GLYPH_AMBIGUITY"
                risk_flags.append("SEED_LOT_AMBIGUOUS_GLYPH")

            normalized_value: Decimal | str | None = None if ambiguous else literal
            updated = ExtractedField(
                key=field.key,
                literal=literal,
                original_unit=field.original_unit,
                normalized_value=normalized_value,
                normalized_unit=field.original_unit if not ambiguous else None,
                confidence=field.confidence,
                region=field.region,
                ambiguous=ambiguous,
                needs_correction=needs_correction,
                review_reason=review_reason,
            )
            processed_fields.append(updated)
            if ambiguous or needs_correction:
                uncertain_fields.append(updated.key)

            slots.append(
                Slot(
                    key=updated.key,
                    literal=updated.literal,
                    normalized=updated.normalized_value,
                    unit=None,
                    provenance="OCR",
                    needs_confirmation=True,
                    evidence_ref=request.media_ref,
                )
            )

        # SEED-03 / SEED-04: Typed lookup state, never "GENUINE"
        if not processed_fields or blurry:
            seed_state = "UNREADABLE"
        elif uncertain_fields:
            seed_state = "REVIEW_PENDING"
        elif request.authorized_registry_mode == "UNAVAILABLE":
            seed_state = "SOURCE_UNAVAILABLE"
        else:
            seed_state = request.authorized_registry_mode

        if any("INJECTION" in f or "QR_URL" in f for f in risk_flags):
            extra_review_reasons.append("QR_OR_OCR_SANITIZED")

        review_handoff = route_seed_review(
            fields=processed_fields,
            seed_state=seed_state,
            evidence_refs=[request.media_ref],
            extra_reasons=extra_review_reasons,
        )

        return ExtractResponse(
            request_id=request.request_id,
            media_ref=request.media_ref,
            document_type="SEED_LABEL",
            model_id=self._settings.sarvam_doc_ai_model_id,
            fields=processed_fields,
            slots=slots,
            qr_observations=qr_observations,
            soil_state=None,
            seed_state=seed_state,  # type: ignore[arg-type]
            physical_authenticity="NOT_ESTABLISHED",
            recommendation_dose=None,
            uncertain_fields=list(dict.fromkeys(uncertain_fields)),
            risk_flags=list(dict.fromkeys(risk_flags)),
            needs_review=review_handoff is not None,
            review_handoff=review_handoff,
            evidence_refs=[request.media_ref],
        )

    def _deterministic_extract(
        self,
        request: ExtractRequest,
    ) -> tuple[list[ExtractedField], list[str], str | None]:
        fields: list[ExtractedField] = []
        if request.sandbox_fields:
            for hint in request.sandbox_fields:
                fields.append(
                    ExtractedField(
                        key=hint.key,
                        literal=hint.literal,
                        original_unit=hint.original_unit,
                        confidence=hint.confidence,
                        region=hint.region,
                    )
                )
        return fields, list(request.sandbox_qr_payloads), request.sandbox_raw_text

    async def _call_sarvam_doc_ai_http(
        self,
        request: ExtractRequest,
    ) -> tuple[list[ExtractedField], list[str], str | None]:
        if not request.document_base64:
            raise ValueError("document_base64 is required when SARVAM_ADAPTER_MODE=http.")
        doc_bytes = base64.b64decode(request.document_base64)
        url = f"{self._settings.sarvam_api_base_url.rstrip('/')}/document-intelligence/extract"
        headers = {"api-subscription-key": self._settings.sarvam_api_key or ""}
        files = {"file": ("document.jpg", doc_bytes, request.document_mime_type)}
        data = {
            "model": self._settings.sarvam_doc_ai_model_id,
            "language_code": request.language,
            "document_type": request.document_type,
        }
        async with httpx.AsyncClient(timeout=self._settings.sarvam_http_timeout_seconds) as client:
            response = await client.post(url, headers=headers, files=files, data=data)
            response.raise_for_status()
            payload = response.json()

        fields: list[ExtractedField] = []
        for item in payload.get("fields", []):
            bbox = item.get("region") or {"page": 1, "x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}
            fields.append(
                ExtractedField(
                    key=str(item.get("key", "unknown")),
                    literal=item.get("literal"),
                    original_unit=item.get("unit"),
                    confidence=float(item.get("confidence", 0.0)),
                    region=BoundingRegion.model_validate(bbox),
                )
            )
        qr_payloads = [str(q) for q in payload.get("qr_payloads", [])]
        raw_text = payload.get("raw_text")
        return fields, qr_payloads, str(raw_text) if raw_text is not None else None
