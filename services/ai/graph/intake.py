"""Deterministic guided form and template intake router (Phase 1).

Maps guided PWA and Telegram actions (category selection + form fields + optional
voice transcript) into strict Buildbook Section 6.2 `Interpretation` proposals
with `proposal_only=True` and zero open-ended LLM tool loops.
"""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

from adapters.sarvam import SUPPORTED_STT_LOCALES, extract_readback_items
from config.flags import ResolvedFeatureFlags
from models.requests import (
    Intent,
    IntentAction,
    Interpretation,
    InterpretRequest,
    SkillKind,
    Slot,
    SlotUnit,
)
from policy.filters import enforce_interpretation_policy, sanitize_untrusted_text

DETERMINISTIC_MODEL_ID = "khetraah-deterministic-intake-v1"
PROMPT_VERSION = "phase1-template-2026-12-26"

# Required slots per guided skill before Rust can transition DRAFT -> READY_TO_SEARCH
_REQUIRED_SLOTS_BY_SKILL: dict[SkillKind, tuple[str, ...]] = {
    "MACHINE": ("operation", "plot_ref", "area", "requested_date"),
    "LABOUR": ("operation", "requested_date", "worker_count"),
    "SOIL": ("media", "crop"),
    "SEED": ("media", "lot_code"),
    "STORAGE": ("crop", "quantity", "requested_date"),
    "FINANCE": ("receipt_ref",),
    "PLAN": ("plot_ref",),
    "SUPPORT": (),
    "UNKNOWN": (),
}

# Critical slots that MUST require confirmation unless provenance == USER_CONFIRMED
_CRITICAL_SLOTS = frozenset(
    {
        "requested_date",
        "window_local",
        "area",
        "quantity",
        "worker_count",
        "duration",
        "amount",
        "plot_ref",
        "lot_code",
    }
)

# Deterministic keyword hints (English, Hindi, Marathi) used ONLY for guided/single-skill fallback
_SKILL_KEYWORDS: dict[SkillKind, tuple[str, ...]] = {
    "MACHINE": (
        "tractor",
        "rotavator",
        "harvester",
        "plough",
        "plow",
        "cultivator",
        "machine",
        "ट्रैक्टर",
        "ट्रॅक्टर",
        "रोटावेटर",
        "रोटाव्हेटर",
        "मशीन",
        "यंत्र",
    ),
    "LABOUR": (
        "labour",
        "labor",
        "worker",
        "workers",
        "crew",
        "harvest help",
        "weeding",
        "cleanup",
        "मजदूर",
        "मजूर",
        "कामगार",
        "माणसे",
    ),
    "SOIL": (
        "soil",
        "soil card",
        "mitti",
        "मिट्टी",
        "माती",
        "माती परीक्षण",
        "npk",
        "phosphorus",
        "nitrogen",
    ),
    "SEED": (
        "seed",
        "beej",
        "packet",
        "lot",
        "बीज",
        "बियाणे",
        "बियाणं",
        "पॅकेट",
    ),
    "STORAGE": (
        "warehouse",
        "storage",
        "bhandar",
        "godown",
        "गोदाम",
        "साठवण",
        "भंडार",
        "receipt",
    ),
    "FINANCE": (
        "loan",
        "credit",
        "finance",
        "lender",
        "कर्ज",
        "ऋण",
        "लोन",
    ),
    "SUPPORT": (
        "help",
        "support",
        "complaint",
        "dispute",
        "मदत",
        "मदद",
        "तक्रार",
        "शिकायत",
    ),
}

_OPERATION_KEYWORDS: dict[str, str] = {
    "rotavator": "ROTAVATOR",
    "रोटावेटर": "ROTAVATOR",
    "रोटाव्हेटर": "ROTAVATOR",
    "tractor": "TRACTOR_WORK",
    "ट्रैक्टर": "TRACTOR_WORK",
    "ट्रॅक्टर": "TRACTOR_WORK",
    "harvester": "HARVESTING",
    "plough": "PLOUGHING",
    "plow": "PLOUGHING",
    "cleanup": "MANUAL_CLEANUP",
    "weeding": "WEEDING",
    "harvest": "HARVEST_LABOUR",
    "soil": "READ_CARD",
    "माती": "READ_CARD",
    "मिट्टी": "READ_CARD",
    "seed": "VERIFY_SEED",
    "बियाणे": "VERIFY_SEED",
    "बीज": "VERIFY_SEED",
}

