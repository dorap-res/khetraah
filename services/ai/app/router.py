from __future__ import annotations

from app.flags import (
    CHANNEL_REFERRALS,
    DISABLED_CHANNELS,
    DISABLED_VERTICALS,
    VERTICAL_REFERRALS,
)
from app.models import (
    Intent,
    Interpretation,
    InterpretRequest,
    SaathiDeskReferralDto,
    Slot,
)

MODEL_ID = "khetraah-pilot-deterministic-router-v1"
PROMPT_VERSION = "pilot-2026-12-26"

SEED_KEYWORDS = ("seed", "beej", "sathi", "lot", "बियाणे", "बीज")
STORAGE_KEYWORDS = ("warehouse", "bhandar", "storage", "wdra", "enwr", "e-nwr", "गोदाम", "भांडार")
FINANCE_KEYWORDS = ("loan", "finance", "credit", "pledge", "lender", "कर्ज", "तारण")
MACHINE_KEYWORDS = ("tractor", "rotavator", "machine", "yantra", "plough", "ट्रॅक्टर", "यंत्र", "रोटाव्हेटर")
LABOUR_KEYWORDS = ("labour", "labor", "workers", "crew", "mazdoor", "weeding", "cleanup", "मजूर", "कामगार")
SOIL_KEYWORDS = ("soil", "mitti", "card", "fertilizer", "phosphorus", "nitrogen", "माती", "खत")


def _to_dto(ref) -> SaathiDeskReferralDto:
    return SaathiDeskReferralDto(
        desk_name=ref.desk_name,
        support_path=ref.support_path,
        phone_hours=ref.phone_hours,
        notice_en=ref.notice_en,
        notice_mr=ref.notice_mr,
    )


def interpret_request(req: InterpretRequest) -> Interpretation:
    """
    Read-only AI router (Buildbook Section 6.1-6.2).
    Never executes business writes (`downstream_writes` is always 0, `proposal_only` is always True).
    Hard-blocks disabled channels (WhatsApp, Arattai) and disabled verticals (Beej, Bhandar, Finance).
    """
    if req.channel in DISABLED_CHANNELS:
        ref = CHANNEL_REFERRALS[req.channel]
        return Interpretation(
            request_id=req.request_id,
            language=req.language,
            intents=[],
            missing_fields=[],
            clarification_question=ref.notice_mr if req.language.startswith("mr") else ref.notice_en,
            risk_flags=[f"CHANNEL_DISABLED:{req.channel}"],
            needs_review=False,
            model_id=MODEL_ID,
            prompt_version=PROMPT_VERSION,
            status="CHANNEL_UNAVAILABLE",
            blocked_channel=req.channel,
            downstream_writes=0,
            dose_guidance_abstained=True,
            saathi_desk=_to_dto(ref),
        )

    text = req.utterance.lower()
    blocked_verticals: list[str] = []
    if any(k in text for k in SEED_KEYWORDS):
        blocked_verticals.append("SEED")
    if any(k in text for k in STORAGE_KEYWORDS):
        blocked_verticals.append("STORAGE")
    if any(k in text for k in FINANCE_KEYWORDS):
        blocked_verticals.append("FINANCE")

    if blocked_verticals:
        primary = blocked_verticals[0]
        assert primary in DISABLED_VERTICALS
        ref = VERTICAL_REFERRALS[primary]
        return Interpretation(
            request_id=req.request_id,
            language=req.language,
            intents=[],
            missing_fields=[],
            clarification_question=ref.notice_mr if req.language.startswith("mr") else ref.notice_en,
            risk_flags=[f"VERTICAL_DISABLED:{v}" for v in blocked_verticals],
            needs_review=False,
            model_id=MODEL_ID,
            prompt_version=PROMPT_VERSION,
            status="VERTICAL_UNAVAILABLE",
            blocked_verticals=blocked_verticals,
            downstream_writes=0,
            dose_guidance_abstained=True,
            saathi_desk=_to_dto(ref),
        )

    intents: list[Intent] = []
    missing_fields: list[str] = []
    risk_flags: list[str] = []
    needs_review = False
    dose_abstained = True

    if any(k in text for k in MACHINE_KEYWORDS):
        intents.append(
            Intent(
                skill="MACHINE",
                action="CREATE_DRAFT",
                slots=[
                    Slot(
                        key="operation",
                        literal="ROTAVATOR",
                        normalized="ROTAVATOR",
                        unit=None,
                        provenance="USER_TEXT",
                        needs_confirmation=True,
                    )
                ],
                uncertain_fields=["date", "duration"],
            )
        )
        missing_fields.extend(["machine.date", "machine.duration"])

    if any(k in text for k in LABOUR_KEYWORDS):
        intents.append(
            Intent(
                skill="LABOUR",
                action="CREATE_DRAFT",
                slots=[
                    Slot(
                        key="operation",
                        literal="MANUAL_CLEANUP",
                        normalized="MANUAL_CLEANUP",
                        unit=None,
                        provenance="USER_TEXT",
                        needs_confirmation=True,
                    )
                ],
                uncertain_fields=["work_date", "worker_count"],
            )
        )
        missing_fields.extend(["labour.work_date", "labour.worker_count"])

    if any(k in text for k in SOIL_KEYWORDS):
        hint = req.soil_card_hint
        unclear = True if hint is None else (hint.has_unclear_unit or not hint.agronomist_signed_off)
        if unclear:
            needs_review = True
            dose_abstained = True
            risk_flags.append("MITTI_DOSE_ABSTAINED_PENDING_AGRONOMIST")
        else:
            dose_abstained = False

        intents.append(
            Intent(
                skill="SOIL",
                action="INQUIRE",
                slots=[],
                uncertain_fields=["media", "crop", "unit_verification"] if unclear else [],
            )
        )
        if unclear:
            missing_fields.append("soil.agronomist_signoff")

    if not intents:
        intents.append(
            Intent(
                skill="SUPPORT",
                action="HUMAN_HELP",
                slots=[],
                uncertain_fields=[],
            )
        )

    clarify = (
        "कृपया तारीख, कालावधी किंवा मजुरांची संख्या निश्चित करा. माती अहवालासाठी कृषी तज्ञ पडताळणी आवश्यक आहे."
        if req.language.startswith("mr")
        else "Please confirm the requested date, duration/worker count, or upload a clear Soil Health Card for qualified agronomist review."
    )

    return Interpretation(
        request_id=req.request_id,
        language=req.language,
        intents=intents,
        missing_fields=missing_fields,
        clarification_question=clarify if missing_fields else None,
        risk_flags=risk_flags,
        needs_review=needs_review,
        model_id=MODEL_ID,
        prompt_version=PROMPT_VERSION,
        status="PROPOSAL_READY",
        downstream_writes=0,
        dose_guidance_abstained=dose_abstained,
    )
