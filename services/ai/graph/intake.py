"""LangGraph intake node: modality normalization, STT/OCR, multi-intent & slot extraction.

Covers CH-01..04 multi-intent voice/text intake, ambiguous unit preservation,
ambiguous quantity readback (e.g. 15/50), unsupported dialect fallback, and
repeated ambiguity escalation.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal

from services.ai.adapters.sarvam import (
    SUPPORTED_STT_LOCALES,
    SarvamAdapter,
    _detect_script_language,
)
from services.ai.models.requests import (
    ActionLiteral,
    Intent,
    InterpretRequest,
    ProvenanceLiteral,
    SkillLiteral,
    Slot,
    UnitLiteral,
)
from services.ai.policy.filters import extract_and_block_qr_urls, sanitize_untrusted_text
from services.ai.prompts.store import PromptStore, get_default_prompt_store

_DAY_MAP: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:friday|fri|shukrawar|shukravar)\b|शुक्रवार[ी]?", re.IGNORECASE), "FRIDAY"),
    (re.compile(r"\b(?:saturday|sat|shaniwar|shanivar)\b|शनिवार[ी]?", re.IGNORECASE), "SATURDAY"),
    (re.compile(r"\b(?:sunday|sun|raviwar|ravivar)\b|रविवार[ी]?", re.IGNORECASE), "SUNDAY"),
    (re.compile(r"\b(?:monday|mon|somwar|somvar)\b|सोमवार[ी]?", re.IGNORECASE), "MONDAY"),
    (
        re.compile(r"\b(?:tuesday|tue|mangalwar|mangalvar)\b|मंगळवार[ी]?|मंगलवार", re.IGNORECASE),
        "TUESDAY",
    ),
    (re.compile(r"\b(?:wednesday|wed|budhwar|budhvar)\b|बुधवार[ी]?", re.IGNORECASE), "WEDNESDAY"),
    (re.compile(r"\b(?:thursday|thu|guruwar|guruvar)\b|गुरुवार[ी]?", re.IGNORECASE), "THURSDAY"),
    (re.compile(r"\b(?:tomorrow|udya|kal)\b|उद्या|कल", re.IGNORECASE), "TOMORROW"),
    (re.compile(r"\b(?:today|aaj)\b|आज", re.IGNORECASE), "TODAY"),
    (re.compile(r"\b(\d{4}-\d{2}-\d{2})\b"), ""),
)

_CANCEL_PATTERN = re.compile(
    r"\b(?:cancel|stop|drop|abort|nako|mat\s+karo|nahi\s+chahiye)\b|रद्द|कैंसल|नको|नहीं\s+चाहिए",
    re.IGNORECASE,
)
_STATUS_PATTERN = re.compile(
    r"\b(?:status|update|track|check\s+status|kya\s+hua|kay\s+zale)\b|स्थिती|स्टेटस|अपडेट",
    re.IGNORECASE,
)
_SUPPORT_PATTERN = re.compile(
    r"\b(?:support|help\s+me|human|agent|operator|fpo\s+help|call\s+me|complaint|dispute)\b|मदत|सपोर्ट|मदद|शिकायत|तक्रार",
    re.IGNORECASE,
)
_MACHINE_PATTERN = re.compile(
    r"\b(?:tractor|rotavator|harvester|plough|plow|thresher|cultivator|machine|machinery|tiller|sprayer)\b|ट्रॅक्टर|ट्रैक्टर|रोटाव्हेटर|रोटावेटर|हार्वेस्टर|मशीन|यंत्र",
    re.IGNORECASE,
)
_LABOUR_PATTERN = re.compile(
    r"\b(?:worker|workers|labour|labor|crew|majur|majdoor|mazdoor|kamgar|helpers?|harvest\s+help|weeding\s+team)\b|मजूर|मजदूर|कामगार|माणसे|लेबर",
    re.IGNORECASE,
)
_SOIL_PATTERN = re.compile(
    r"\b(?:soil|mitti|mati|soil\s+card|soil\s+health|ph\b|phosphorus|nitrogen|potassium|fertilizer|fertiliser|shc)\b|माती|मिट्टी|मृदा|खत|खाद",
    re.IGNORECASE,
)
_SEED_PATTERN = re.compile(
    r"\b(?:seed|seeds|beej|biyane|sathi|seed\s+tag|lot\s+number|seed\s+packet|germination|variety)\b|बियाणे|बीज|बियाणं",
    re.IGNORECASE,
)
_STORAGE_PATTERN = re.compile(
    r"\b(?:warehouse|godown|godam|storage|bhandar|wdra|e-?nwr|cold\s+storage|store\s+grain|deposit\s+wheat)\b|गोदाम|भंडारण|साठवणूक|वेयरहाउस",
    re.IGNORECASE,
)
_FINANCE_PATTERN = re.compile(
    r"\b(?:loan|credit|finance|lender|kfs|pledge\s+loan|karja|karj|interest\s+rate|sanction)\b|कर्ज|लोन|वित्त|बँक\s+कर्ज",
    re.IGNORECASE,
)
_PLAN_PATTERN = re.compile(
    r"\b(?:plan|schedule|season\s+plan|work\s+plan|budget|forecast)\b|योजना|नियोजन|बजेट",
    re.IGNORECASE,
)

_AMBIGUOUS_NUM_PATTERN = re.compile(r"\b(\d+)\s*(?:/|or|या|किंवा)\s*(\d+)\b", re.IGNORECASE)
_WORKER_COUNT_PATTERN = re.compile(
    r"\b(\d+)\s*(?:workers?|labour(?:ers?)?|labor(?:ers?)?|majur|majdoor|mazdoor|people|men|women|लोक|मजूर|मजदूर|कामगार)\b|"
    r"(?:workers?|labour|majur|majdoor|mazdoor|मजूर|मजदूर)\s*[:=-]?\s*(\d+)\b",
    re.IGNORECASE,
)
_AREA_PATTERN = re.compile(
    r"\b(\d+(?:\.\d+)?)\s*(acres?|acre|ekad|ekar|ha|hectares?|hectare|एकर|एकड़|हेक्टर)\b",
    re.IGNORECASE,
)
_QTY_PATTERN = re.compile(
    r"\b(\d+(?:\.\d+)?)\s*(quintals?|quintal|qtl|kg|kilos?|kilograms?|क्विंटल|किलो)\b",
    re.IGNORECASE,
)
_LOT_PATTERN = re.compile(
    r"\b(?:lot|batch|tag)\s*(?:no\.?|number|id)?\s*[:=#-]?\s*([A-Za-z0-9][A-Za-z0-9\-/]{2,20})\b",
    re.IGNORECASE,
)
_PHOSPHORUS_PATTERN = re.compile(
    r"\b(?:phosphorus|P)\s*[:=]\s*(\d+(?:\.\d+)?)\s*(kg/ha|ppm|mg/kg|%)?",
    re.IGNORECASE,
)


@dataclass
class IntakeResult:
    """Normalized intake output passed to the LangGraph skill/retrieval nodes."""

    normalized_text: str
    language: str
    provenance: ProvenanceLiteral
    intents: list[Intent] = field(default_factory=list)
    missing_fields: list[str] = field(default_factory=list)
    risk_flags: list[str] = field(default_factory=list)
    escalate_to_human: bool = False
    model_id: str = "sarvam-105b"
    prompt_version: str = "v1.0.0"
    stt_fallback_reason: str | None = None


def _extract_day_in_window(segment: str) -> tuple[str | None, str | None]:
    for pat, canonical in _DAY_MAP:
        m = pat.search(segment)
        if m:
            lit = m.group(0)
            norm = canonical if canonical else m.group(1)
            return lit, norm
    return None, None


def _normalize_unit(raw_unit: str) -> UnitLiteral | None:
    u = raw_unit.lower().strip()
    if u in {"acre", "acres", "ekad", "ekar", "एकर", "एकड़"}:
        return "acre"
    if u in {"ha", "hectare", "hectares", "हेक्टर"}:
        return "ha"
    if u in {"quintal", "quintals", "qtl", "क्विंटल"}:
        return "quintal"
    if u in {"kg", "kilo", "kilos", "kilogram", "kilograms", "किलो"}:
        return "kg"
    return None


def _split_clauses(text: str) -> list[str]:
    parts = re.split(r"\b(?:and|ani|aur|also|plus)\b|आणि|और|,|;", text, flags=re.IGNORECASE)
    return [p.strip() for p in parts if p.strip()]


def _extract_machine_operation(segment: str) -> tuple[str | None, str | None]:
    ops: tuple[tuple[re.Pattern[str], str], ...] = (
        (re.compile(r"rotavator|रोटाव्हेटर|रोटावेटर", re.IGNORECASE), "ROTAVATOR"),
        (re.compile(r"harvester|हार्वेस्टर", re.IGNORECASE), "HARVESTER"),
        (re.compile(r"plough|plow", re.IGNORECASE), "PLOUGH"),
        (re.compile(r"thresher", re.IGNORECASE), "THRESHER"),
        (re.compile(r"cultivator|tiller", re.IGNORECASE), "CULTIVATOR"),
        (re.compile(r"sprayer", re.IGNORECASE), "SPRAYER"),
        (re.compile(r"tractor|ट्रॅक्टर|ट्रैक्टर", re.IGNORECASE), "TRACTOR"),
    )
    for pat, norm in ops:
        m = pat.search(segment)
        if m:
            return m.group(0), norm
    return None, None


def _base_action(text: str, skill: SkillLiteral) -> ActionLiteral:
    if skill == "SUPPORT":
        return "HUMAN_HELP"
    if _CANCEL_PATTERN.search(text):
        return "REQUEST_CANCEL"
    if _STATUS_PATTERN.search(text):
        return "READ_STATUS"
    if skill in {"LABOUR", "MACHINE", "PLAN"}:
        return "CREATE_DRAFT"
    return "INQUIRE"


async def run_intake_node(
    request: InterpretRequest,
    *,
    sarvam: SarvamAdapter,
    prompt_store: PromptStore | None = None,
) -> IntakeResult:
    """Normalize modality/language, run STT/OCR, sanitize untrusted data, and extract intents."""
    store = prompt_store or get_default_prompt_store()
    prompt = store.get("intake_supervisor")

    risk_flags: list[str] = []
    provenance: ProvenanceLiteral = "USER_TEXT"
    raw_text = request.text or ""
    detected_lang = request.language_hint or "en-IN"
    stt_fallback_reason: str | None = None
    escalate_to_human = False

    # 1. Voice / Media modality normalization
    for media in request.media_refs:
        if media.scan_status != "CLEAN":
            risk_flags.append("MEDIA_NOT_CLEAN")
            continue
        if media.qr_payload:
            cleaned_qr, blocked_urls, qr_flags = extract_and_block_qr_urls(media.qr_payload)
            risk_flags.extend(qr_flags)
            if blocked_urls:
                risk_flags.append("QR_URL_BLOCKED")
            if cleaned_qr:
                raw_text = f"{raw_text} {cleaned_qr}".strip()

        if request.modality == "VOICE" or media.purpose == "VOICE_NOTE":
            provenance = "ASR"
            stt = await sarvam.transcribe_audio(
                media_id=media.media_id,
                language_hint=request.language_hint,
                audio_duration_seconds=media.audio_duration_seconds,
                transcript_override=media.transcript_override or request.text,
            )
            if stt.transcript:
                raw_text = stt.transcript
            detected_lang = stt.detected_language
            if stt.fallback_triggered:
                stt_fallback_reason = stt.fallback_reason
                risk_flags.append(f"STT_FALLBACK:{stt.fallback_reason}")
                if stt.fallback_reason in {"UNSUPPORTED_DIALECT", "AUDIO_BUDGET_EXCEEDED"}:
                    escalate_to_human = True
        elif request.modality in {"IMAGE", "PDF"} or media.purpose in {
            "SOIL_CARD",
            "SEED_PACKET",
            "WAREHOUSE_DOC",
        }:
            provenance = "OCR"
            ocr = await sarvam.extract_document_ocr(
                media_id=media.media_id,
                blur_score=media.blur_score,
                ocr_text_override=media.ocr_text_override,
            )
            if ocr.blur_detected:
                risk_flags.append("BLURRY_DOCUMENT")
            if ocr.raw_text:
                raw_text = f"{raw_text} {ocr.raw_text}".strip()

    # Check unsupported dialect hint even for text modality
    if request.language_hint and request.language_hint not in SUPPORTED_STT_LOCALES:
        detected_lang = request.language_hint
        risk_flags.append("UNSUPPORTED_DIALECT")
        escalate_to_human = True
    elif raw_text:
        detected_lang = _detect_script_language(raw_text, request.language_hint)

    # 2. Sanitize untrusted user/OCR/QR text (neutralize injections & URLs)
    sanitized_text, sanitize_flags = sanitize_untrusted_text(raw_text)
    risk_flags.extend(sanitize_flags)

    # Record structured-interpret adapter invocation (pinned Sarvam-105B)
    llm_meta = await sarvam.structured_interpret(
        system_prompt=prompt.template,
        user_text=sanitized_text,
        language=detected_lang,
    )
    model_id = str(llm_meta.get("model_id", sarvam.config.chat_model))

    # 3. Repeated ambiguity -> escalate to human help (Buildbook 6.1)
    if request.ambiguity_turns >= 2:
        escalate_to_human = True
        risk_flags.append("REPEATED_AMBIGUITY_ESCALATION")
        return IntakeResult(
            normalized_text=sanitized_text,
            language=detected_lang,
            provenance=provenance,
            intents=[
                Intent(
                    skill="SUPPORT",
                    action="HUMAN_HELP",
                    slots=[],
                    uncertain_fields=["repeated_ambiguity"],
                )
            ],
            missing_fields=[],
            risk_flags=sorted(set(risk_flags)),
            escalate_to_human=True,
            model_id=model_id,
            prompt_version=prompt.version,
            stt_fallback_reason=stt_fallback_reason,
        )

    # 4. Unsupported dialect -> safe human/text fallback
    if escalate_to_human and "UNSUPPORTED_DIALECT" in risk_flags:
        return IntakeResult(
            normalized_text=sanitized_text,
            language=detected_lang,
            provenance=provenance,
            intents=[
                Intent(
                    skill="SUPPORT",
                    action="HUMAN_HELP",
                    slots=[],
                    uncertain_fields=["dialect"],
                )
            ],
            missing_fields=[],
            risk_flags=sorted(set(risk_flags)),
            escalate_to_human=True,
            model_id=model_id,
            prompt_version=prompt.version,
            stt_fallback_reason=stt_fallback_reason,
        )

    # 5. Multi-intent & slot extraction
    clauses = _split_clauses(sanitized_text) or [sanitized_text]
    intents: list[Intent] = []
    missing_fields: list[str] = []

    has_machine = bool(_MACHINE_PATTERN.search(sanitized_text))
    has_labour = bool(_LABOUR_PATTERN.search(sanitized_text))
    has_soil = bool(_SOIL_PATTERN.search(sanitized_text))
    has_seed = bool(_SEED_PATTERN.search(sanitized_text))
    has_storage = bool(_STORAGE_PATTERN.search(sanitized_text))
    has_finance = bool(_FINANCE_PATTERN.search(sanitized_text))
    has_support = bool(_SUPPORT_PATTERN.search(sanitized_text))
    has_plan = bool(_PLAN_PATTERN.search(sanitized_text)) and not (
        has_machine or has_labour or has_soil or has_seed or has_storage or has_finance
    )

    ambiguous_num = _AMBIGUOUS_NUM_PATTERN.search(sanitized_text)

    # Shared area slot if mentioned
    area_m = _AREA_PATTERN.search(sanitized_text)
    area_slot: Slot | None = None
    if area_m:
        area_unit = _normalize_unit(area_m.group(2))
        area_slot = Slot(
            key="area",
            literal=area_m.group(0),
            normalized=Decimal(area_m.group(1)) if area_unit else None,
            unit=area_unit,
            provenance=provenance,
            needs_confirmation=True,
            evidence_ref=None,
        )

    def _clause_for(pattern: re.Pattern[str]) -> str:
        for c in clauses:
            if pattern.search(c):
                return c
        return sanitized_text

    if has_machine:
        seg = _clause_for(_MACHINE_PATTERN)
        slots: list[Slot] = []
        uncertain: list[str] = []
        op_lit, op_norm = _extract_machine_operation(seg)
        if op_norm:
            slots.append(
                Slot(
                    key="operation",
                    literal=op_lit,
                    normalized=op_norm,
                    unit="job",
                    provenance=provenance,
                    needs_confirmation=True,
                    evidence_ref=None,
                )
            )
        day_lit, day_norm = _extract_day_in_window(seg)
        if not day_norm:
            day_lit, day_norm = _extract_day_in_window(sanitized_text)
        if day_norm:
            slots.append(
                Slot(
                    key="date",
                    literal=day_lit,
                    normalized=day_norm,
                    unit=None,
                    provenance=provenance,
                    needs_confirmation=True,
                    evidence_ref=None,
                )
            )
        else:
            missing_fields.append("machine.date")
        if area_slot is not None:
            slots.append(area_slot)
        if ambiguous_num:
            uncertain.append("quantity")
            risk_flags.append("AMBIGUOUS_QUANTITY_READBACK_REQUIRED")
        intents.append(
            Intent(
                skill="MACHINE",
                action=_base_action(seg, "MACHINE"),
                slots=slots,
                uncertain_fields=uncertain,
            )
        )

    if has_labour:
        seg = _clause_for(_LABOUR_PATTERN)
        slots = []
        uncertain = []
        day_lit, day_norm = _extract_day_in_window(seg)
        if not day_norm:
            day_lit, day_norm = _extract_day_in_window(sanitized_text)
        if day_norm:
            slots.append(
                Slot(
                    key="date",
                    literal=day_lit,
                    normalized=day_norm,
                    unit=None,
                    provenance=provenance,
                    needs_confirmation=True,
                    evidence_ref=None,
                )
            )
        else:
            missing_fields.append("labour.date")

        wc_m = _WORKER_COUNT_PATTERN.search(seg) or _WORKER_COUNT_PATTERN.search(sanitized_text)
        if ambiguous_num and _LABOUR_PATTERN.search(seg):
            uncertain.append("worker_count")
            missing_fields.append("worker_count")
            risk_flags.append("AMBIGUOUS_QUANTITY_READBACK_REQUIRED")
            slots.append(
                Slot(
                    key="worker_count",
                    literal=ambiguous_num.group(0),
                    normalized=None,
                    unit="worker_day",
                    provenance=provenance,
                    needs_confirmation=True,
                    evidence_ref=None,
                )
            )
        elif wc_m:
            raw_num = wc_m.group(1) or wc_m.group(2)
            slots.append(
                Slot(
                    key="worker_count",
                    literal=wc_m.group(0),
                    normalized=Decimal(raw_num),
                    unit="worker_day",
                    provenance=provenance,
                    needs_confirmation=True,
                    evidence_ref=None,
                )
            )
        else:
            missing_fields.append("worker_count")

        if area_slot is not None:
            slots.append(area_slot)
        intents.append(
            Intent(
                skill="LABOUR",
                action=_base_action(seg, "LABOUR"),
                slots=slots,
                uncertain_fields=uncertain,
            )
        )

    if has_soil:
        slots = []
        uncertain = []
        p_m = _PHOSPHORUS_PATTERN.search(sanitized_text)
        if p_m:
            p_val = p_m.group(1)
            p_unit = p_m.group(2)
            if p_unit is None:
                uncertain.append("phosphorus_unit")
                missing_fields.append("phosphorus_unit")
                risk_flags.append("MISSING_UNIT_PHOSPHORUS")
            slots.append(
                Slot(
                    key="phosphorus",
                    literal=p_val,
                    normalized=None if p_unit is None else Decimal(p_val),
                    unit=None,  # kg/ha or ppm are not in Slot UnitLiteral; kept null until validated
                    provenance=provenance,
                    needs_confirmation=True,
                    evidence_ref=None,
                )
            )
        if "BLURRY_DOCUMENT" in risk_flags:
            uncertain.append("soil_card_clarity")
        intents.append(
            Intent(
                skill="SOIL",
                action=_base_action(sanitized_text, "SOIL"),
                slots=slots,
                uncertain_fields=uncertain,
            )
        )

    if has_seed:
        slots = []
        uncertain = []
        lot_m = _LOT_PATTERN.search(sanitized_text)
        if lot_m:
            lot_lit = lot_m.group(1)
            slots.append(
                Slot(
                    key="lot_number",
                    literal=lot_lit,
                    normalized=lot_lit.upper(),
                    unit=None,
                    provenance=provenance,
                    needs_confirmation=True,
                    evidence_ref=None,
                )
            )
        else:
            missing_fields.append("lot_number")
        intents.append(
            Intent(
                skill="SEED",
                action=_base_action(sanitized_text, "SEED"),
                slots=slots,
                uncertain_fields=uncertain,
            )
        )

    if has_storage:
        slots = []
        qty_m = _QTY_PATTERN.search(sanitized_text)
        if qty_m:
            q_unit = _normalize_unit(qty_m.group(2))
            slots.append(
                Slot(
                    key="quantity",
                    literal=qty_m.group(0),
                    normalized=Decimal(qty_m.group(1)) if q_unit else None,
                    unit=q_unit,
                    provenance=provenance,
                    needs_confirmation=True,
                    evidence_ref=None,
                )
            )
        else:
            missing_fields.append("quantity")
        intents.append(
            Intent(
                skill="STORAGE",
                action=_base_action(sanitized_text, "STORAGE"),
                slots=slots,
                uncertain_fields=[],
            )
        )

    if has_finance:
        intents.append(
            Intent(
                skill="FINANCE",
                action=_base_action(sanitized_text, "FINANCE"),
                slots=[],
                uncertain_fields=[],
            )
        )

    if has_plan:
        intents.append(
            Intent(
                skill="PLAN",
                action=_base_action(sanitized_text, "PLAN"),
                slots=[area_slot] if area_slot else [],
                uncertain_fields=[],
            )
        )

    if has_support and not intents:
        escalate_to_human = True
        intents.append(
            Intent(
                skill="SUPPORT",
                action="HUMAN_HELP",
                slots=[],
                uncertain_fields=[],
            )
        )

    if not intents:
        # Unknown intent or pure adversarial prompt without valid farm task
        if "PROMPT_INJECTION_DETECTED" in risk_flags:
            escalate_to_human = True
        intents.append(
            Intent(
                skill="UNKNOWN",
                action="CLARIFY" if not escalate_to_human else "HUMAN_HELP",
                slots=[],
                uncertain_fields=["intent"],
            )
        )

    return IntakeResult(
        normalized_text=sanitized_text,
        language=detected_lang,
        provenance=provenance,
        intents=intents,
        missing_fields=sorted(set(missing_fields)),
        risk_flags=sorted(set(risk_flags)),
        escalate_to_human=escalate_to_human,
        model_id=model_id,
        prompt_version=prompt.version,
        stt_fallback_reason=stt_fallback_reason,
    )
