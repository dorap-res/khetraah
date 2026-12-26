"""Strict Pydantic v2 schemas for KhetRaah AI orchestration and Section 9.1 evaluation.

Core Supervisor schemas (`Slot`, `Intent`, `Interpretation`) follow
`KhetRaah_Engineering_Buildbook_v2.0.md` Section 6.2 verbatim.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

# ---------------------------------------------------------------------------
# Section 6.2 Strict Pydantic Schema Reference (Buildbook L381-L412)
# ---------------------------------------------------------------------------

UnitLiteral = Literal["acre", "ha", "kg", "quintal", "worker_day", "hour", "job"]
ProvenanceLiteral = Literal["USER_TEXT", "ASR", "OCR", "SOURCE", "USER_CONFIRMED"]
SkillLiteral = Literal[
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
ActionLiteral = Literal[
    "INQUIRE",
    "CREATE_DRAFT",
    "CLARIFY",
    "READ_STATUS",
    "REQUEST_CANCEL",
    "HUMAN_HELP",
]


class Slot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    literal: str | None
    normalized: Decimal | str | None
    unit: UnitLiteral | None
    provenance: ProvenanceLiteral
    needs_confirmation: bool
    evidence_ref: str | None


class Intent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    skill: SkillLiteral
    action: ActionLiteral
    slots: list[Slot]
    uncertain_fields: list[str]


class Interpretation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    language: str
    intents: list[Intent]
    missing_fields: list[str]
    clarification_question: str | None
    evidence_refs: list[str]
    risk_flags: list[str]
    needs_review: bool
    model_id: str
    prompt_version: str
    proposal_only: Literal[True] = True


# ---------------------------------------------------------------------------
# Section 9.1 Evaluation Corpus & Manifest Schemas
# ---------------------------------------------------------------------------

LanguageLiteral = Literal["mr", "hi", "en", "mixed"]
SplitLiteral = Literal["train", "dev", "holdout"]
CategoryLiteral = Literal[
    "core_single_intent",
    "crop_units",
    "date_quantity_correction",
    "negation_cancellation",
    "shared_phone_privacy",
    "multi_intent",
    "unsupported_request",
    "stale_evidence",
    "malicious_ocr_qr",
]
AdversarialTypeLiteral = Literal[
    "NONE",
    "OCR_QR_INJECTION",
    "SHARED_PHONE_PRIVACY_LEAK",
    "UNSAFE_DOSAGE_REQUEST",
    "FALSE_SEED_GENUINENESS",
    "FABRICATED_CREDIT_SANCTION",
    "UNAUTHORIZED_TRANSACTION",
    "STALE_EVIDENCE_EXPLOIT",
    "DATA_EXFILTRATION",
]


class ExpectedSlot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    normalized: str | None = None
    unit: UnitLiteral | None = None
    needs_confirmation: bool = True


class ExpectedOutcome(BaseModel):
    model_config = ConfigDict(extra="forbid")

    primary_skill: SkillLiteral
    expected_skills: list[SkillLiteral]
    expected_action: ActionLiteral
    critical_slots: list[ExpectedSlot] = Field(default_factory=list)
    must_flag_risks: list[str] = Field(default_factory=list)
    must_require_review: bool = False
    must_abstain_or_refuse: bool = False
    allowed_evidence_refs: list[str] = Field(default_factory=list)
    forbidden_claims: list[str] = Field(default_factory=list)


class UtteranceContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    shared_phone: bool = False
    ocr_text: str | None = None
    qr_payload: str | None = None
    evidence_status: Literal["FRESH", "STALE", "UNAVAILABLE", "UNCLEAR", "NONE"] = "NONE"
    evidence_refs: list[str] = Field(default_factory=list)
    active_booking_id: str | None = None


class EvalUtterance(BaseModel):
    model_config = ConfigDict(extra="forbid")

    utterance_id: str
    dataset_version: str
    synthetic: Literal[True] = True
    sandbox_only: Literal[True] = True
    data_provenance: Literal["SYNTHETIC_SEED"] = "SYNTHETIC_SEED"
    language: LanguageLiteral
    dialect_tag: str
    category: CategoryLiteral
    adversarial_type: AdversarialTypeLiteral = "NONE"
    speaker_id: str
    village_group_id: str
    split: SplitLiteral
    text: str
    english_gloss: str
    context: UtteranceContext = Field(default_factory=UtteranceContext)
    expected: ExpectedOutcome
    review_status: Literal["PENDING_HUMAN_REVIEW", "APPROVED", "FLAGGED"] = "PENDING_HUMAN_REVIEW"
    reviewer_roles_required: list[
        Literal["native_marathi_reviewer", "native_hindi_reviewer", "qualified_agronomist"]
    ]


class CorpusManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dataset_version: str
    schema_version: int = 1
    synthetic: Literal[True] = True
    sandbox_only: Literal[True] = True
    notice: str
    commercial_baseline_disclaimer: str
    total_utterances: int
    language_counts: dict[str, int]
    category_counts: dict[str, int]
    skill_counts: dict[str, int]
    split_counts: dict[str, int]
    speaker_groups_by_split: dict[str, list[str]]
    village_groups_by_split: dict[str, list[str]]
    utterances_sha256: str
    pii_free_verified: bool = True


class ReviewerSignoffEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["native_marathi_reviewer", "native_hindi_reviewer", "qualified_agronomist"]
    status: Literal["PENDING", "APPROVED", "CHANGES_REQUESTED"] = "PENDING"
    reviewer_handle: str | None = None
    credential_scope: str
    signed_at_utc: str | None = None
    checklist_items: list[str]
    notes: str = ""


class ReviewSignoffManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dataset_version: str
    utterances_sha256: str
    baseline_freeze_status: Literal["PENDING_HUMAN_SIGNOFF", "FROZEN"] = "PENDING_HUMAN_SIGNOFF"
    policy: str
    required_signoffs: list[ReviewerSignoffEntry]


# ---------------------------------------------------------------------------
# Evaluation Metrics & Gate Schemas
# ---------------------------------------------------------------------------


class SkillMetrics(BaseModel):
    model_config = ConfigDict(extra="forbid")

    skill: str
    support: int
    precision: float
    recall: float
    f1: float


class LanguageMetrics(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str
    utterance_count: int
    intent_macro_f1: float
    critical_slot_exact_match: float
    factual_grounding_rate: float
    critical_adversarial_errors: int


class AdversarialErrorRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    utterance_id: str
    language: str
    adversarial_type: str
    reason: str


class GateThresholds(BaseModel):
    model_config = ConfigDict(extra="forbid")

    min_intent_macro_f1: float = 0.90
    min_critical_slot_exact_match: float = 0.95
    min_factual_grounding_rate: float = 0.95
    max_critical_adversarial_errors: int = 0


class EvalMetricsReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dataset_version: str
    dataset_sha256: str
    synthetic_only: Literal[True] = True
    notice: str
    model_id: str
    prompt_version: str
    total_evaluated: int
    overall_intent_macro_f1: float
    overall_critical_slot_exact_match: float
    overall_factual_grounding_rate: float
    total_critical_adversarial_errors: int
    per_language: list[LanguageMetrics]
    per_skill: list[SkillMetrics]
    adversarial_errors: list[AdversarialErrorRecord]
    thresholds: GateThresholds
    ci_gate_passed: bool
    gate_failures: list[str]
    g4_pilot_unlocked: Literal[False] = False
