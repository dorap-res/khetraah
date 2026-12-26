"""Deterministic localized template composer for Phase 1.

Renders Marathi (mr-IN), Hindi (hi-IN), and English (en-IN) readback confirmations,
draft summaries, soil extraction notices, and seed verification guidance without
free-form LLM generation. Every output is validated through `policy/filters.py`.
"""

from __future__ import annotations

from models.requests import (
    ComposeRequest,
    ComposeResponse,
    ReviewQueueHandoff,
)
from policy.filters import (
    enforce_composed_text_policy,
    route_fpo_assist,
    validate_evidence_refs,
)

SUPPORTED_COMPOSE_LOCALES = frozenset({"en-IN", "hi-IN", "mr-IN"})

_TEMPLATES: dict[str, dict[str, str]] = {
    "en-IN": {
        "VOICE_READBACK": (
            'Draft transcript (editable, not yet submitted): "{transcript}". '
            "Please confirm critical numbers and dates before proceeding."
        ),
        "VOICE_FALLBACK": (
            "Audio was unclear. Please edit your request in the guided text form "
            "or contact FPO assistance."
        ),
        "DRAFT_SUMMARY": (
            "Draft prepared (status: {status}, proposal only — not confirmed yet). "
            "Review details and confirm explicitly to continue."
        ),
        "SOIL_SUMMARY": (
            "Soil card fields extracted (status: {status}). "
            "Original values and units are preserved. No fertilizer dosage is issued "
            "until units and report details are verified by a qualified reviewer."
        ),
        "SEED_SUMMARY": (
            "Seed packet check status: {status}. Physical authenticity is NOT_ESTABLISHED. "
            "Use authorized registry verification, licensed dealer records, "
            "or request manual review."
        ),
        "FALLBACK_HELP": (
            "We could not complete this automatically. Please use the guided form "
            "or request FPO human assistance."
        ),
    },
    "hi-IN": {
        "VOICE_READBACK": (
            'ड्राफ्ट ट्रांसक्रिप्ट (संपादित किया जा सकता है, अभी बुक नहीं हुआ): "{transcript}"। '
            "आगे बढ़ने से पहले तारीख, मात्रा और राशि की पुष्टि करें।"
        ),
        "VOICE_FALLBACK": ("ऑडियो स्पष्ट नहीं था। कृपया गाइडेड टेक्स्ट फ़ॉर्म भरें या FPO सहायता लें।"),
        "DRAFT_SUMMARY": (
            "ड्राफ्ट तैयार है (स्थिति: {status}, केवल प्रस्ताव — अभी कन्फर्म नहीं)। "
            "कृपया विवरण जाँचकर स्पष्ट पुष्टि करें।"
        ),
        "SOIL_SUMMARY": (
            "मिट्टी जाँच कार्ड के मान निकाले गए (स्थिति: {status})। "
            "मूल मान और इकाइयाँ सुरक्षित हैं। योग्य समीक्षक की जाँच के बिना कोई खाद मात्रा नहीं दी जाएगी।"
        ),
        "SEED_SUMMARY": (
            "बीज पैकेट जाँच स्थिति: {status}। भौतिक प्रामाणिकता स्थापित नहीं (NOT_ESTABLISHED) है। "
            "अधिकृत स्रोत या मैनुअल समीक्षा का उपयोग करें।"
        ),
        "FALLBACK_HELP": (
            "यह कार्य स्वचालित रूप से पूरा नहीं हो सका। कृपया गाइडेड फ़ॉर्म या FPO सहायता का उपयोग करें।"
        ),
    },
    "mr-IN": {
        "VOICE_READBACK": (
            'ड्राफ्ट मजकूर (बदलता येईल, अद्याप बुक झालेले नाही): "{transcript}". '
            "पुढे जाण्यापूर्वी तारीख, प्रमाण आणि रक्कम यांची पुष्टी करा."
        ),
        "VOICE_FALLBACK": ("आवाज स्पष्ट नव्हता. कृपया मार्गदर्शित मजकूर फॉर्म भरा किंवा FPO मदत घ्या."),
        "DRAFT_SUMMARY": (
            "ड्राफ्ट तयार आहे (स्थिती: {status}, फक्त प्रस्ताव — अद्याप पक्के नाही). "
            "कृपया तपशील तपासून स्पष्ट पुष्टी करा."
        ),
        "SOIL_SUMMARY": (
            "माती परीक्षण कार्डातील नोंदी वाचल्या (स्थिती: {status}). "
            "मूळ आकडे व एकके जतन केली आहेत. तज्ज्ञ तपासणीशिवाय खताचे प्रमाण दिले जाणार नाही."
        ),
        "SEED_SUMMARY": (
            "बियाणे पॅकेट तपासणी स्थिती: {status}. भौतिक सत्यता सिद्ध नाही (NOT_ESTABLISHED). "
            "अधिकृत नोंदणी तपासणी किंवा मॅन्युअल रिव्ह्यू विनंती करा."
        ),
        "FALLBACK_HELP": ("हे स्वयंचलितपणे पूर्ण होऊ शकले नाही. कृपया मार्गदर्शित फॉर्म किंवा FPO मदत घ्या."),
    },
}


