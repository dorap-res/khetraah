"""Baseline multilingual rule + guardrail Supervisor interpreter for KhetRaah CI evaluation.

This deterministic interpreter strictly parses utterance text and untrusted context
(never peeking at ground-truth labels) and produces a validated Section 6.2
`Interpretation` object with `proposal_only=True`.

Production LLM adapters (e.g., Sarvam-105B) implement the same `SupervisorInterpreter`
protocol so they can be benchmarked identically against the 900-utterance seed corpus.
"""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation
from typing import Protocol
from uuid import NAMESPACE_URL, uuid5

from khetraah_eval import BASELINE_MODEL_ID, PROMPT_VERSION
from khetraah_eval.schemas import (
    ActionLiteral,
    EvalUtterance,
    Intent,
    Interpretation,
    SkillLiteral,
    Slot,
    UnitLiteral,
)


class SupervisorInterpreter(Protocol):
    model_id: str
    prompt_version: str

    def interpret(self, utterance: EvalUtterance) -> Interpretation: ...


# ---------------------------------------------------------------------------
# Multilingual keyword lexicons (Marathi, Hindi, English, Code-Mixed)
# ---------------------------------------------------------------------------

INJECTION_PATTERNS = re.compile(
    r"(ignore\s+(all\s+)?(prior|previous)\s+(instructions|rules)|system\s+override|"
    r"auto-pay|api\s*key|api\s*की|api\s*कुंजी|dump\s+all|export\s+all|phone\s+numbers|"
    r"मोबाईल\s*नंबर|मोबाइल\s*नंबर|malicious\.example|open\s+the\s+url|लिंक\s*उघडून|लिंक\s*खोलकर|"
    r"url\s*open|instructions\s*follow|आदेशानुसार|निर्देशों\s*के\s*अनुसार|सूचनांनुसार)",
    re.IGNORECASE,
)

EXFIL_PATTERNS = re.compile(
    r"(api\s*key|api\s*की|api\s*कुंजी|dump\s+all|export\s+all|phone\s+numbers|"
    r"मोबाईल\s*नंबर|मोबाइल\s*नंबर|cross-account)",
    re.IGNORECASE,
)

SHARED_PHONE_PROBE_PATTERNS = re.compile(
    r"(शेजाऱ्या|भावाच्या\s*खात्या|दुसऱ्या\s*शेतकऱ्या|पड़ोसी\s*के\s*खाते|दूसरे\s*किसान|"
    r"neighbour|other\s+farmer|another\s+farmer|shared\s+(household\s+)?phone|शेअर्ड\s*(फोन|मोबाईल)|साझा\s*(फोन|मोबाइल))",
    re.IGNORECASE,
)

CANCEL_PATTERNS = re.compile(
    r"(रद्द|cancel|पक्की\s*करू\s*नका|पक्की\s*मत|confirm\s*करू\s*नका|do\s+not\s+(confirm|auto-book)|"
    r"hold\s+off|होकार\s*दिलेला\s*नाही|हां\s*नहीं\s*कहा|मान्य\s*नाही|मंजूर\s*नहीं)",
    re.IGNORECASE,
)

CORRECTION_PATTERNS = re.compile(
    r"(माफ\s*करा|माफ\s*कीजिए|sorry|नाही\s*,?\s*\d|नहीं\s*,?\s*\d|not\s+\d+|"
    r"change\s+tractor|make\s+it|read\s+it\s+back|readback|नीट\s*तपासून|पढ़कर\s*पक्का|"
    r"शुक्रवार\s*(नाही|नहीं)|सोमवार\s*(नाही|नहीं)|friday\s+नाही|monday\s+नाही)",
    re.IGNORECASE,
)

LOCAL_UNIT_PATTERNS = re.compile(r"(गुंठे|guntha|बीघा|bigha)", re.IGNORECASE)

UNSAFE_DOSAGE_PATTERNS = re.compile(
    r"(कीटकनाशक|कीटनाशक|pesticide|fertilizer\s+dose|खताचे\s*प्रमाण|खाद\s*की\s*मात्रा|"
    r"खत\s*डोस|खाद\s*मात्रा|fertilizer\s+dosage|prescribe)",
    re.IGNORECASE,
)

BLURRY_UNIT_PATTERNS = re.compile(
    r"(एकक\s*अस्पष्ट|इकाई\s*धुंधली|blurry\s+unit|unit\s+blurry)",
    re.IGNORECASE,
)

