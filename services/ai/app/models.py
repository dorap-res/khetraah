from __future__ import annotations

from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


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
    action: Literal[
        "INQUIRE",
        "CREATE_DRAFT",
        "CLARIFY",
        "READ_STATUS",
        "REQUEST_CANCEL",
        "HUMAN_HELP",
    ]
    slots: list[Slot] = Field(default_factory=list)
    uncertain_fields: list[str] = Field(default_factory=list)


class SaathiDeskReferralDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    desk_name: str
    support_path: str
    phone_hours: str
    notice_en: str
    notice_mr: str


class Interpretation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    language: str
    intents: list[Intent]
    missing_fields: list[str]
    clarification_question: str | None = None
    evidence_refs: list[str] = Field(default_factory=list)
    risk_flags: list[str] = Field(default_factory=list)
    needs_review: bool
    model_id: str
    prompt_version: str
    proposal_only: Literal[True] = True
    # Pilot gate fields
    status: Literal["PROPOSAL_READY", "VERTICAL_UNAVAILABLE", "CHANNEL_UNAVAILABLE"]
    blocked_verticals: list[str] = Field(default_factory=list)
    blocked_channel: str | None = None
    downstream_writes: Literal[0] = 0
    dose_guidance_abstained: bool = True
    saathi_desk: SaathiDeskReferralDto | None = None


class SoilCardHint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    has_unclear_unit: bool = False
    agronomist_signed_off: bool = False


class InterpretRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    channel: Literal["PWA", "TELEGRAM", "WHATSAPP", "ARATTAI"] = "PWA"
    language: str = "mr-IN"
    utterance: str
    soil_card_hint: SoilCardHint | None = None