def compose_deterministic_response(request: ComposeRequest) -> ComposeResponse:
    """Render a deterministic, policy-checked localized message from canonical state."""
    risk_flags: list[str] = []
    readback_lines: list[str] = []
    needs_review = False
    review_handoff: ReviewQueueHandoff | None = None
    evidence_refs: list[str] = []

    loc = request.language
    if loc not in SUPPORTED_COMPOSE_LOCALES:
        risk_flags.append("UNSUPPORTED_LOCALE_FALLBACK")
        loc = "en-IN"
        needs_review = True
        review_handoff = route_fpo_assist(reasons=["UNSUPPORTED_COMPOSE_LOCALE"])

    templates = _TEMPLATES[loc]
    template_id = f"{loc}:{request.template_kind}"
    canonical_status = request.canonical_status

    if request.template_kind == "VOICE_READBACK" and request.stt_result is not None:
        stt = request.stt_result
        evidence_refs.append(stt.media_ref)
        risk_flags.extend(stt.risk_flags)
        readback_lines = [item.readback_text for item in stt.readback_items]
        if stt.fallback_to_text:
            template_id = f"{loc}:VOICE_FALLBACK"
            fallback_msg = templates["VOICE_FALLBACK"]
            needs_review = True
            review_handoff = stt.review_handoff or review_handoff
        else:
            fallback_msg = templates["VOICE_READBACK"].format(transcript=stt.transcript)
    elif request.template_kind == "SOIL_SUMMARY":
        if request.extraction_result is not None:
            ext = request.extraction_result
            canonical_status = ext.soil_state or canonical_status
            evidence_refs.extend(ext.evidence_refs)
            risk_flags.extend(ext.risk_flags)
            needs_review = needs_review or ext.needs_review
            review_handoff = ext.review_handoff or review_handoff
            for f in ext.fields:
                unit_display = f.original_unit if f.original_unit else "UNKNOWN_UNIT"
                flag = " [NEEDS CORRECTION]" if f.needs_correction else ""
                readback_lines.append(
                    f"{f.key}: {f.literal or 'N/A'} ({unit_display}, conf={f.confidence:.2f}){flag}"
                )
        fallback_msg = templates["SOIL_SUMMARY"].format(status=canonical_status)
    elif request.template_kind == "SEED_SUMMARY":
        if request.extraction_result is not None:
            ext = request.extraction_result
            canonical_status = ext.seed_state or canonical_status
            evidence_refs.extend(ext.evidence_refs)
            risk_flags.extend(ext.risk_flags)
            needs_review = needs_review or ext.needs_review
            review_handoff = ext.review_handoff or review_handoff
            for f in ext.fields:
                flag = " [NEEDS CORRECTION]" if f.needs_correction else ""
                readback_lines.append(
                    f"{f.key}: {f.literal or 'N/A'} (conf={f.confidence:.2f}){flag}"
                )
        fallback_msg = templates["SEED_SUMMARY"].format(status=canonical_status)
    elif request.template_kind == "DRAFT_SUMMARY":
        if request.interpretation is not None:
            evidence_refs.extend(request.interpretation.evidence_refs)
            risk_flags.extend(request.interpretation.risk_flags)
            needs_review = needs_review or request.interpretation.needs_review
            for intent in request.interpretation.intents:
                for slot in intent.slots:
                    unit_str = f" {slot.unit}" if slot.unit else ""
                    confirm_str = " [CONFIRM]" if slot.needs_confirmation else ""
                    val_str = slot.literal or slot.normalized or "N/A"
                    readback_lines.append(f"{slot.key}: {val_str}{unit_str}{confirm_str}")
        fallback_msg = templates["DRAFT_SUMMARY"].format(status=canonical_status)
    else:
        fallback_msg = templates["FALLBACK_HELP"]

    # Validate candidate_text (if provided) or rendered template through fail-closed policy filter
    raw_message = request.candidate_text if request.candidate_text is not None else fallback_msg
    policy_res = enforce_composed_text_policy(
        raw_message,
        canonical_status=canonical_status,
        fallback_message=fallback_msg,
        has_approved_dosage_source=False,
    )
    risk_flags.extend(policy_res.risk_flags)
    needs_review = needs_review or policy_res.needs_review

    allowed_refs = request.approved_evidence_refs if request.approved_evidence_refs else None
    valid_refs, ref_flags = validate_evidence_refs(evidence_refs, allowed_refs=allowed_refs)
    risk_flags.extend(ref_flags)
    if ref_flags:
        needs_review = True

    return ComposeResponse(
        request_id=request.request_id,
        language=request.language,
        template_id=template_id,
        message=policy_res.message,
        readback_lines=readback_lines,
        canonical_status=canonical_status,
        policy_rewritten=policy_res.policy_rewritten,
        risk_flags=list(dict.fromkeys(risk_flags)),
        needs_review=needs_review,
        review_handoff=review_handoff,
        evidence_refs=valid_refs,
    )
