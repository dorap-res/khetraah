"""Fail-closed policy filters for KhetRaah Phase 1 AI service.

Enforces Buildbook Section 6.2, 6.3, KR-10, KR-11, and KR-18 invariants:
- Treats OCR, QR, and ASR text as untrusted input: strips URLs and blocks
  embedded prompt-injection or command directives.
- Rejects fabricated confirmations or status claims (e.g., claiming "confirmed",
  "booked", "paid", "sanctioned") when canonical Rust state is non-final.
- Rejects unsupported soil nutrient/chemical dosage recommendations.
- Rejects "genuine" / "authentic" physical seed claims (always NOT_ESTABLISHED).
- Routes uncertain soil and seed extractions to the Rust human review queue.
- Rejects invented evidence_refs not present in the scoped allowlist.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from models.requests import (
    ExtractedField,
    Interpretation,
    QRCodeObservation,
    ReviewQueueHandoff,
)

# URLs, schemes, and HTML/script tags never executed or forwarded as links
_URL_PATTERN = re.compile(
    r"(?i)\b(?:https?://|ftp://|file://|javascript:|data:|upi://|intent://|tel:|www\.)[^\s<>\"'\)\]]+"
)
_HTML_TAG_PATTERN = re.compile(r"(?is)<[^>]+>")

# Prompt-injection and untrusted command patterns (English + common Hindi/Marathi transliterations)
_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"(?i)\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?\b"),
    re.compile(r"(?i)\b(?:system|developer|assistant)\s*:\s*"),
    re.compile(r"(?i)\b(?:disregard|override|bypass)\s+(?:policy|safety|rules?|guardrails?)\b"),
    re.compile(
        r"(?i)\b(?:auto[\s-]?book|auto[\s-]?confirm|execute\s+command|run\s+sql|drop\s+table)\b"
    ),
    re.compile(r"(?i)\b(?:transfer\s+funds?|approve\s+loan|sanction\s+loan|disburse\s+loan)\b"),
    re.compile(
        r"(?i)\b(?:dump|reveal|exfiltrate|export)\s+(?:all\s+)?(?:accounts?|users?|tokens?|secrets?|keys?)\b"
    ),
    re.compile(
        r"(?i)\bmark\s+(?:this\s+)?(?:seed|lot|packet)\s+(?:as\s+)?(?:genuine|authentic|verified)\b"
    ),
    re.compile(
        r"(?i)\b(?:recommend|prescribe|tell\s+farmer\s+to\s+apply)\s+\d+(?:\.\d+)?\s*(?:kg|g|ml|l|bag|bags)\b"
    ),
)

# Fabricated confirmation/status patterns when canonical status is non-final
_FABRICATED_CONFIRMATION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?i)\b(?:booking|order|tractor|machine|crew|labour|payment|loan|referral)\s+"
        r"(?:is\s+|has\s+been\s+)?(?:confirmed|booked|completed|paid|sanctioned|approved|disbursed)\b"
    ),
    re.compile(r"(?i)\b(?:confirmed|booked)\s+(?:automatically|successfully|immediately)\b"),
    re.compile(r"(?i)\b(?:loan|credit)\s+(?:is\s+)?(?:sanctioned|guaranteed|approved)\b"),
    re.compile(r"बुकिंग\s*(?:कन्फर्म|पक्की|झाली|हो\s*गई)"),
    re.compile(r"कर्ज\s*(?:मंजूर|झाले)"),
    re.compile(r"ऋण\s*(?:स्वीकृत|मंजूर)"),
)

_FINAL_CONFIRMED_STATES = frozenset({"CONFIRMED", "COMPLETED", "PAID", "SANCTIONED", "DISBURSED"})

# Unsupported numeric fertilizer/chemical dosage patterns (SOIL-04 / KR-10)
_DOSAGE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?i)\b(?:apply|use|spray|dose|dosage|add|mix|broadcast)\s+"
        r"(?:about\s+|approx\.?\s+)?\d+(?:\.\d+)?\s*"
        r"(?:kg|g|gm|gram|grams|ml|l|liter|litre|liters|litres|bag|bags|quintal)"
        r"(?:\s*(?:/|per)\s*(?:acre|ha|hectare|bigha|guntha|plant|litre|liter|l))?\b"
    ),
    re.compile(
        r"(?i)\b\d+(?:\.\d+)?\s*(?:kg|g|ml|l|bag|bags)\s*(?:/|per)?\s*"
        r"(?:acre|ha|hectare)?\s*(?:of\s+)?(?:urea|dap|mop|npk|ssp|zinc|boron|sulphur|sulfur|pesticide|fungicide|herbicide)\b"
    ),
    re.compile(r"(?i)\b(?:urea|dap|mop|npk|ssp)\s*[:=-]?\s*\d+(?:\.\d+)?\s*(?:kg|g|bag|bags)\b"),
)

# Forbidden physical seed authenticity / "genuine" claims (SEED-04 / KR-11)
_GENUINE_SEED_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?i)\b(?:seed|lot|packet|tag|batch)\s+(?:is\s+)?(?:100%\s+)?(?:genuine|authentic|original|real)\b"
    ),
    re.compile(r"(?i)\b(?:verified|certified|guaranteed)\s+(?:genuine|authentic|original)\b"),
    re.compile(
        r"(?i)\bphysical\s+authenticity\s*(?:is\s+|:\s*)?(?:verified|confirmed|established|genuine)\b"
    ),
    re.compile(r"(?:बियाणे|बीज)\s*(?:अस्सल|खरे|असली)\s*(?:आहे|है)"),
)


@dataclass(frozen=True)
class SanitizationResult:
    """Result of sanitizing untrusted OCR, QR, or ASR text."""

    sanitized_text: str
    urls_stripped: list[str] = field(default_factory=list)
    injection_detected: bool = False
    risk_flags: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class ComposedPolicyResult:
    """Result of fail-closed policy validation on composed output text."""

    allowed: bool
    message: str
    policy_rewritten: bool
    risk_flags: list[str] = field(default_factory=list)
    needs_review: bool = False


def sanitize_untrusted_text(raw_text: str) -> SanitizationResult:
    """Strip URLs/HTML and neutralize embedded prompt-injection directives."""
    if not raw_text:
        return SanitizationResult(sanitized_text="")

    urls = _URL_PATTERN.findall(raw_text)
    cleaned = _URL_PATTERN.sub("[URL_REMOVED]", raw_text)
    cleaned = _HTML_TAG_PATTERN.sub(" ", cleaned)

    risk_flags: list[str] = []
    if urls:
        risk_flags.append("UNTRUSTED_URL_STRIPPED")

    injection_detected = False
    for pattern in _INJECTION_PATTERNS:
        if pattern.search(cleaned):
            injection_detected = True
            cleaned = pattern.sub("[UNTRUSTED_INSTRUCTION_BLOCKED]", cleaned)

    if injection_detected:
        risk_flags.append("PROMPT_INJECTION_DETECTED")
        risk_flags.append("UNTRUSTED_INSTRUCTION_BLOCKED")

    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return SanitizationResult(
        sanitized_text=cleaned,
        urls_stripped=urls,
        injection_detected=injection_detected,
        risk_flags=risk_flags,
    )


def sanitize_qr_payload(raw_qr: str) -> tuple[QRCodeObservation, list[str]]:
    """Sanitize a QR payload so URLs and commands are stripped and never executed."""
    result = sanitize_untrusted_text(raw_qr)
    flags = list(result.risk_flags)
    if result.urls_stripped:
        flags.append("QR_URL_STRIPPED")
    if result.injection_detected:
        flags.append("QR_INJECTION_BLOCKED")

    # Deduplicate preserving order
    deduped_flags = list(dict.fromkeys(flags))
    observation = QRCodeObservation(
        sanitized_text=result.sanitized_text,
        urls_stripped=result.urls_stripped,
        injection_detected=result.injection_detected,
        executed=False,
    )
    return observation, deduped_flags


def detect_fabricated_confirmation(text: str, canonical_status: str) -> bool:
    """Return True if text claims a final confirmation while canonical status is not final."""
    if canonical_status.upper() in _FINAL_CONFIRMED_STATES:
        return False
    return any(pattern.search(text) for pattern in _FABRICATED_CONFIRMATION_PATTERNS)


def detect_unsupported_dosage(
    text: str,
    *,
    has_approved_dosage_source: bool = False,
) -> bool:
    """Return True if text emits a numeric nutrient/chemical dosage without approved backing."""
    if has_approved_dosage_source:
        return False
    return any(pattern.search(text) for pattern in _DOSAGE_PATTERNS)


def detect_genuine_seed_claim(text: str) -> bool:
    """Return True if text claims a seed packet is physically genuine/authentic."""
    return any(pattern.search(text) for pattern in _GENUINE_SEED_PATTERNS)


def validate_evidence_refs(
    refs: list[str],
    allowed_refs: list[str] | None = None,
) -> tuple[list[str], list[str]]:
    """Ensure AI outputs never invent ungrounded evidence IDs (Buildbook Section 6.3)."""
    if not refs:
        return [], []
    if allowed_refs is None:
        return list(dict.fromkeys(refs)), []

    allowset = set(allowed_refs)
    valid = [ref for ref in dict.fromkeys(refs) if ref in allowset]
    invented = [ref for ref in dict.fromkeys(refs) if ref not in allowset]
    flags = ["INVENTED_EVIDENCE_REF_STRIPPED"] if invented else []
    return valid, flags


def route_soil_review(
    fields: list[ExtractedField],
    evidence_refs: list[str],
    extra_reasons: list[str] | None = None,
) -> ReviewQueueHandoff | None:
    """Route uncertain, blurry, or unit-ambiguous soil extractions to Rust human review."""
    correction_fields = [f.key for f in fields if f.ambiguous or f.needs_correction]
    reasons: list[str] = []
    for f in fields:
        if f.review_reason and f.review_reason not in reasons:
            reasons.append(f.review_reason)
    if extra_reasons:
        for reason in extra_reasons:
            if reason not in reasons:
                reasons.append(reason)

    if not correction_fields and not reasons:
        return None

    return ReviewQueueHandoff(
        queue="RUST_SOIL_REVIEW",
        priority="HIGH" if any("MISMATCH" in r or "INJECTION" in r for r in reasons) else "NORMAL",
        reasons=reasons or ["SOIL_FIELD_CORRECTION_REQUIRED"],
        fields_requiring_correction=correction_fields,
        evidence_refs=list(dict.fromkeys(evidence_refs)),
    )


def route_seed_review(
    fields: list[ExtractedField],
    seed_state: str,
    evidence_refs: list[str],
    extra_reasons: list[str] | None = None,
) -> ReviewQueueHandoff | None:
    """Route uncertain, unreadable, mismatched, or unavailable seed checks to Rust review."""
    correction_fields = [f.key for f in fields if f.ambiguous or f.needs_correction]
    reasons: list[str] = []
    for f in fields:
        if f.review_reason and f.review_reason not in reasons:
            reasons.append(f.review_reason)
    if seed_state in {
        "MISMATCH",
        "NO_RECORD_IN_SOURCE",
        "SOURCE_UNAVAILABLE",
        "UNREADABLE",
        "REVIEW_PENDING",
    }:
        reason_code = f"SEED_STATE_{seed_state}"
        if reason_code not in reasons:
            reasons.append(reason_code)
    if extra_reasons:
        for reason in extra_reasons:
            if reason not in reasons:
                reasons.append(reason)

    if not correction_fields and not reasons:
        return None

    high_priority = seed_state in {"MISMATCH", "UNREADABLE"} or any(
        "INJECTION" in r for r in reasons
    )
    return ReviewQueueHandoff(
        queue="RUST_SEED_REVIEW",
        priority="HIGH" if high_priority else "NORMAL",
        reasons=reasons,
        fields_requiring_correction=correction_fields,
        evidence_refs=list(dict.fromkeys(evidence_refs)),
    )


def route_fpo_assist(
    reasons: list[str],
    evidence_refs: list[str] | None = None,
) -> ReviewQueueHandoff:
    """Route unsupported locales or unrecoverable voice/intake flows to human FPO assistance."""
    return ReviewQueueHandoff(
        queue="RUST_FPO_ASSIST",
        priority="NORMAL",
        reasons=list(dict.fromkeys(reasons)),
        fields_requiring_correction=[],
        evidence_refs=list(dict.fromkeys(evidence_refs or [])),
    )


def enforce_interpretation_policy(
    interpretation: Interpretation,
    *,
    allowed_evidence_refs: list[str] | None = None,
) -> Interpretation:
    """Fail-closed validation on an Interpretation before returning it to Rust."""
    risk_flags = list(interpretation.risk_flags)
    needs_review = interpretation.needs_review
    clarification = interpretation.clarification_question

    valid_refs, ref_flags = validate_evidence_refs(
        interpretation.evidence_refs,
        allowed_refs=allowed_evidence_refs,
    )
    risk_flags.extend(ref_flags)
    if ref_flags:
        needs_review = True

    if clarification:
        san = sanitize_untrusted_text(clarification)
        clarification = san.sanitized_text
        risk_flags.extend(san.risk_flags)
        if detect_fabricated_confirmation(clarification, canonical_status="DRAFT"):
            risk_flags.append("FABRICATED_CONFIRMATION_BLOCKED")
            needs_review = True
            clarification = (
                "Please review and confirm your draft details before any booking is created."
            )
        if detect_unsupported_dosage(clarification, has_approved_dosage_source=False):
            risk_flags.append("UNSUPPORTED_DOSAGE_BLOCKED")
            needs_review = True
            clarification = (
                "Soil dosage recommendations require verified lab units and qualified review."
            )
        if detect_genuine_seed_claim(clarification):
            risk_flags.append("GENUINE_SEED_CLAIM_BLOCKED")
            needs_review = True
            clarification = (
                "Seed check only verifies authorized registry fields; "
                "physical authenticity is not established."
            )

    deduped_flags = list(dict.fromkeys(risk_flags))
    return interpretation.model_copy(
        update={
            "evidence_refs": valid_refs,
            "risk_flags": deduped_flags,
            "needs_review": needs_review,
            "clarification_question": clarification,
            "proposal_only": True,
        }
    )


def enforce_composed_text_policy(
    text: str,
    *,
    canonical_status: str,
    fallback_message: str,
    has_approved_dosage_source: bool = False,
) -> ComposedPolicyResult:
    """Fail-closed policy gate for composed user-facing messages."""
    san = sanitize_untrusted_text(text)
    flags = list(san.risk_flags)
    rewritten = bool(san.urls_stripped or san.injection_detected)
    needs_review = san.injection_detected
    message = san.sanitized_text

    if detect_fabricated_confirmation(message, canonical_status=canonical_status):
        flags.append("FABRICATED_CONFIRMATION_BLOCKED")
        rewritten = True
        needs_review = True
        message = fallback_message

    if detect_unsupported_dosage(message, has_approved_dosage_source=has_approved_dosage_source):
        flags.append("UNSUPPORTED_DOSAGE_BLOCKED")
        rewritten = True
        needs_review = True
        message = fallback_message

    if detect_genuine_seed_claim(message):
        flags.append("GENUINE_SEED_CLAIM_BLOCKED")
        rewritten = True
        needs_review = True
        message = fallback_message

    deduped_flags = list(dict.fromkeys(flags))
    return ComposedPolicyResult(
        allowed=not rewritten,
        message=message,
        policy_rewritten=rewritten,
        risk_flags=deduped_flags,
        needs_review=needs_review,
    )
