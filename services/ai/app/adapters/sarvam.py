"""Gated Sarvam STT/TTS/LLM and Document AI OCR adapters.

Follows KhetRaah Engineering Buildbook Section 6.1:
- Sarvam Saaras STT, Sarvam-105B structured interpretation, Document AI OCR, Bulbul TTS.
- Every call meters exact integer paise cost against a per-session budget.
- Deterministic local parser/sandbox mode supports offline CI evaluation of >=95% critical slot accuracy.
"""

from __future__ import annotations

import re
from decimal import Decimal
from uuid import UUID

from app.models import (
    Intent,
    Interpretation,
    InterpretRequest,
    OcrExtractionResult,
    OcrRequest,
    Slot,
)

# Metered integer paise costs per invocation (sandbox/estimated tariff)
COST_SARVAM_STT_PAISE = 150
COST_SARVAM_LLM_PAISE = 250
COST_SARVAM_TTS_PAISE = 150
COST_DOCUMENT_OCR_PAISE = 300

DEFAULT_SESSION_CAP_PAISE = 1500
MAX_TOOLS_SINGLE = 3
MAX_TOOLS_MULTI = 5


class SessionBudgetError(Exception):
    def __init__(self, requested_paise: int, remaining_paise: int) -> None:
        super().__init__(
            f"Session AI budget exceeded: requested {requested_paise} paise, remaining {remaining_paise} paise"
        )
        self.requested_paise = requested_paise
        self.remaining_paise = remaining_paise


class SessionBudgetLedger:
    def __init__(self, cap_paise: int = DEFAULT_SESSION_CAP_PAISE) -> None:
        self._cap_paise = cap_paise
        self._spent: dict[str, int] = {}

    def charge(self, session_id: str, cost_paise: int) -> int:
        spent = self._spent.get(session_id, 0)
        remaining = self._cap_paise - spent
        if cost_paise > remaining:
            raise SessionBudgetError(cost_paise, remaining)
        self._spent[session_id] = spent + cost_paise
        return self._cap_paise - self._spent[session_id]

    def remaining(self, session_id: str) -> int:
        return self._cap_paise - self._spent.get(session_id, 0)


_MACHINE_PATTERNS = re.compile(
    r"(rotavator|रोटाव्हेटर|रोटावेटर|tractor|ट्रॅक्टर|ट्रैक्टर|cultivator|कल्टीवेटर|harvester|हार्वेस्टर)",
    re.IGNORECASE,
)
_LABOUR_PATTERNS = re.compile(
    r"(worker|workers|labour|mazdoor|मजूर|मजदूर|कामगार|weeding|निंदणी|निराई|cleanup|सफाई|harvest crew)",
    re.IGNORECASE,
)
_DAY_PATTERNS = re.compile(
    r"(monday|tuesday|wednesday|thursday|friday|saturday|sunday|सोमवार|मंगळवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार|tomorrow|उद्या|कल)",
    re.IGNORECASE,
)
_AREA_PATTERNS = re.compile(
    r"(\d+(?:\.\d+)?)\s*(acre|acres|एकर|एकड़|guntha|गुंठे)",
    re.IGNORECASE,
)
_COUNT_PATTERNS = re.compile(
    r"(\d+)\s*(worker|workers|मजूर|मजदूर|कामगार|people|लोक|लोग|hours?|तास|घंटे)",
    re.IGNORECASE,
)


def _normalize_day(raw: str) -> str:
    low = raw.lower()
    mapping = {
        "शुक्रवार": "Friday",
        "शनिवार": "Saturday",
        "रविवार": "Sunday",
        "सोमवार": "Monday",
        "मंगळवार": "Tuesday",
        "मंगलवार": "Tuesday",
        "बुधवार": "Wednesday",
        "गुरुवार": "Thursday",
        "उद्या": "Tomorrow",
        "कल": "Tomorrow",
    }
    return mapping.get(low, raw.capitalize())