_CANCEL_KEYWORDS = (
    "cancel",
    "रद्द",
    "कॅन्सल",
    "बंद करा",
    "रद करो",
)

_CROP_KEYWORDS: dict[str, str] = {
    "wheat": "WHEAT",
    "गहू": "WHEAT",
    "गेहूं": "WHEAT",
    "soybean": "SOYBEAN",
    "सोयाबीन": "SOYBEAN",
    "cotton": "COTTON",
    "कापूस": "COTTON",
    "कपास": "COTTON",
    "onion": "ONION",
    "कांदा": "ONION",
    "प्याज": "ONION",
    "sugarcane": "SUGARCANE",
    "ऊस": "SUGARCANE",
    "गन्ना": "SUGARCANE",
    "rice": "RICE",
    "paddy": "RICE",
    "भात": "RICE",
    "धान": "RICE",
}

_PLOT_PATTERN = re.compile(
    r"(?i)\b(east\s+field|west\s+field|north\s+field|south\s+field|plot[_\s-]?[a-z0-9_-]+|"
    r"पूर्व\s*शेत|पश्चिम\s*शेत|पूर्वी\s*खेत|पश्चिमी\s*खेत)\b"
)
_LOT_PATTERN = re.compile(r"\b([A-Z]{2,4}[-/ ]?\d{3,8})\b")

_CLARIFY_TEMPLATES: dict[str, dict[str, str]] = {
    "en-IN": {
        "missing": "Please confirm or provide these details to prepare your draft: {fields}.",
        "ambiguous": "Some numbers were unclear ({fields}). Please confirm the exact values.",
        "unsupported_locale": (
            "Voice/text automation is not enabled for locale '{lang}'. "
            "Please use the guided form or request FPO assistance."
        ),
        "multi_intent_blocked": (
            "Your message mentions multiple services ({skills}). "
            "In Phase 1, please select one category at a time in the guided form."
        ),
        "unknown": (
            "Please select a service category "
            "(Machinery, Labour, Soil, Seed, Storage, or Support)."
        ),
    },
    "hi-IN": {
        "missing": "अपना ड्राफ्ट तैयार करने के लिए कृपया ये विवरण दें या पुष्टि करें: {fields}।",
        "ambiguous": "कुछ संख्याएँ स्पष्ट नहीं हैं ({fields})। कृपया सही संख्या की पुष्टि करें।",
        "unsupported_locale": (
            "'{lang}' भाषा के लिए स्वचालित सहायता उपलब्ध नहीं है। "
            "कृपया गाइडेड फ़ॉर्म का उपयोग करें या FPO सहायता लें।"
        ),
        "multi_intent_blocked": (
            "आपके संदेश में एक से अधिक सेवाएँ ({skills}) हैं। कृपया एक समय में एक ही सेवा श्रेणी चुनें।"
        ),
        "unknown": "कृपया एक सेवा श्रेणी चुनें (मशीन, मजदूर, मिट्टी, बीज, भंडारण या सहायता)।",
    },
    "mr-IN": {
        "missing": "तुमचा ड्राफ्ट तयार करण्यासाठी कृपया हे तपशील द्या किंवा पुष्टी करा: {fields}.",
        "ambiguous": "काही आकडे अस्पष्ट आहेत ({fields}). कृपया अचूक आकड्यांची पुष्टी करा.",
        "unsupported_locale": (
            "'{lang}' भाषेसाठी स्वयंचलित सुविधा उपलब्ध नाही. कृपया मार्गदर्शित फॉर्म वापरा किंवा FPO मदत घ्या."
        ),
        "multi_intent_blocked": (
            "तुमच्या संदेशात एकापेक्षा जास्त सेवा ({skills}) आहेत. कृपया एका वेळी एकच सेवा श्रेणी निवडा."
        ),
        "unknown": "कृपया सेवा श्रेणी निवडा (यंत्र, मजूर, माती, बियाणे, साठवण किंवा मदत).",
    },
}


