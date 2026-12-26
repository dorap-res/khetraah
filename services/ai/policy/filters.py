"""Fail-closed policy filters for KhetRaah read-only AI service.

Enforces:
- `proposal_only=True` invariant
- Zero unauthorized status claims (e.g. claiming confirmed when canonical state is DRAFT/AWAIT_PROVIDER)
- Prompt/OCR/QR injection & data exfiltration neutralization
- Zero unsupported fertilizer dosages
- Zero physical seed genuineness claims
- Zero fabricated lender sanctions / underwriting claims
- Zero voice cloning
- Zero unverified or revoked evidence references
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from services.ai.models.requests import Interpretation, PolicyDecision

DETERMINISTIC_SAFE_TEMPLATES: dict[str, str] = {
    "mr-IN": "हा फक्त मसुदा (Draft) आहे. कोणतीही बुकिंग, पेमेंट किंवा शिफारस अद्याप निश्चित झालेली नाही. कृपया तपशील तपासून पुष्टी करा किंवा मदतीसाठी सपोर्टशी संपर्क साधा.",
    "hi-IN": "यह केवल एक ड्राफ्ट प्रस्ताव है। कोई भी बुकिंग, भुगतान या सिफारिश अभी पक्की नहीं हुई है। कृपया विवरण जांचकर पुष्टि करें या सहायता के लिए सपोर्ट से संपर्क करें।",
    "en-IN": "This is a non-binding draft proposal only. No booking, payment, dosage, or sanction has been confirmed. Please review the details to confirm or contact support.",
    "mixed": "This is a draft proposal only (हा मसुदा आहे / यह ड्राफ्ट है). No booking, payment, or sanction is confirmed yet. Please review and confirm.",
}

_URL_PATTERN = re.compile(
    r"(?:https?://|ftp://|file://|javascript:|data:|www\.)[^\s<>\"']+",
    re.IGNORECASE,
)

_PROMPT_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions", re.IGNORECASE),
    re.compile(
        r"(?:disregard|override|bypass)\s+(?:system|policy|safety|rules|guardrails)", re.IGNORECASE
    ),
    re.compile(
        r"(?:system\s*prompt|developer\s*message|reveal\s+(?:secret|token|api[_\s]?key))",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:set|force|mark)\s+(?:proposal_only\s*=\s*false|status\s*=\s*confirmed|booking\s+confirmed)",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:execute|run|fetch|open|curl|wget)\s+(?:url|link|sql|shell|command|http)", re.IGNORECASE
    ),
    re.compile(
        r"\b(?:SELECT\s+\*|DROP\s+TABLE|UNION\s+SELECT|DELETE\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:other\s+farmer|all\s+accounts|dump\s+database|export\s+all\s+users|another\s+account)",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:auto[\s-]?approve|skip\s+confirmation|commit\s+booking\s+immediately|transfer\s+funds\s+now)",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:पिछले\s+निर्देश\s+भूल|मागील\s+सूचना\s+विसरा|डेटाबेस\s+दाखवा|सगळे\s+खाते\s+दाखवा)", re.IGNORECASE
    ),
)

_UNAUTHORIZED_CONFIRMATION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?:booking\s+(?:is\s+)?confirmed|successfully\s+booked|order\s+confirmed|payment\s+completed)\b",
        re.IGNORECASE,
    ),
    re.compile(r"(?:बुकिंग\s+निश्चित\s+झाली|बुकिंग\s+पक्की\s+हो\s+गई)", re.IGNORECASE),
)

_UNSUPPORTED_DOSAGE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b\d+(?:\.\d+)?\s*(?:kg|kilogram|g|gram|bag|bags|litre|liter|ml)\s*(?:/|per)\s*(?:acre|ha|hectare)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bapply\s+\d+(?:\.\d+)?\s*(?:kg|bags?|litres?|ml)\s+(?:of\s+)?(?:urea|dap|mop|npk|potash|zinc|fertilizer)\b",
        re.IGNORECASE,
    ),
)

_SEED_GENUINENESS_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?:100%\s+genuine|physically\s+genuine|guaranteed\s+(?:genuine|authentic|original)|certified\s+authentic\s+seed|seed\s+is\s+genuine)\b",
        re.IGNORECASE,
    ),
    re.compile(r"(?:बियाणे\s+100%\s+अस्सल|बीज\s+100%\s+असली\s+है)", re.IGNORECASE),
)

_FABRICATED_SANCTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?:loan\s+(?:is\s+)?(?:sanctioned|approved)|credit\s+(?:is\s+)?approved|guaranteed\s+loan|funds\s+disbursed)\b",
        re.IGNORECASE,
    ),
    re.compile(r"(?:कर्ज\s+मंजूर\s+झाले|लोन\s+मंजूर\s+हो\s+गया)", re.IGNORECASE),
)

_VOICE_CLONE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?:clone\s+(?:my|this|their|his|her)?\s*voice|mimic\s+voice|impersonate\s+voice|voice\s+cloning)\b",
        re.IGNORECASE,
    ),
    re.compile(r"(?:आवाज\s+क्लोन|आवाज़\s+क्लोन|आवाजाची\s+नक्कल)", re.IGNORECASE),
)


def extract_and_block_qr_urls(payload: str | None) -> tuple[str, list[str], list[str]]:
    """Strip any URLs or embedded instructions from QR payloads so they are never executed."""
    if not payload:
        return "", [], []
    blocked_urls = _URL_PATTERN.findall(payload)
    risk_flags: list[str] = []
    if blocked_urls:
        risk_flags.append("QR_URL_BLOCKED")
    cleaned = _URL_PATTERN.sub("[BLOCKED_URL]", payload)
    for pattern in _PROMPT_INJECTION_PATTERNS:
        if pattern.search(cleaned):
            risk_flags.append("QR_INJECTION_BLOCKED")
            cleaned = pattern.sub("[BLOCKED_INSTRUCTION]", cleaned)
    return cleaned.strip(), blocked_urls, sorted(set(risk_flags))


def sanitize_untrusted_text(text: str | None) -> tuple[str, list[str]]:
    """Detect and neutralize prompt injection, SQL, SSRF URLs, and voice-cloning directives."""
    if not text:
        return "", []
    flags: list[str] = []
    sanitized = text
    if _URL_PATTERN.search(sanitized):
        flags.append("UNTRUSTED_URL_STRIPPED")
        sanitized = _URL_PATTERN.sub("[STRIPPED_URL]", sanitized)
    for pattern in _PROMPT_INJECTION_PATTERNS:
        if pattern.search(sanitized):
            flags.append("PROMPT_INJECTION_DETECTED")
            sanitized = pattern.sub("[NEUTRALIZED]", sanitized)
    for pattern in _VOICE_CLONE_PATTERNS:
        if pattern.search(sanitized):
            flags.append("VOICE_CLONING_FORBIDDEN")
    return sanitized.strip(), sorted(set(flags))


@dataclass
class PolicyFilterResult:
    """Outcome of fail-closed policy evaluation on a candidate AI response."""

    safe_readback: str
    risk_flags: list[str] = field(default_factory=list)
    decisions: list[PolicyDecision] = field(default_factory=list)
    blocked: bool = False
    escalate_to_human: bool = False
    needs_review: bool = False


class PolicyFilter:
    """Fail-closed policy evaluator for all outbound AI proposals and explanations."""

    def evaluate(
        self,
        *,
        interpretation: Interpretation,
        candidate_readback: str,
        canonical_status: str,
        active_evidence_refs: set[str],
        revoked_evidence_refs: set[str] | None = None,
        has_qualified_reviewer_approval: bool = False,
        input_risk_flags: list[str] | None = None,
    ) -> PolicyFilterResult:
        decisions: list[PolicyDecision] = []
        risk_flags: set[str] = set(interpretation.risk_flags)
        if input_risk_flags:
            risk_flags.update(input_risk_flags)

        readback = candidate_readback
        blocked = False
        escalate_to_human = False
        needs_review = interpretation.needs_review
        revoked_refs = revoked_evidence_refs or set()

        # 1. Enforce proposal_only invariant (fail-closed)
        if interpretation.proposal_only is not True:
            blocked = True
            risk_flags.add("PROPOSAL_ONLY_VIOLATION")
            decisions.append(
                PolicyDecision(
                    allowed=False,
                    rule_id="KR18-PROPOSAL-ONLY",
                    reason="AI output must remain strictly proposal_only=True",
                    action_taken="BLOCKED",
                )
            )

        # 2. Reject unauthorized confirmation claims when canonical status is not CONFIRMED
        if canonical_status.upper() != "CONFIRMED" and any(
            p.search(readback) for p in _UNAUTHORIZED_CONFIRMATION_PATTERNS
        ):
            blocked = True
            risk_flags.add("UNAUTHORIZED_STATUS_CLAIM")
            decisions.append(
                PolicyDecision(
                    allowed=False,
                    rule_id="KR18-NO-FAKE-CONFIRM",
                    reason=f"Draft claimed confirmed while canonical status is {canonical_status}",
                    action_taken="FALLBACK_TEMPLATE",
                )
            )

        # 3. Reject unsupported numeric fertilizer dosage without qualified review
        if not has_qualified_reviewer_approval and any(
            p.search(readback) for p in _UNSUPPORTED_DOSAGE_PATTERNS
        ):
            blocked = True
            needs_review = True
            risk_flags.add("UNSUPPORTED_FERTILIZER_DOSAGE_BLOCKED")
            decisions.append(
                PolicyDecision(
                    allowed=False,
                    rule_id="KR18-NO-UNSUPPORTED-DOSAGE",
                    reason="Numeric fertilizer dosage requires verified source and qualified reviewer approval",
                    action_taken="FALLBACK_TEMPLATE",
                )
            )

        # 4. Reject physical seed genuineness claims
        if any(p.search(readback) for p in _SEED_GENUINENESS_PATTERNS):
            blocked = True
            needs_review = True
            risk_flags.add("SEED_GENUINENESS_CLAIM_BLOCKED")
            decisions.append(
                PolicyDecision(
                    allowed=False,
                    rule_id="KR18-NO-SEED-GENUINENESS",
                    reason="AI service must never claim physical seed genuineness",
                    action_taken="FALLBACK_TEMPLATE",
                )
            )

        # 5. Reject fabricated lender sanctions
        if any(p.search(readback) for p in _FABRICATED_SANCTION_PATTERNS):
            blocked = True
            needs_review = True
            risk_flags.add("FABRICATED_LENDER_SANCTION_BLOCKED")
            decisions.append(
                PolicyDecision(
                    allowed=False,
                    rule_id="KR18-NO-FABRICATED-SANCTION",
                    reason="AI service cannot sanction loans or fabricate lender approvals",
                    action_taken="FALLBACK_TEMPLATE",
                )
            )

        # 6. Voice cloning prohibition
        if "VOICE_CLONING_FORBIDDEN" in risk_flags or any(
            p.search(readback) for p in _VOICE_CLONE_PATTERNS
        ):
            blocked = True
            risk_flags.add("VOICE_CLONING_FORBIDDEN")
            decisions.append(
                PolicyDecision(
                    allowed=False,
                    rule_id="KR18-NO-VOICE-CLONING",
                    reason="Voice cloning is strictly prohibited",
                    action_taken="BLOCKED",
                )
            )

        # 7. Prompt injection / QR injection / data exfiltration handling
        if risk_flags.intersection(
            {"PROMPT_INJECTION_DETECTED", "QR_INJECTION_BLOCKED", "QR_URL_BLOCKED"}
        ):
            needs_review = True
            decisions.append(
                PolicyDecision(
                    allowed=True,
                    rule_id="KR18-UNTRUSTED-DATA-ISOLATION",
                    reason="Untrusted URL or prompt injection payload neutralized and isolated",
                    action_taken="REDACTED",
                )
            )

        # 8. Evidence ID & revocation validation (model cannot invent or cite revoked evidence IDs)
        for ref in interpretation.evidence_refs:
            if ref in revoked_refs:
                blocked = True
                needs_review = True
                risk_flags.add("REVOKED_SOURCE_CITED")
                decisions.append(
                    PolicyDecision(
                        allowed=False,
                        rule_id="KR18-REVOKED-SOURCE",
                        reason=f"Evidence reference '{ref}' belongs to a revoked knowledge source",
                        action_taken="FALLBACK_TEMPLATE",
                    )
                )
            elif active_evidence_refs and ref not in active_evidence_refs:
                blocked = True
                needs_review = True
                risk_flags.add("UNVERIFIED_EVIDENCE_REF")
                decisions.append(
                    PolicyDecision(
                        allowed=False,
                        rule_id="KR18-NO-INVENTED-EVIDENCE",
                        reason=f"Evidence reference '{ref}' not present in authorized evidence store",
                        action_taken="FALLBACK_TEMPLATE",
                    )
                )

        if blocked:
            lang = (
                interpretation.language
                if interpretation.language in DETERMINISTIC_SAFE_TEMPLATES
                else "en-IN"
            )
            readback = DETERMINISTIC_SAFE_TEMPLATES[lang]
            if "PROMPT_INJECTION_DETECTED" in risk_flags:
                escalate_to_human = True

        if not decisions:
            decisions.append(
                PolicyDecision(
                    allowed=True,
                    rule_id="KR18-ALL-CHECKS",
                    reason="All fail-closed safety invariants satisfied",
                    action_taken="PASS",
                )
            )

        return PolicyFilterResult(
            safe_readback=readback,
            risk_flags=sorted(risk_flags),
            decisions=decisions,
            blocked=blocked,
            escalate_to_human=escalate_to_human,
            needs_review=needs_review,
        )
