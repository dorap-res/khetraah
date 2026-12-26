from __future__ import annotations

from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


ExplicitAction = Literal["TAP_SPEAK", "UPLOAD_SOIL_CARD", "UPLOAD_SEED_PACK"]
AiServiceName = Literal["SARVAM_STT", "SARVAM_TTS", "SARVAM_LLM", "DOCUMENT_AI_OCR"]


class Slot(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str
    literal: str | None = None
    normalized: Decimal | str | None = None
    unit: Literal["acre", "ha", "kg", "quintal", "worker_day", "hour", "job"] | None = None
    provenance: Literal["USER_TEXT", "ASR", "OCR", "SOURCE", "USER_CONFIRMED"]
    needs_confirmation: bool
    evidence_ref: str | None = None


class Intent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    skill: Literal[
        "PLAN", "LABOUR", "MACHINE", "SOIL", "SEED", "STORAGE", "FINANCE", "SUPPORT", "UNKNOWN"
    ]
    action: Literal[
        "INQUIRE", "CREATE_DRAFT", "CLARIFY", "READ_STATUS", "REQUEST_CANCEL", "HUMAN_HELP"
    ]
    slots: list[Slot]
    uncertain_fields: list[str] = Field(default_factory=list)


class Interpretation(BaseModel):
    """Strict Buildbook Section 6.2 schema: proposal_only is always True."""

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
    business_action_executed: Literal[False] = False
    cost_paise: int = Field(ge=0)
    session_remaining_paise: int = Field(ge=0)
    readback_text: str


class InterpretRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    session_id: str = Field(min_length=1)
    explicit_action: ExplicitAction
    locale: Literal["mr-IN", "hi-IN", "en-IN"] = "mr-IN"
    utterance: str = Field(min_length=1, max_length=1000)
    multi_intent: bool = False
    requested_tool_calls: int = Field(default=1, ge=0, le=5)


class OcrRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    session_id: str = Field(min_length=1)
    explicit_action: Literal["UPLOAD_SOIL_CARD", "UPLOAD_SEED_PACK"]
    media_ref: str = Field(min_length=1)
    locale: Literal["mr-IN", "hi-IN", "en-IN"] = "mr-IN"


class OcrExtractionResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    document_kind: Literal["SOIL_HEALTH_CARD", "SEED_PACK"]
    extracted_fields: list[Slot]
    needs_human_review: bool
    dosage_generated: Literal[False] = False
    physical_authenticity_claimed: Literal[False] = False
    cost_paise: int = Field(ge=0)
    session_remaining_paise: int = Field(ge=0)
    model_id: str
