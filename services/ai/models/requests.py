"""Strict Pydantic v2 contracts for the KhetRaah read-only AI service.

All schemas forbid extra fields (`extra="forbid"`) and lock `proposal_only` to `True`.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator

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
ModalityLiteral = Literal["TEXT", "VOICE", "IMAGE", "PDF", "BUTTON"]
RoleLiteral = Literal["FARMER", "FPO_DELEGATE", "PROVIDER", "REVIEWER", "OPS"]


class SeedVerificationState(StrEnum):
    """Typed seed verification states per SEED-04 (never claims physical genuineness)."""

    MATCH_FOUND = "MATCH_FOUND"
    MISMATCH = "MISMATCH"
    NO_RECORD_IN_SOURCE = "NO_RECORD_IN_SOURCE"
    SOURCE_UNAVAILABLE = "SOURCE_UNAVAILABLE"
    UNREADABLE = "UNREADABLE"
    REVIEW_PENDING = "REVIEW_PENDING"


class Slot(BaseModel):
    """Typed slot preserving original literal, normalized value, unit, and provenance."""

    model_config = ConfigDict(extra="forbid")

    key: str
    literal: str | None
    normalized: Decimal | str | None
    unit: UnitLiteral | None
    provenance: ProvenanceLiteral
    needs_confirmation: bool
    evidence_ref: str | None


class Intent(BaseModel):
    """Single detected intent within a farmer turn."""

    model_config = ConfigDict(extra="forbid")

    skill: SkillLiteral
    action: ActionLiteral
    slots: list[Slot]
    uncertain_fields: list[str]


class Interpretation(BaseModel):
    """Canonical structured interpretation returned by the read-only AI service."""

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


class ToolScopeToken(BaseModel):
    """Short-lived token scoping all read-only Rust backend tool calls."""

    model_config = ConfigDict(extra="forbid")

    token_id: str
    account_id: str
    task_id: str | None = None
    purpose: str
    role: RoleLiteral = "FARMER"
    locale: str = "mr-IN"
    region: str = "MH"
    crop: str | None = None
    allowed_tools: list[str]
    max_tool_calls: int = Field(default=3, ge=1, le=5)
    expires_at: datetime
    signature: str


class MediaRef(BaseModel):
    """Sanitized private media reference (never a raw public URL or arbitrary filesystem path)."""

    model_config = ConfigDict(extra="forbid")

    media_id: str
    mime_type: str
    sha256: str
    scan_status: Literal["CLEAN", "QUARANTINED", "PENDING"] = "CLEAN"
    purpose: Literal["VOICE_NOTE", "SOIL_CARD", "SEED_PACKET", "WAREHOUSE_DOC", "OTHER"]
    audio_duration_seconds: float | None = Field(default=None, ge=0.0, le=120.0)
    blur_score: float | None = Field(default=None, ge=0.0, le=1.0)
    ocr_text_override: str | None = None
    transcript_override: str | None = None
    qr_payload: str | None = None

    @field_validator("media_id")
    @classmethod
    def _validate_media_id(cls, value: str) -> str:
        lowered = value.lower()
        if any(
            bad in lowered
            for bad in ("http://", "https://", "file://", "..", "/etc/", "javascript:")
        ):
            raise ValueError("media_id must be a sanitized object key, not a URL or file path")
        return value


class InterpretRequest(BaseModel):
    """Inbound read-only interpretation request from the Rust ingress worker."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID = Field(default_factory=uuid4)
    account_id: str
    modality: ModalityLiteral = "TEXT"
    language_hint: str | None = None
    text: str | None = None
    media_refs: list[MediaRef] = Field(default_factory=list)
    plot_id: str | None = None
    plot_label: str | None = None
    crop_declared: str | None = None
    region: str = "MH"
    ambiguity_turns: int = Field(default=0, ge=0, le=10)
    wants_tts: bool = False
    canonical_status: str = "DRAFT"
    tool_token: ToolScopeToken
    proposal_only: Literal[True] = True


class EvidenceCitation(BaseModel):
    """Source-grounded evidence citation returned alongside explanations."""

    model_config = ConfigDict(extra="forbid")

    evidence_ref: str
    source_id: str
    source_version: str
    publisher_url: str
    issued_at: str
    snippet: str
    trust_axis: Literal["OFFICIAL_SOURCE", "QUALIFIED_REVIEWER", "USER_CONFIRMED", "TENTATIVE_OCR"]
    historical: bool = False


class DraftProposal(BaseModel):
    """Typed non-binding draft proposal returned to Rust for explicit user confirmation."""

    model_config = ConfigDict(extra="forbid")

    draft_id: str
    skill: SkillLiteral
    action: ActionLiteral
    summary: str
    slots: list[Slot]
    missing_fields: list[str]
    uncertain_fields: list[str]
    requires_explicit_confirmation: Literal[True] = True
    proposal_only: Literal[True] = True
    metadata: dict[str, str | int | float | bool | None] = Field(default_factory=dict)