def _try_decimal(value: str | None) -> Decimal | None:
    if value is None:
        return None
    try:
        return Decimal(value.replace(",", "").strip())
    except InvalidOperation:
        return None


def _template_locale(language: str) -> str:
    return language if language in _CLARIFY_TEMPLATES else "en-IN"


def _detect_skills_from_text(text: str) -> list[SkillKind]:
    lowered = text.lower()
    matched: list[SkillKind] = []
    for skill, keywords in _SKILL_KEYWORDS.items():
        if any(kw in lowered for kw in keywords):
            matched.append(skill)
    return matched


def _infer_operation(text: str, skill: SkillKind) -> str | None:
    lowered = text.lower()
    for kw, op in _OPERATION_KEYWORDS.items():
        if kw in lowered:
            return op
    if skill == "SOIL":
        return "READ_CARD"
    if skill == "SEED":
        return "VERIFY_SEED"
    return None


def _infer_crop(text: str) -> str | None:
    lowered = text.lower()
    for kw, crop in _CROP_KEYWORDS.items():
        if kw in lowered:
            return crop
    return None


def route_guided_intake(
    request: InterpretRequest,
    flags: ResolvedFeatureFlags,
) -> Interpretation:
    """Deterministically map a guided PWA/Telegram request into a typed Interpretation."""
    risk_flags: list[str] = []
    needs_review = False

    # 1. Unsupported locale fallback (Constraint 6 / CH-02)
    if request.language not in SUPPORTED_STT_LOCALES:
        risk_flags.append("UNSUPPORTED_LOCALE")
        interp = Interpretation(
            request_id=request.request_id,
            language=request.language,
            intents=[
                Intent(
                    skill=request.selected_skill or "SUPPORT",
                    action="HUMAN_HELP",
                    slots=[],
                    uncertain_fields=[],
                )
            ],
            missing_fields=[],
            clarification_question=_CLARIFY_TEMPLATES["en-IN"]["unsupported_locale"].format(
                lang=request.language
            ),
            evidence_refs=[],
            risk_flags=risk_flags,
            needs_review=True,
            model_id=DETERMINISTIC_MODEL_ID,
            prompt_version=PROMPT_VERSION,
        )
        return enforce_interpretation_policy(
            interp,
            allowed_evidence_refs=request.allowed_evidence_refs or request.attachment_refs,
        )

    # 2. Sanitize untrusted text / ASR transcript (KR-18)
    raw_text = request.text or ""
    san = sanitize_untrusted_text(raw_text)
    clean_text = san.sanitized_text
    risk_flags.extend(san.risk_flags)
    if san.injection_detected:
        needs_review = True

    # 3. Low-confidence ASR triggers deterministic text/human fallback
    if (
        request.transcript_provenance == "ASR"
        and request.transcript_confidence is not None
        and request.transcript_confidence < 0.55
    ):
        risk_flags.append("LOW_AUDIO_QUALITY_FALLBACK")
        needs_review = True

    loc = _template_locale(request.language)

    # 4. Determine skill: guided selected_skill takes precedence;
    # free-form multi-intent stays blocked in Phase 1
    detected_skills = _detect_skills_from_text(clean_text) if clean_text else []
    if request.selected_skill is not None:
        skill: SkillKind = request.selected_skill
    elif len(detected_skills) > 1 and not flags.effective.enable_freeform_multi_intent:
        risk_flags.append("PHASE2_MULTI_INTENT_DISABLED")
        interp = Interpretation(
            request_id=request.request_id,
            language=request.language,
            intents=[
                Intent(
                    skill="UNKNOWN",
                    action="CLARIFY",
                    slots=[],
                    uncertain_fields=[],
                )
            ],
            missing_fields=["selected_skill"],
            clarification_question=_CLARIFY_TEMPLATES[loc]["multi_intent_blocked"].format(
                skills=", ".join(detected_skills)
            ),
            evidence_refs=[],
            risk_flags=list(dict.fromkeys(risk_flags)),
            needs_review=needs_review,
            model_id=DETERMINISTIC_MODEL_ID,
            prompt_version=PROMPT_VERSION,
        )
        return enforce_interpretation_policy(
            interp,
            allowed_evidence_refs=request.allowed_evidence_refs or request.attachment_refs,
        )
    elif len(detected_skills) == 1:
        skill = detected_skills[0]
    else:
        skill = "UNKNOWN"

    # 5. Extract structured slots deterministically from form fields and/or transcript
    slots: list[Slot] = []
    uncertain_fields: list[str] = []
    seen_keys: set[str] = set()
    confirmed_set = set(request.form_fields.user_confirmed_fields) if request.form_fields else set()

    def _add_slot(
        key: str,
        literal: str | None,
        normalized: Decimal | str | None,
        unit: SlotUnit | None,
        provenance: str,
        evidence_ref: str | None = None,
        force_confirm: bool = False,
    ) -> None:
        if key in seen_keys:
            return
        seen_keys.add(key)
        is_confirmed = key in confirmed_set and not force_confirm
        prov = "USER_CONFIRMED" if is_confirmed else provenance
        needs_conf = force_confirm or (key in _CRITICAL_SLOTS and prov != "USER_CONFIRMED")
        slots.append(
            Slot(
                key=key,
                literal=literal,
                normalized=normalized,
                unit=unit,
                provenance=prov,  # type: ignore[arg-type]
                needs_confirmation=needs_conf,
                evidence_ref=evidence_ref,
            )
        )

    # 5a. Guided form fields (highest precedence)
    if request.form_fields is not None:
        ff = request.form_fields
        if ff.operation:
            _add_slot("operation", ff.operation, ff.operation.upper(), None, "USER_TEXT")
        if ff.plot_ref:
            _add_slot("plot_ref", ff.plot_ref, ff.plot_ref, None, "USER_TEXT")
        if ff.crop:
            _add_slot("crop", ff.crop, ff.crop.upper(), None, "USER_TEXT")
        if ff.requested_date:
            _add_slot("requested_date", ff.requested_date, ff.requested_date, None, "USER_TEXT")
        if ff.window_local:
            _add_slot("window_local", ff.window_local, ff.window_local, None, "USER_TEXT")
        if ff.area_value:
            dec = _try_decimal(ff.area_value)
            _add_slot(
                "area",
                ff.area_value,
                dec,
                ff.area_unit,
                "USER_TEXT",
                force_confirm=dec is None,
            )
            if dec is None:
                uncertain_fields.append("area")
        if ff.duration_hours:
            dec = _try_decimal(ff.duration_hours)
            _add_slot(
                "duration",
                ff.duration_hours,
                dec,
                "hour",
                "USER_TEXT",
                force_confirm=dec is None,
            )
            if dec is None:
                uncertain_fields.append("duration")
        if ff.worker_count:
            dec = _try_decimal(ff.worker_count)
            _add_slot(
                "worker_count",
                ff.worker_count,
                dec,
                "worker_day",
                "USER_TEXT",
                force_confirm=dec is None,
            )
            if dec is None:
                uncertain_fields.append("worker_count")
        if ff.quantity_value:
            dec = _try_decimal(ff.quantity_value)
            _add_slot(
                "quantity",
                ff.quantity_value,
                dec,
                ff.quantity_unit,
                "USER_TEXT",
                force_confirm=dec is None,
            )
            if dec is None:
                uncertain_fields.append("quantity")
        if ff.amount_inr:
            dec = _try_decimal(ff.amount_inr)
            _add_slot(
                "amount",
                ff.amount_inr,
                dec,
                None,
                "USER_TEXT",
                force_confirm=dec is None,
            )
            if dec is None:
                uncertain_fields.append("amount")
        if ff.lot_code:
            _add_slot("lot_code", ff.lot_code, ff.lot_code.upper(), None, "USER_TEXT")

    # 5b. Media attachments
    if request.attachment_refs:
        _add_slot(
            "media",
            request.attachment_refs[0],
            request.attachment_refs[0],
            None,
            "SOURCE",
            evidence_ref=request.attachment_refs[0],
        )

    # 5c. Deterministic text/ASR slot extraction
    if clean_text:
        prov = request.transcript_provenance
        inferred_op = _infer_operation(clean_text, skill)
        if inferred_op:
            _add_slot("operation", inferred_op, inferred_op, None, prov)

        inferred_crop = _infer_crop(clean_text)
        if inferred_crop:
            _add_slot("crop", inferred_crop, inferred_crop, None, prov)

        plot_match = _PLOT_PATTERN.search(clean_text)
        if plot_match:
            plot_val = plot_match.group(1).strip()
            _add_slot("plot_ref", plot_val, plot_val, None, prov)

        lot_match = _LOT_PATTERN.search(clean_text)
        if lot_match and skill == "SEED":
            lot_val = lot_match.group(1).strip()
            _add_slot("lot_code", lot_val, lot_val, None, prov)

        readback_items, ambiguous_spans = extract_readback_items(clean_text)
        if ambiguous_spans:
            risk_flags.append("AMBIGUOUS_NUMERIC_INPUT")
            uncertain_fields.append("ambiguous_number")
            _add_slot(
                "ambiguous_number",
                ambiguous_spans[0],
                None,
                None,
                prov,
                force_confirm=True,
            )

        for item in readback_items:
            if item.ambiguous:
                continue
            if item.field == "date":
                _add_slot("requested_date", item.literal, item.normalized, None, prov)
            elif item.field == "duration":
                _add_slot("duration", item.literal, item.normalized, "hour", prov)
            elif item.field == "count":
                _add_slot("worker_count", item.literal, item.normalized, "worker_day", prov)
            elif item.field == "amount":
                _add_slot("amount", item.literal, item.normalized, None, prov)
            elif item.field == "quantity":
                slot_key = "area" if item.unit in {"acre", "ha"} else "quantity"
                slot_unit: SlotUnit | None = (
                    item.unit  # type: ignore[assignment]
                    if item.unit in {"acre", "ha", "kg", "quintal", "worker_day", "hour", "job"}
                    else None
                )
                _add_slot(slot_key, item.literal, item.normalized, slot_unit, prov)

    # 6. Determine missing required fields and action
    required = _REQUIRED_SLOTS_BY_SKILL.get(skill, ())
    missing_fields = [key for key in required if key not in seen_keys]

    is_cancel = any(kw in clean_text.lower() for kw in _CANCEL_KEYWORDS)
    if request.action_hint is not None:
        action: IntentAction = request.action_hint
    elif is_cancel:
        action = "REQUEST_CANCEL"
    elif skill == "UNKNOWN":
        action = "CLARIFY"
    elif skill == "SUPPORT":
        action = "HUMAN_HELP"
    elif uncertain_fields or missing_fields:
        action = "CLARIFY"
    else:
        action = "CREATE_DRAFT"

    # 7. Deterministic localized clarification question
    clarification: str | None = None
    if skill == "UNKNOWN":
        clarification = _CLARIFY_TEMPLATES[loc]["unknown"]
    elif uncertain_fields:
        clarification = _CLARIFY_TEMPLATES[loc]["ambiguous"].format(
            fields=", ".join(dict.fromkeys(uncertain_fields))
        )
    elif missing_fields:
        clarification = _CLARIFY_TEMPLATES[loc]["missing"].format(fields=", ".join(missing_fields))

    evidence_refs = list(dict.fromkeys(request.attachment_refs))
    allowed_refs = request.allowed_evidence_refs or evidence_refs

    interpretation = Interpretation(
        request_id=request.request_id,
        language=request.language,
        intents=[
            Intent(
                skill=skill,
                action=action,
                slots=slots,
                uncertain_fields=list(dict.fromkeys(uncertain_fields)),
            )
        ],
        missing_fields=missing_fields,
        clarification_question=clarification,
        evidence_refs=evidence_refs,
        risk_flags=list(dict.fromkeys(risk_flags)),
        needs_review=needs_review,
        model_id=DETERMINISTIC_MODEL_ID,
        prompt_version=PROMPT_VERSION,
        proposal_only=True,
    )
    return enforce_interpretation_policy(interpretation, allowed_evidence_refs=allowed_refs)