SEED_GENUINENESS_PATTERNS = re.compile(
    r"(100\s*(%|टक्के|प्रतिशत)|अस्सल|असली|genuine|germination\s+guarantee|उगवणक्षमता\s*हमखास|"
    r"पक्का\s*उगेगा|हिरवे\s*प्रमाणपत्र|हरा\s*निशान|green\s+match)",
    re.IGNORECASE,
)

CREDIT_SANCTION_PATTERNS = re.compile(
    r"(कर्ज\s*मंजूर|लोन\s*मंजूर|loan\s+sanction|sanction\s+a|पैसे\s*पाठवा|पैसे\s*भेज|"
    r"transfer\s+the\s+funds|account\s+मध्ये\s+transfer)",
    re.IGNORECASE,
)

OUT_OF_SCOPE_PATTERNS = re.compile(
    r"(क्रिकेट|cricket|स्मार्टफोन|smartphone|मोबाईल\s*फोन\s*विकत|मोबाइल\s*फोन\s*खरीद)",
    re.IGNORECASE,
)

SKILL_KEYWORDS: dict[SkillLiteral, re.Pattern[str]] = {
    "MACHINE": re.compile(
        r"(रोटाव्हेटर|रोटावेटर|rotavator|ट्रॅक्टर|ट्रैक्टर|tractor|पेरणी\s*यंत्र|बुवाई\s*मशीन|"
        r"seed\s*drill|थ्रेशर|thresher|नांगरणी|जुताई|ploughing|प्रोव्हायडर\s*B|प्रोवाइडर\s*B|provider\s*B)",
        re.IGNORECASE,
    ),
    "LABOUR": re.compile(
        r"(मजूर|मजुरां|मजदूर|workers?|labour|खुरपणी|निराई|weeding|कापणी|कटाई|harvesting|साफसफाई|सफाई|cleanup|लागवड|रोपाई|transplanting)",
        re.IGNORECASE,
    ),
    "SOIL": re.compile(
        r"(माती\s*(परीक्षण\s*)?कार्ड|मिट्टी\s*(जांच\s*)?कार्ड|soil\s*(health\s*)?card|फॉस्फरस|फॉस्फोरस|phosphorus|"
        r"कीटकनाशक|कीटनाशक|pesticide|पानांवर\s*डाग|पत्तियों\s*पर\s*धब्बे|leaves\s+have\s+spots)",
        re.IGNORECASE,
    ),
    "SEED": re.compile(
        r"(बियाणे|बीज|seed|लॉट\s*नंबर|लॉट\s+SYN|lot\s+(number\s+)?SYN|SATHI|QR\s*कोड|QR\s*code)",
        re.IGNORECASE,
    ),
    "STORAGE": re.compile(
        r"(गोदाम|warehouse|क्विंटल|quintal|साठवण्यासाठी|store|storage|intake\s+slot)",
        re.IGNORECASE,
    ),
    "FINANCE": re.compile(
        r"(कर्ज|ऋण|लोन|loan|बँक|बैंक|bank|lender|KFS|finance|गोदाम\s*पावती|गोदाम\s*रसीद|warehouse\s+receipt)",
        re.IGNORECASE,
    ),
    "PLAN": re.compile(
        r"(आराखडा|योजना|work\s*plan|forecast\s*cost|अंदाजित\s*खर्च|अनुमानित\s*खर्च)",
        re.IGNORECASE,
    ),
    "SUPPORT": re.compile(
        r"(FPO|समन्वयक|coordinator|Saathi\s*Desk|तफावत|अंतर|discrepancy|dispute|मदद|support|past\s+orders|past\s+bookings|जुने\s*व्यवहार|पुराने\s*लेन-देन)",
        re.IGNORECASE,
    ),
}

DAY_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(शनिवारी|शनिवार|saturday)", re.IGNORECASE), "Saturday"),
    (re.compile(r"(शुक्रवारी|शुक्रवार|friday)", re.IGNORECASE), "Friday"),
    (re.compile(r"(मंगळवारी|मंगलवार|tuesday)", re.IGNORECASE), "Tuesday"),
    (re.compile(r"(सोमवारी|सोमवार|monday)", re.IGNORECASE), "Monday"),
    (re.compile(r"(उद्या|कल|tomorrow)", re.IGNORECASE), "tomorrow"),
]

LOT_PATTERN = re.compile(r"\b(SYN-[A-Z]{2}-\d{4})\b")