class PolicyDecision(BaseModel):
    """Audit record of a fail-closed policy filter evaluation."""

    model_config = ConfigDict(extra="forbid")

    allowed: bool
    rule_id: str
    reason: str
    action_taken: Literal["PASS", "REDACTED", "FALLBACK_TEMPLATE", "ESCALATE_HUMAN", "BLOCKED"]


class ComposedResponse(BaseModel):
    """Complete read-only response from the LangGraph supervisor."""

    model_config = ConfigDict(extra="forbid")

    interpretation: Interpretation
    drafts: list[DraftProposal]
    citations: list[EvidenceCitation]
    readback_text: str
    tts_audio_b64: str | None = None
    tts_fallback_mode: Literal["NONE", "TEXT_TEMPLATE", "HUMAN_ESCALATION"] = "NONE"
    escalate_to_human: bool = False
    tool_calls_used: int = Field(ge=0, le=5)
    latency_ms: float = Field(ge=0.0)
    policy_decisions: list[PolicyDecision] = Field(default_factory=list)
    proposal_only: Literal[True] = True


class SoilMeasurementField(BaseModel):
    """Structured soil measurement preserving original literal, unit, and confidence (SOIL-02)."""

    model_config = ConfigDict(extra="forbid")

    parameter: str
    literal_value: str | None
    normalized_value: Decimal | None
    unit: str | None
    observed_label: str | None = None
    confidence: float = Field(ge=0.0, le=1.0)
    uncertain: bool = False
    needs_correction: bool = False
    extraction_provenance: ProvenanceLiteral = "OCR"


class SoilExtractRequest(BaseModel):
    """Request for Soil Health Card OCR extraction and review routing (SOIL-01..05)."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID = Field(default_factory=uuid4)
    account_id: str
    plot_id: str
    plot_label: str
    crop_declared: str
    region: str = "MH"
    language: str = "en-IN"
    media: MediaRef
    user_corrections: dict[str, str] = Field(default_factory=dict)
    reviewer_id: str | None = None
    reviewer_credential_expired: bool = False
    tool_token: ToolScopeToken
    proposal_only: Literal[True] = True


class SoilExtractionResult(BaseModel):
    """Typed soil card extraction output with strict unit/dosage/review guardrails."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    purpose_notice: str
    ocr_status: Literal["COMPLETED", "NEEDS_RESCAN", "QUARANTINED"]
    state: Literal["EXTRACTED", "NEEDS_CORRECTION", "PLOT_MISMATCH", "REVIEW_REQUIRED"]
    source_hash: str
    card_plot_label: str | None
    card_crop: str | None
    card_lab: str | None
    card_date: str | None
    measurements: list[SoilMeasurementField]
    uncertain_fields: list[str]
    risk_flags: list[str]
    recommendation_dose: None = None
    explanation: str
    citations: list[EvidenceCitation]
    needs_review: bool
    reviewer_approval_allowed: bool
    proposal_only: Literal[True] = True


class SeedVerifyRequest(BaseModel):
    """Request for seed packet extraction, QR sanitization, and authorized lookup (SEED-01..05)."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID = Field(default_factory=uuid4)
    account_id: str
    language: str = "en-IN"
    region: str = "MH"
    media: MediaRef | None = None
    manual_lot_number: str | None = None
    manual_variety: str | None = None
    manual_manufacturer: str | None = None
    tool_token: ToolScopeToken
    proposal_only: Literal[True] = True


class SeedVerificationResult(BaseModel):
    """Typed seed verification output per SEED-01..05 (never claims physical genuineness)."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    state: SeedVerificationState
    lot_literal: str | None
    lot_normalized: str | None
    variety: str | None
    manufacturer: str | None
    declared_germination_percent: int | None
    germination_status: Literal["DECLARED_UNMEASURED", "UNKNOWN"] = "UNKNOWN"
    physical_authenticity: Literal["NOT_ESTABLISHED"] = "NOT_ESTABLISHED"
    match_scope: str
    source_reference: str | None
    queried_at: str
    uncertain_fields: list[str]
    qr_urls_blocked: list[str]
    risk_flags: list[str]
    safe_next_steps: list[str]
    needs_review: bool
    proposal_only: Literal[True] = True


class SourceRevokeResponse(BaseModel):
    """Response confirming immediate revocation of a knowledge source."""

    model_config = ConfigDict(extra="forbid")

    source_id: str
    revoked: Literal[True] = True
    removed_chunks: int
    revoked_at: str


class HealthResponse(BaseModel):
    """Health check response for the private AI service."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["ok"] = "ok"
    service: str = "khetraah-ai"
    read_only: Literal[True] = True
    prompt_version: str
    models: dict[str, str]