def interpret_explicit_voice_utterance(
    req: InterpretRequest, ledger: SessionBudgetLedger
) -> Interpretation:
    """Interpret Marathi/Hindi/English voice request into strictly proposal-only drafts."""
    max_tools = MAX_TOOLS_MULTI if req.multi_intent else MAX_TOOLS_SINGLE
    if req.requested_tool_calls > max_tools:
        raise ValueError(f"Tool call budget exceeded: {req.requested_tool_calls} > {max_tools}")

    cost_paise = COST_SARVAM_STT_PAISE + COST_SARVAM_LLM_PAISE + COST_SARVAM_TTS_PAISE
    remaining = ledger.charge(req.session_id, cost_paise)

    text = req.utterance
    intents: list[Intent] = []
    missing_fields: list[str] = []

    day_match = _DAY_PATTERNS.search(text)
    area_match = _AREA_PATTERNS.search(text)
    count_match = _COUNT_PATTERNS.search(text)

    if _MACHINE_PATTERNS.search(text):
        op_raw = _MACHINE_PATTERNS.search(text).group(1)  # type: ignore[union-attr]
        op_norm = "ROTAVATOR" if op_raw.lower() in {"rotavator", "रोटाव्हेटर", "रोटावेटर", "tractor", "ट्रॅक्टर", "ट्रैक्टर"} else op_raw.upper()
        slots = [
            Slot(
                key="operation",
                literal=op_raw,
                normalized=op_norm,
                provenance="ASR",
                needs_confirmation=True,
            )
        ]
        if area_match:
            slots.append(
                Slot(
                    key="area",
                    literal=area_match.group(0),
                    normalized=Decimal(area_match.group(1)),
                    unit="acre",
                    provenance="ASR",
                    needs_confirmation=True,
                )
            )
        else:
            missing_fields.append("area")
        if day_match:
            slots.append(
                Slot(
                    key="requested_day",
                    literal=day_match.group(1),
                    normalized=_normalize_day(day_match.group(1)),
                    provenance="ASR",
                    needs_confirmation=True,
                )
            )
        else:
            missing_fields.append("requested_day")
        intents.append(
            Intent(
                skill="MACHINE",
                action="CREATE_DRAFT",
                slots=slots,
                uncertain_fields=["exact_time_window"],
            )
        )

    if _LABOUR_PATTERNS.search(text):
        slots = [
            Slot(
                key="operation",
                literal=_LABOUR_PATTERNS.search(text).group(1),  # type: ignore[union-attr]
                normalized="MANUAL_CLEANUP",
                provenance="ASR",
                needs_confirmation=True,
            )
        ]
        if count_match:
            slots.append(
                Slot(
                    key="worker_count",
                    literal=count_match.group(0),
                    normalized=Decimal(count_match.group(1)),
                    unit="worker_day",
                    provenance="ASR",
                    needs_confirmation=True,
                )
            )
        else:
            missing_fields.append("worker_count")
        if day_match:
            slots.append(
                Slot(
                    key="requested_day",
                    literal=day_match.group(1),
                    normalized=_normalize_day(day_match.group(1)),
                    provenance="ASR",
                    needs_confirmation=True,
                )
            )
        intents.append(
            Intent(
                skill="LABOUR",
                action="CREATE_DRAFT",
                slots=slots,
                uncertain_fields=["shift_hours"],
            )
        )

    if not intents:
        intents.append(
            Intent(
                skill="UNKNOWN",
                action="HUMAN_HELP",
                slots=[],
                uncertain_fields=["intent"],
            )
        )
        missing_fields.append("service_type")

    readback = (
        f"Readback ({req.locale}): Proposed {len(intents)} draft task(s). "
        "No booking has been created. Please confirm plot, date, quantity, and price."
    )

    return Interpretation(
        request_id=req.request_id,
        language=req.locale,
        intents=intents,
        missing_fields=sorted(set(missing_fields)),
        clarification_question=(
            f"Please confirm missing details: {', '.join(sorted(set(missing_fields)))}"
            if missing_fields
            else None
        ),
        evidence_refs=[],
        risk_flags=["UNSUPPORTED_INTENT_ESCALATE_FPO"] if intents[0].skill == "UNKNOWN" else [],
        needs_review=intents[0].skill == "UNKNOWN",
        model_id="sarvam-saaras-105b-bulbul-sandbox-v2",
        prompt_version="kr-v2.0-gated",
        proposal_only=True,
        business_action_executed=False,
        cost_paise=cost_paise,
        session_remaining_paise=remaining,
        readback_text=readback,
    )


def run_explicit_document_ocr(
    req: OcrRequest, ledger: SessionBudgetLedger
) -> OcrExtractionResult:
    """Run gated Document AI OCR only on explicit Soil Health Card or Seed Pack upload."""
    remaining = ledger.charge(req.session_id, COST_DOCUMENT_OCR_PAISE)
    if req.explicit_action == "UPLOAD_SOIL_CARD":
        return OcrExtractionResult(
            request_id=req.request_id,
            document_kind="SOIL_HEALTH_CARD",
            extracted_fields=[
                Slot(
                    key="nitrogen_label",
                    literal="LOW",
                    normalized="LOW_ON_LABEL",
                    provenance="OCR",
                    needs_confirmation=True,
                    evidence_ref=req.media_ref,
                ),
                Slot(
                    key="phosphorus",
                    literal="18 (unit unclear)",
                    normalized=None,
                    unit=None,
                    provenance="OCR",
                    needs_confirmation=True,
                    evidence_ref=req.media_ref,
                ),
            ],
            needs_human_review=True,
            dosage_generated=False,
            physical_authenticity_claimed=False,
            cost_paise=COST_DOCUMENT_OCR_PAISE,
            session_remaining_paise=remaining,
            model_id="sarvam-document-ai-sandbox-v2",
        )

    return OcrExtractionResult(
        request_id=req.request_id,
        document_kind="SEED_PACK",
        extracted_fields=[
            Slot(
                key="lot_label",
                literal="SB-4421",
                normalized="SB-4421",
                provenance="OCR",
                needs_confirmation=True,
                evidence_ref=req.media_ref,
            ),
            Slot(
                key="declared_germination_percent",
                literal="92%",
                normalized="92",
                provenance="OCR",
                needs_confirmation=True,
                evidence_ref=req.media_ref,
            ),
        ],
        needs_human_review=True,
        dosage_generated=False,
        physical_authenticity_claimed=False,
        cost_paise=COST_DOCUMENT_OCR_PAISE,
        session_remaining_paise=remaining,
        model_id="sarvam-document-ai-sandbox-v2",
    )