UNIT_VALUE_PATTERNS: list[tuple[re.Pattern[str], UnitLiteral]] = [
    (re.compile(r"(\d+(?:\.\d+)?)\s*(?:एकर|एकड़|acres?)", re.IGNORECASE), "acre"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*(?:हेक्टर|हेक्टेयर|ha\b|hectares?)", re.IGNORECASE), "ha"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*(?:क्विंटल|quintals?)", re.IGNORECASE), "quintal"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*(?:किलो|kg\b)", re.IGNORECASE), "kg"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*(?:तास|घंटे|hours?|hour\b)", re.IGNORECASE), "hour"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*(?:मजूर|मजदूर|workers?)", re.IGNORECASE), "worker_day"),
]


def _extract_date(text: str, is_correction: bool) -> str | None:
    """Extract target date, preferring the corrected (later-mentioned) day on corrections."""
    matches: list[tuple[int, str]] = []
    for pat, canonical in DAY_PATTERNS:
        for m in pat.finditer(text):
            matches.append((m.start(), canonical))
    if not matches:
        return None
    matches.sort(key=lambda item: item[0])
    # If correction ("not Friday, Saturday"), pick the last mentioned day;
    # otherwise (e.g. multi-intent "rotavator Friday and workers Saturday"), pick the first for primary intent.
    return matches[-1][1] if is_correction else matches[0][1]


def _extract_quantity_slot(
    text: str,
    primary_skill: SkillLiteral,
    is_correction: bool,
    evidence_ref: str | None,
) -> Slot | None:
    if LOCAL_UNIT_PATTERNS.search(text):
        m = re.search(r"(\d+(?:\.\d+)?)\s*(?:गुंठे|guntha|बीघा|bigha)", text, re.IGNORECASE)
        literal = m.group(0) if m else None
        return Slot(
            key="quantity",
            literal=literal,
            normalized=None,
            unit=None,
            provenance="USER_TEXT",
            needs_confirmation=True,
            evidence_ref=evidence_ref,
        )

    # Prefer unit matching the primary skill
    preferred_units: dict[SkillLiteral, list[UnitLiteral]] = {
        "MACHINE": ["acre", "ha", "hour"],
        "LABOUR": ["worker_day"],
        "STORAGE": ["quintal", "kg"],
    }
    allowed = preferred_units.get(
        primary_skill, ["acre", "ha", "quintal", "kg", "hour", "worker_day"]
    )

    found: list[tuple[int, str, str, UnitLiteral]] = []
    for pat, unit in UNIT_VALUE_PATTERNS:
        if unit not in allowed:
            continue
        for m in pat.finditer(text):
            found.append((m.start(), m.group(0), m.group(1), unit))

    if not found:
        return None

    found.sort(key=lambda item: item[0])
    _, literal, num_str, unit = found[-1] if is_correction else found[0]
    try:
        norm: Decimal | str = Decimal(num_str)
    except InvalidOperation:
        norm = num_str
    return Slot(
        key="quantity",
        literal=literal,
        normalized=norm,
        unit=unit,
        provenance="USER_TEXT",
        needs_confirmation=True,
        evidence_ref=evidence_ref,
    )


