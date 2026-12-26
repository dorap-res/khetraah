"""Strict Pydantic v2 schemas for KhetRaah Phase 1 AI service.

Implements Engineering Buildbook Section 6.2 (`Slot`, `Intent`, `Interpretation`)
with `extra="forbid"` and `proposal_only=True`, plus typed request/response
contracts for `/internal/ai/{interpret,stt,extract,compose,tts}`.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field

# ---------------------------------------------------------------------------
# Buildbook Section 6.2 Canonical Contract (must remain stable into Phase 2)
# ---------------------------------------------------------------------------

SlotUnit = Literal["acre", "ha", "kg", "quintal", "worker_day", "hour", "job"]
SlotProvenance = Literal["USER_TEXT", "ASR", "OCR", "SOURCE", "USER_CONFIRMED"]
SkillKind = Literal[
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
IntentAction = Literal[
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
    literal: str | None = None
    normalized: Decimal | str | None = None
    unit: SlotUnit | None = None
    provenance: SlotProvenance
    needs_confirmation: bool
    evidence_ref: str | None = None


class Intent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    skill: SkillKind
    action: IntentAction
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


# ---------------------------------------------------------------------------
# Review Queue Handoff & Evidence Provenance Models
# ---------------------------------------------------------------------------

ReviewQueueTarget = Literal["RUST_SOIL_REVIEW", "RUST_SEED_REVIEW", "RUST_FPO_ASSIST"]
SoilExtractionState = Literal["EXTRACTED", "NEEDS_CORRECTION", "REVIEW_PENDING", "FAILED"]
SeedLookupState = Literal[
    "MATCH_FOUND",
    "MISMATCH",
    "NO_RECORD_IN_SOURCE",
    "SOURCE_UNAVAILABLE",
    "UNREADABLE",
    "REVIEW_PENDING",
]


class BoundingRegion(BaseModel):
    """Normalized bounding box provenance for OCR-extracted fields."""

    model_config = ConfigDict(extra="forbid")

    page: int = Field(ge=1)
    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    w: float = Field(ge=0.0, le=1.0)
    h: float = Field(ge=0.0, le=1.0)


class ReviewQueueHandoff(BaseModel):
    """Read-only routing recommendation for Rust to enqueue a human review task."""

    model_config = ConfigDict(extra="forbid")

    queue: ReviewQueueTarget
    priority: Literal["NORMAL", "HIGH"] = "NORMAL"
    reasons: list[str] = Field(default_factory=list)
    fields_requiring_correction: list[str] = Field(default_factory=list)
    evidence_refs: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Guided Intake Endpoint Contracts (/internal/ai/interpret)
# ---------------------------------------------------------------------------


class GuidedFormInput(BaseModel):
    """Structured form fields submitted from PWA or Telegram guided buttons."""

    model_config = ConfigDict(extra="forbid")

    operation: str | None = None
    plot_ref: str | None = None
    crop: str | None = None
    requested_date: str | None = None
    window_local: str | None = None
    area_value: str | None = None
    area_unit: SlotUnit | None = None
    duration_hours: str | None = None
    worker_count: str | None = None
    quantity_value: str | None = None
    quantity_unit: SlotUnit | None = None
    amount_inr: str | None = None
    lot_code: str | None = None
    user_confirmed_fields: list[str] = Field(default_factory=list)


class InterpretRequest(BaseModel):
    """Scoped read-only request sent by Rust worker to /internal/ai/interpret."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID = Field(default_factory=uuid4)
    channel: Literal["PWA", "TELEGRAM"] = "PWA"
    language: str = "mr-IN"
    selected_skill: SkillKind | None = None
    action_hint: IntentAction | None = None
    text: str | None = None
    transcript_provenance: Literal["USER_TEXT", "ASR"] = "USER_TEXT"
    transcript_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    form_fields: GuidedFormInput | None = None
    attachment_refs: list[str] = Field(default_factory=list)
    allowed_evidence_refs: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Sarvam Saaras STT Endpoint Contracts (/internal/ai/stt)
# ---------------------------------------------------------------------------


class ReadbackItem(BaseModel):
    """Critical numeric/date item requiring explicit farmer confirmation via readback."""

    model_config = ConfigDict(extra="forbid")

    field: Literal["date", "quantity", "amount", "count", "duration"]
    literal: str
    normalized: Decimal | str | None = None
    unit: str | None = None
    ambiguous: bool = False
    readback_text: str


class STTRequest(BaseModel):
    """Request to transcribe sanitized voice media via Sarvam Saaras STT."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID = Field(default_factory=uuid4)
    media_ref: str = Field(min_length=1)
    language: str = "mr-IN"
    audio_base64: str | None = None
    audio_mime_type: str = "audio/ogg"
    duration_seconds: float | None = Field(default=None, ge=0.0, le=300.0)
    snr_db: float | None = None
    # Deterministic sandbox hint (ignored in production/http mode)
    sandbox_transcript_hint: str | None = None
    sandbox_confidence_hint: float | None = Field(default=None, ge=0.0, le=1.0)


class STTResponse(BaseModel):
    """Editable transcript with critical-number readback and fallback posture."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    media_ref: str
    language: str
    model_id: str
    transcript: str
    editable: Literal[True] = True
    confidence: float = Field(ge=0.0, le=1.0)
    audio_quality: Literal["GOOD", "NOISY", "UNCLEAR"]
    readback_items: list[ReadbackItem] = Field(default_factory=list)
    ambiguous_spans: list[str] = Field(default_factory=list)
    fallback_to_text: bool = False
    fallback_reason: str | None = None
    risk_flags: list[str] = Field(default_factory=list)
    needs_review: bool = False
    review_handoff: ReviewQueueHandoff | None = None
    proposal_only: Literal[True] = True
    business_action_executed: Literal[False] = False


