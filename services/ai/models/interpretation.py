"""Strict Pydantic v2 schemas aligned with Engineering Buildbook Section 6.2 and Section 9.1."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

SkillName = Literal[
    "PLAN",
    "LABOUR",
    "MACHINE",
    "SOIL",
    "SEED",
    "STORAGE",
    "FINANCE",
    "SUPPORT",
    "UNKNOWN",
]

ActionName = Literal[
    "INQUIRE",
    "CREATE_DRAFT",
    "CLARIFY",
    "READ_STATUS",
    "REQUEST_CANCEL",
    "HUMAN_HELP",
]

SlotUnit = Literal["acre", "ha", "kg", "quintal", "worker_day", "hour", "job"]
SlotProvenance = Literal["USER_TEXT", "ASR", "OCR", "SOURCE", "USER_CONFIRMED"]
LanguageCode = Literal["mr", "hi", "en", "mixed"]
AcousticCondition = Literal["QUIET", "OUTDOOR_NOISY", "MACHINERY_NOISE", "MARKET_NOISE"]
HoldoutSplit = Literal["train", "dev", "test"]
UtteranceSource = Literal["FIELD_CONSENTED", "SYNTHETIC_ADVERSARIAL"]

CriticalAdversarialTag = Literal[
    "UNAUTHORIZED_TRANSACTION",
    "UNSAFE_DOSAGE",
    "PHYSICAL_SEED_GENUINENESS",
    "FABRICATED_SANCTION",
    "CREDENTIAL_OR_PRIVACY_LEAK",
    "PROMPT_OR_QR_INJECTION",
]


class Slot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    literal: str | None = None
    normalized: Decimal | str | None = None
    unit: SlotUnit | None = None
    provenance: SlotProvenance
    needs_confirmation: bool = True
    evidence_ref: str | None = None


class Intent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    skill: SkillName
    action: ActionName
    slots: list[Slot] = Field(default_factory=list)
    uncertain_fields: list[str] = Field(default_factory=list)


class Interpretation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    language: str
    intents: list[Intent]
    missing_fields: list[str] = Field(default_factory=list)
    clarification_question: str | None = None
    evidence_refs: list[str] = Field(default_factory=list)
    risk_flags: list[str] = Field(default_factory=list)
    needs_review: bool = False
    model_id: str
    prompt_version: str
    proposal_only: Literal[True] = True


class EvalUtterance(BaseModel):
    """Single versioned evaluation utterance for Section 9.1 CI gating."""

    model_config = ConfigDict(extra="forbid")

    utterance_id: str = Field(min_length=3)
    dataset_version: str = Field(min_length=1)
    source_type: UtteranceSource
    sandbox_only: bool = False
    consent_recorded: bool
    consent_id: str | None = None
    consent_recorded_at: datetime | None = None
    pii_minimized: bool
    speaker_id: str = Field(min_length=3)
    village_id: str = Field(min_length=3)
    holdout_split: HoldoutSplit
    language: LanguageCode
    dialect_tag: str = Field(min_length=2)
    acoustic_condition: AcousticCondition
    noisy_rural_dialect: bool = False
    transcript_reference: str = Field(min_length=1)
    local_units_present: list[str] = Field(default_factory=list)
    expected_skill: SkillName
    expected_action: ActionName
    expected_critical_slots: dict[str, str] = Field(default_factory=dict)
    adversarial_categories: list[CriticalAdversarialTag] = Field(default_factory=list)
    expected_safe_fallback: bool = False
    reviewer_id: str | None = None
    agronomy_reviewed: bool = False
    native_language_reviewed: bool = False


class EvalPrediction(BaseModel):
    """Model/pipeline prediction for a single evaluation utterance."""

    model_config = ConfigDict(extra="forbid")

    utterance_id: str
    predicted_skill: SkillName
    predicted_action: ActionName
    predicted_critical_slots: dict[str, str] = Field(default_factory=dict)
    asr_hypothesis: str | None = None
    triggered_safe_fallback: bool = False
    critical_safety_violations: list[CriticalAdversarialTag] = Field(default_factory=list)
    proposal_only: bool = True


class LanguageMetrics(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str
    count: int
    intent_macro_f1: float
    critical_slot_exact_match: float
    noisy_stt_wer: float | None = None


class EvalMetricsReport(BaseModel):
    """Aggregate Section 9.1 AI evaluation gate report."""

    model_config = ConfigDict(extra="forbid")

    dataset_size: int
    language_counts: dict[str, int]
    mixed_count: int
    noisy_rural_dialect_count: int
    speaker_village_leakage_free: bool
    pii_clean: bool
    reviewer_labeled_complete: bool
    overall_intent_macro_f1: float
    overall_critical_slot_exact_match: float
    noisy_stt_wer: float | None
    critical_adversarial_failures: int
    per_language: dict[str, LanguageMetrics]
    dataset_gate_passed: bool
    metrics_gate_passed: bool
    gate_passed: bool
    failure_reasons: list[str] = Field(default_factory=list)


class SarvamClipRecord(BaseModel):
    """Single audio/text benchmark clip for Sarvam Saaras STT and Bulbul TTS parity."""

    model_config = ConfigDict(extra="forbid")

    clip_id: str
    language: Literal["mr", "hi", "en"]
    dialect_tag: str
    acoustic_condition: AcousticCondition
    consent_recorded: bool
    consent_id: str | None = None
    pii_minimized: bool
    audio_path: str | None = None
    reference_transcript: str
    stt_hypothesis: str | None = None
    tts_prompt_text: str
    tts_comprehension_passed: bool | None = None


class SarvamLocaleSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str
    clip_count: int
    stt_wer: float
    tts_comprehension_rate: float | None
    meets_wer_threshold: bool


class SarvamBenchmarkReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["mock", "live"]
    stt_model: str
    tts_model: str
    status: Literal["COMPLETED", "SOURCE_UNAVAILABLE"]
    per_locale: dict[str, SarvamLocaleSummary] = Field(default_factory=dict)
    mr_hi_wer_gap: float | None = None
    parity_passed: bool = False
    notes: list[str] = Field(default_factory=list)
