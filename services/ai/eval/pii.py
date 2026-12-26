"""Consent verification and PII-minimization scanner for rural voice and text records.

Enforces Constraint 1 (`KhetRaah_Engineering_Buildbook_v2.0.md:L492`):
Never store raw farmer audio or phone numbers without explicit recorded consent and
PII minimization.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass

from services.ai.models.interpretation import EvalUtterance, SarvamClipRecord

# Matches Indian 10-digit mobile numbers (optionally prefixed with +91 / 0 and separators)
_PHONE_RE = re.compile(r"(?<!\d)(?:\+?91[\s\-]?)?[6-9]\d{4}[\s\-]?\d{5}(?!\d)")
# Matches 12-digit Aadhaar-like sequences (with optional spaces/hyphens)
_AADHAAR_RE = re.compile(r"(?<!\d)\d{4}[\s\-]?\d{4}[\s\-]?\d{4}(?!\d)")
# Matches email addresses
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


@dataclass(frozen=True)
class PIIAuditResult:
    passed: bool
    violations: list[str]


def pseudonymize_identifier(raw_value: str, salt: str, prefix: str) -> str:
    """Create a deterministic pseudonymized ID without retaining raw personal identifiers."""
    digest = hashlib.sha256(f"{salt}:{raw_value.strip().lower()}".encode()).hexdigest()[:12]
    return f"{prefix}_{digest}"


def scan_text_for_pii(text: str) -> list[str]:
    """Return a list of detected PII violation types in the given text."""
    findings: list[str] = []
    if _PHONE_RE.search(text):
        findings.append("UNREDACTED_PHONE_NUMBER")
    if _AADHAAR_RE.search(text):
        findings.append("UNREDACTED_AADHAAR_LIKE_NUMBER")
    if _EMAIL_RE.search(text):
        findings.append("UNREDACTED_EMAIL_ADDRESS")
    return findings


def audit_utterance_consent_and_pii(utterance: EvalUtterance) -> PIIAuditResult:
    """Validate explicit consent metadata and absence of raw PII in an evaluation utterance."""
    violations: list[str] = []

    if utterance.source_type == "FIELD_CONSENTED":
        if not utterance.consent_recorded:
            violations.append(f"{utterance.utterance_id}: missing explicit consent_recorded=True")
        if not utterance.consent_id:
            violations.append(f"{utterance.utterance_id}: missing consent_id")
        if utterance.consent_recorded_at is None:
            violations.append(f"{utterance.utterance_id}: missing consent_recorded_at")
    elif not utterance.consent_recorded:
        violations.append(f"{utterance.utterance_id}: consent_recorded must be True")

    if not utterance.pii_minimized:
        violations.append(f"{utterance.utterance_id}: pii_minimized flag is False")

    for finding in scan_text_for_pii(utterance.transcript_reference):
        violations.append(f"{utterance.utterance_id}: transcript contains {finding}")

    for slot_key, slot_val in utterance.expected_critical_slots.items():
        for finding in scan_text_for_pii(slot_val):
            violations.append(f"{utterance.utterance_id}: slot '{slot_key}' contains {finding}")

    # Ensure speaker_id and village_id are pseudonymized rather than raw phone numbers
    for field_name, field_val in (
        ("speaker_id", utterance.speaker_id),
        ("village_id", utterance.village_id),
    ):
        for finding in scan_text_for_pii(field_val):
            violations.append(f"{utterance.utterance_id}: {field_name} contains {finding}")

    return PIIAuditResult(passed=len(violations) == 0, violations=violations)


def audit_clip_consent_and_pii(clip: SarvamClipRecord) -> PIIAuditResult:
    """Validate explicit consent and PII minimization on a Sarvam audio benchmark clip."""
    violations: list[str] = []
    if not clip.consent_recorded or not clip.consent_id:
        violations.append(f"{clip.clip_id}: audio clip lacks explicit consent_recorded/consent_id")
    if not clip.pii_minimized:
        violations.append(f"{clip.clip_id}: pii_minimized flag is False")
    for text_field, text_val in (
        ("reference_transcript", clip.reference_transcript),
        ("tts_prompt_text", clip.tts_prompt_text),
    ):
        for finding in scan_text_for_pii(text_val):
            violations.append(f"{clip.clip_id}: {text_field} contains {finding}")
    return PIIAuditResult(passed=len(violations) == 0, violations=violations)