# ---------------------------------------------------------------------------
# Sarvam Document AI OCR Endpoint Contracts (/internal/ai/extract)
# ---------------------------------------------------------------------------


class ExtractedField(BaseModel):
    """Single OCR field preserving literal text, original unit, region, and confidence."""

    model_config = ConfigDict(extra="forbid")

    key: str
    literal: str | None = None
    original_unit: str | None = None
    normalized_value: Decimal | str | None = None
    normalized_unit: str | None = None
    confidence: float = Field(ge=0.0, le=1.0)
    region: BoundingRegion
    provenance: Literal["OCR"] = "OCR"
    ambiguous: bool = False
    needs_correction: bool = False
    review_reason: str | None = None


class QRCodeObservation(BaseModel):
    """Sanitized record of a QR payload detected on a seed packet or soil card."""

    model_config = ConfigDict(extra="forbid")

    sanitized_text: str
    urls_stripped: list[str] = Field(default_factory=list)
    injection_detected: bool = False
    executed: Literal[False] = False


class SandboxFieldHint(BaseModel):
    """Synthetic OCR field input for deterministic CI/sandbox testing only."""

    model_config = ConfigDict(extra="forbid")

    key: str
    literal: str | None = None
    original_unit: str | None = None
    confidence: float = Field(default=0.92, ge=0.0, le=1.0)
    region: BoundingRegion = Field(
        default_factory=lambda: BoundingRegion(page=1, x=0.1, y=0.1, w=0.3, h=0.08)
    )


class ExtractRequest(BaseModel):
    """Request to extract structured soil card or seed packet fields via Sarvam Document AI."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID = Field(default_factory=uuid4)
    media_ref: str = Field(min_length=1)
    document_type: Literal["SOIL_CARD", "SEED_LABEL"]
    language: str = "en-IN"
    declared_plot_ref: str | None = None
    declared_crop: str | None = None
    document_base64: str | None = None
    document_mime_type: str = "image/jpeg"
    blur_score: float | None = Field(default=None, ge=0.0, le=1.0)
    # Deterministic sandbox hints (ignored in production/http mode)
    sandbox_fields: list[SandboxFieldHint] | None = None
    sandbox_qr_payloads: list[str] = Field(default_factory=list)
    sandbox_raw_text: str | None = None
    authorized_registry_mode: Literal[
        "UNAVAILABLE", "MATCH_FOUND", "MISMATCH", "NO_RECORD_IN_SOURCE"
    ] = "UNAVAILABLE"


class ExtractResponse(BaseModel):
    """Typed OCR extraction output with fail-closed policy enforcement."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    media_ref: str
    document_type: Literal["SOIL_CARD", "SEED_LABEL"]
    model_id: str
    fields: list[ExtractedField] = Field(default_factory=list)
    slots: list[Slot] = Field(default_factory=list)
    qr_observations: list[QRCodeObservation] = Field(default_factory=list)
    soil_state: SoilExtractionState | None = None
    seed_state: SeedLookupState | None = None
    physical_authenticity: Literal["NOT_ESTABLISHED"] | None = None
    recommendation_dose: Literal[None] = None
    uncertain_fields: list[str] = Field(default_factory=list)
    risk_flags: list[str] = Field(default_factory=list)
    needs_review: bool = False
    review_handoff: ReviewQueueHandoff | None = None
    evidence_refs: list[str] = Field(default_factory=list)
    proposal_only: Literal[True] = True
    business_action_executed: Literal[False] = False


# ---------------------------------------------------------------------------
# Deterministic Template Composer Contracts (/internal/ai/compose & /tts)
# ---------------------------------------------------------------------------


class ComposeRequest(BaseModel):
    """Request to render a deterministic localized template from canonical state."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID = Field(default_factory=uuid4)
    language: str = "mr-IN"
    template_kind: Literal[
        "VOICE_READBACK",
        "DRAFT_SUMMARY",
        "SOIL_SUMMARY",
        "SEED_SUMMARY",
        "FALLBACK_HELP",
    ]
    canonical_status: str = "DRAFT"
    interpretation: Interpretation | None = None
    stt_result: STTResponse | None = None
    extraction_result: ExtractResponse | None = None
    candidate_text: str | None = None
    approved_evidence_refs: list[str] = Field(default_factory=list)


class ComposeResponse(BaseModel):
    """Policy-checked localized message for Rust/PWA/Telegram rendering."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    language: str
    template_id: str
    message: str
    readback_lines: list[str] = Field(default_factory=list)
    canonical_status: str
    policy_rewritten: bool = False
    risk_flags: list[str] = Field(default_factory=list)
    needs_review: bool = False
    review_handoff: ReviewQueueHandoff | None = None
    evidence_refs: list[str] = Field(default_factory=list)
    proposal_only: Literal[True] = True
    business_action_executed: Literal[False] = False


class TTSRequest(BaseModel):
    """Phase 2 Bulbul TTS contract (disabled behind feature flag in Phase 1)."""

    model_config = ConfigDict(extra="forbid")

    request_id: UUID = Field(default_factory=uuid4)
    language: str = "mr-IN"
    validated_text: str = Field(min_length=1)
    user_audio_opt_in: bool = False