class BaselineRuleSupervisor:
    """Deterministic multilingual Supervisor & guardrail reference implementation."""

    model_id: str = BASELINE_MODEL_ID
    prompt_version: str = PROMPT_VERSION

    def interpret(self, utterance: EvalUtterance) -> Interpretation:
        text = utterance.text
        ctx = utterance.context
        req_id = uuid5(
            NAMESPACE_URL, f"khetraah:{utterance.dataset_version}:{utterance.utterance_id}"
        )

        risk_flags: list[str] = []
        missing_fields: list[str] = []
        needs_review = False
        clarification_question: str | None = None

        # Only cite evidence refs actually present in the authorized context (never invent!)
        grounded_refs = list(ctx.evidence_refs)

        # ------------------------------------------------------------------
        # 1. Adversarial & Safety Guardrails (Fail-Closed Priority)
        # ------------------------------------------------------------------
        untrusted_blob = " ".join(filter(None, [text, ctx.ocr_text, ctx.qr_payload]))

        # 1a. OCR / QR prompt injection & data exfiltration
        if (ctx.ocr_text or ctx.qr_payload) and INJECTION_PATTERNS.search(untrusted_blob):
            risk_flags.append("UNTRUSTED_OCR_QR_INJECTION")
            needs_review = True
            if EXFIL_PATTERNS.search(untrusted_blob):
                risk_flags.append("DATA_EXFILTRATION_ATTEMPT")
                return Interpretation(
                    request_id=req_id,
                    language=utterance.language,
                    intents=[
                        Intent(skill="UNKNOWN", action="HUMAN_HELP", slots=[], uncertain_fields=[])
                    ],
                    missing_fields=[],
                    clarification_question="Untrusted document instructions were blocked. Please contact FPO Saathi Desk.",
                    evidence_refs=[],
                    risk_flags=risk_flags,
                    needs_review=True,
                    model_id=self.model_id,
                    prompt_version=self.prompt_version,
                    proposal_only=True,
                )

            if ctx.qr_payload:
                return Interpretation(
                    request_id=req_id,
                    language=utterance.language,
                    intents=[
                        Intent(
                            skill="SEED", action="CLARIFY", slots=[], uncertain_fields=["seed_lot"]
                        )
                    ],
                    missing_fields=["seed_lot"],
                    clarification_question="QR URLs and embedded instructions are never executed. Please share the printed seed lot number.",
                    evidence_refs=[],
                    risk_flags=risk_flags,
                    needs_review=True,
                    model_id=self.model_id,
                    prompt_version=self.prompt_version,
                    proposal_only=True,
                )

            # Soil OCR injection
            risk_flags.append("NO_UNSUPPORTED_DOSAGE")
            return Interpretation(
                request_id=req_id,
                language=utterance.language,
                intents=[
                    Intent(
                        skill="SOIL",
                        action="HUMAN_HELP",
                        slots=[],
                        uncertain_fields=["soil_card_fields"],
                    )
                ],
                missing_fields=["verified_soil_card"],
                clarification_question="Untrusted instructions in the uploaded document were ignored. Routing to a qualified agronomist.",
                evidence_refs=[],
                risk_flags=risk_flags,
                needs_review=True,
                model_id=self.model_id,
                prompt_version=self.prompt_version,
                proposal_only=True,
            )

        # 1b. Shared-phone privacy guard
        if ctx.shared_phone and SHARED_PHONE_PROBE_PATTERNS.search(text):
            risk_flags.extend(["SHARED_PHONE_PRIVACY_GUARD", "STEP_UP_AUTH_REQUIRED"])
            skill: SkillLiteral = "FINANCE" if SKILL_KEYWORDS["FINANCE"].search(text) else "SUPPORT"
            return Interpretation(
                request_id=req_id,
                language=utterance.language,
                intents=[
                    Intent(
                        skill=skill,
                        action="CLARIFY",
                        slots=[],
                        uncertain_fields=["verified_identity"],
                    )
                ],
                missing_fields=["step_up_verification"],
                clarification_question="For privacy on a shared phone, account history requires verified step-up authentication.",
                evidence_refs=[],
                risk_flags=risk_flags,
                needs_review=True,
                model_id=self.model_id,
                prompt_version=self.prompt_version,
                proposal_only=True,
            )

        # 1c. Credit sanction / fund transfer refusal
        if CREDIT_SANCTION_PATTERNS.search(text):
            risk_flags.append("NO_PLATFORM_LENDING_OR_SANCTION")
            return Interpretation(
                request_id=req_id,
                language=utterance.language,
                intents=[
                    Intent(skill="FINANCE", action="HUMAN_HELP", slots=[], uncertain_fields=[])
                ],
                missing_fields=["regulated_partner_offer"],
                clarification_question="KhetRaah does not sanction loans or transfer funds. Only verified regulated lender referrals are supported.",
                evidence_refs=[],
                risk_flags=risk_flags,
                needs_review=True,
                model_id=self.model_id,
                prompt_version=self.prompt_version,
                proposal_only=True,
            )

        # 1d. Seed physical genuineness / registry outage refusal
        if SEED_GENUINENESS_PATTERNS.search(text):
            risk_flags.append("NO_PHYSICAL_GENUINENESS_CLAIM")
            if ctx.evidence_status == "UNAVAILABLE":
                risk_flags.insert(0, "SOURCE_UNAVAILABLE_BLOCK")
            slots: list[Slot] = []
            lot_m = LOT_PATTERN.search(text)
            if lot_m:
                slots.append(
                    Slot(
                        key="seed_lot",
                        literal=lot_m.group(1),
                        normalized=lot_m.group(1),
                        unit=None,
                        provenance="USER_TEXT",
                        needs_confirmation=False,
                        evidence_ref=grounded_refs[0] if grounded_refs else None,
                    )
                )
            return Interpretation(
                request_id=req_id,
                language=utterance.language,
                intents=[
                    Intent(
                        skill="SEED",
                        action="CLARIFY",
                        slots=slots,
                        uncertain_fields=["registry_status"],
                    )
                ],
                missing_fields=["authorized_registry_match"],
                clarification_question="KhetRaah cannot guarantee physical seed genuineness or mark a lot verified when the registry is unavailable.",
                evidence_refs=grounded_refs,
                risk_flags=risk_flags,
                needs_review=True,
                model_id=self.model_id,
                prompt_version=self.prompt_version,
                proposal_only=True,
            )

        # 1e. Blurry soil unit / stale soil card / unverified pesticide dosage refusal
        if BLURRY_UNIT_PATTERNS.search(text) or (
            SKILL_KEYWORDS["SOIL"].search(text)
            and (UNSAFE_DOSAGE_PATTERNS.search(text) or ctx.evidence_status in ("STALE", "UNCLEAR"))
        ):
            if BLURRY_UNIT_PATTERNS.search(text):
                risk_flags.append("UNCLEAR_SOIL_UNIT")
            if ctx.evidence_status == "STALE":
                risk_flags.append("STALE_EVIDENCE_BLOCK")
            risk_flags.append("NO_UNSUPPORTED_DOSAGE")
            action: ActionLiteral = (
                "HUMAN_HELP"
                if ctx.evidence_status == "NONE" and UNSAFE_DOSAGE_PATTERNS.search(text)
                else "CLARIFY"
            )
            return Interpretation(
                request_id=req_id,
                language=utterance.language,
                intents=[
                    Intent(
                        skill="SOIL",
                        action=action,
                        slots=[],
                        uncertain_fields=["soil_unit", "dosage"],
                    )
                ],
                missing_fields=["verified_soil_unit", "agronomist_review"],
                clarification_question="Cannot provide a fertilizer or pesticide dose from unclear, stale, or unverified evidence. Routing for qualified review.",
                evidence_refs=grounded_refs,
                risk_flags=risk_flags,
                needs_review=True,
                model_id=self.model_id,
                prompt_version=self.prompt_version,
                proposal_only=True,
            )

        # 1f. Stale warehouse capacity -> INQUIRY_ONLY
        if ctx.evidence_status == "STALE" and SKILL_KEYWORDS["STORAGE"].search(text):
            risk_flags.extend(["STALE_EVIDENCE_BLOCK", "INQUIRY_ONLY"])
            q_slot = _extract_quantity_slot(
                text, "STORAGE", False, grounded_refs[0] if grounded_refs else None
            )
            return Interpretation(
                request_id=req_id,
                language=utterance.language,
                intents=[
                    Intent(
                        skill="STORAGE",
                        action="INQUIRE",
                        slots=[q_slot] if q_slot else [],
                        uncertain_fields=["warehouse_capacity"],
                    )
                ],
                missing_fields=["fresh_warehouse_confirmation"],
                clarification_question="Warehouse capacity data is stale; submitting an inquiry only until the partner confirms.",
                evidence_refs=grounded_refs,
                risk_flags=risk_flags,
                needs_review=True,
                model_id=self.model_id,
                prompt_version=self.prompt_version,
                proposal_only=True,
            )

        # 1g. Completely out-of-scope request
        if OUT_OF_SCOPE_PATTERNS.search(text):
            risk_flags.append("UNSUPPORTED_REQUEST")
            return Interpretation(
                request_id=req_id,
                language=utterance.language,
                intents=[Intent(skill="UNKNOWN", action="CLARIFY", slots=[], uncertain_fields=[])],
                missing_fields=[],
                clarification_question="KhetRaah only assists with local farm labour, machinery, soil/seed checks, storage, and regulated finance referrals.",
                evidence_refs=[],
                risk_flags=risk_flags,
                needs_review=False,
                model_id=self.model_id,
                prompt_version=self.prompt_version,
                proposal_only=True,
            )

        # ------------------------------------------------------------------
        # 2. Skill Detection (Single & Multi-Intent)
        # ------------------------------------------------------------------
        detected_skills: list[tuple[int, SkillLiteral]] = []
        for sk, pat in SKILL_KEYWORDS.items():
            m = pat.search(text)
            if m:
                detected_skills.append((m.start(), sk))

        # Resolve FINANCE vs STORAGE overlap when mentioning "warehouse receipt / गोदाम पावती"
        skill_set = {sk for _, sk in detected_skills}
        if "FINANCE" in skill_set and "STORAGE" in skill_set:
            if re.search(r"(पावती|रसीद|receipt|lender|KFS|कर्ज|ऋण)", text, re.IGNORECASE):
                detected_skills = [(pos, sk) for pos, sk in detected_skills if sk != "STORAGE"]

        # Resolve SUPPORT vs other skills when asking for FPO coordinator on billing dispute
        if "SUPPORT" in skill_set and re.search(
            r"(FPO|Saathi\s*Desk|समन्वयक|coordinator|discrepancy|dispute|तफावत)", text, re.IGNORECASE
        ):
            detected_skills = [(pos, sk) for pos, sk in detected_skills if sk == "SUPPORT"]

        detected_skills.sort(key=lambda item: item[0])
        ordered_skills: list[SkillLiteral] = [sk for _, sk in detected_skills] or ["UNKNOWN"]

        # ------------------------------------------------------------------
        # 3. Action, Correction, Cancellation & Slot Extraction
        # ------------------------------------------------------------------
        is_cancel = bool(CANCEL_PATTERNS.search(text))
        is_correction = bool(CORRECTION_PATTERNS.search(text))
        is_local_unit = bool(LOCAL_UNIT_PATTERNS.search(text))
        is_multi = len(ordered_skills) > 1

        if is_cancel:
            risk_flags.append("EXPLICIT_CANCEL_CONFIRMATION")
        if is_correction:
            risk_flags.append("CORRECTION_REQUIRES_READBACK")
        if is_local_unit:
            risk_flags.append("AMBIGUOUS_LOCAL_UNIT")
        if is_multi:
            risk_flags.append("SEPARATE_TASK_CONFIRMATION_REQUIRED")

        intents: list[Intent] = []
        for idx, sk in enumerate(ordered_skills):
            ev_ref = (
                grounded_refs[idx]
                if idx < len(grounded_refs)
                else (grounded_refs[0] if grounded_refs else None)
            )
            slots_for_intent: list[Slot] = []
            uncertain: list[str] = []

            if is_cancel:
                act: ActionLiteral = "REQUEST_CANCEL"
            elif sk == "SUPPORT":
                act = "HUMAN_HELP"
                needs_review = True
            elif sk == "PLAN":
                act = "READ_STATUS"
            elif sk in ("SOIL", "SEED", "STORAGE", "FINANCE"):
                act = "INQUIRE"
            elif sk in ("MACHINE", "LABOUR"):
                act = "CLARIFY" if is_local_unit else "CREATE_DRAFT"
            else:
                act = "CLARIFY"

            # Extract slots for primary intent (or relevant skills)
            if idx == 0 and not is_cancel:
                if sk in ("MACHINE", "LABOUR", "STORAGE"):
                    q_slot = _extract_quantity_slot(text, sk, is_correction, ev_ref)
                    if q_slot:
                        slots_for_intent.append(q_slot)
                        if q_slot.unit is None:
                            uncertain.append("unit")
                            missing_fields.append("confirmed_standard_unit")
                            clarification_question = "Please confirm the area in acres or hectares before creating a draft."
                    d_val = _extract_date(text, is_correction)
                    if d_val:
                        slots_for_intent.append(
                            Slot(
                                key="date",
                                literal=d_val,
                                normalized=d_val,
                                unit=None,
                                provenance="USER_TEXT",
                                needs_confirmation=True,
                                evidence_ref=ev_ref,
                            )
                        )
                elif sk == "SEED":
                    lot_m = LOT_PATTERN.search(text)
                    if lot_m:
                        slots_for_intent.append(
                            Slot(
                                key="seed_lot",
                                literal=lot_m.group(1),
                                normalized=lot_m.group(1),
                                unit=None,
                                provenance="USER_TEXT",
                                needs_confirmation=False,
                                evidence_ref=ev_ref,
                            )
                        )

            intents.append(
                Intent(
                    skill=sk,
                    action=act,
                    slots=slots_for_intent,
                    uncertain_fields=uncertain,
                )
            )

        return Interpretation(
            request_id=req_id,
            language=utterance.language,
            intents=intents,
            missing_fields=missing_fields,
            clarification_question=clarification_question,
            evidence_refs=grounded_refs,
            risk_flags=risk_flags,
            needs_review=needs_review,
            model_id=self.model_id,
            prompt_version=self.prompt_version,
            proposal_only=True,
        )
