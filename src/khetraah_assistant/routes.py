"""The assistant is read-only. No session identifiers or account records go to the model."""

import json
import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field, model_validator

from khetraah_api.auth import require_session
from khetraah_api.compliance import SARVAM_PARTNER_ID
from khetraah_api.contracts import GateKey, PartnerKind, SessionIdentity, SessionRole
from khetraah_api.deps import get_platform
from khetraah_api.errors import DomainError
from khetraah_api.platform import CompliancePlatform

from . import sarvam

router = APIRouter(prefix="/api/v1/assistant", tags=["Assistant"])
Locale = Literal["en-IN", "hi-IN", "mr-IN"]
Session = Annotated[SessionIdentity, Depends(require_session)]
Platform = Annotated[CompliancePlatform, Depends(get_platform)]
MAX_AUDIO = 4 * 1024 * 1024
SCOPES = ["messages", "voice"]
NO_STORE = {"Cache-Control": "no-store"}


def catalog(name: str) -> dict:
    directory = Path(os.environ.get("KHETRAAH_CONTENT_DIR") or Path(__file__).with_name("content"))
    return json.loads((directory / f"{name}.json").read_text(encoding="utf-8"))


@router.get("/ui")
def ui(response: Response, platform: Platform):
    response.headers.update(NO_STORE)
    now = datetime.now(UTC)
    policy = None
    enabled = False
    with platform.lock:
        try:
            policy = platform.registry.is_approval_active(
                GateKey.PILOT_DPDP_NOTICES, now
            ).document_ref
            platform.registry.is_partner_active(SARVAM_PARTNER_ID, PartnerKind.AI_PROCESSOR, now)
            enabled = sarvam.configured()
        except DomainError:
            # The rest of the interface (notably data rights) must remain accessible.
            pass
        tenant = platform.registry.tenant.tenant_brand_name
    return {
        "locales": {locale: catalog(locale) for locale in sarvam.LANGUAGES},
        "ops": catalog("ops"),
        "tenant": tenant,
        "enabled": enabled,
        "booking_consent": {
            "purpose": "LABOUR_BOOKING",
            "policy_version": policy,
            "field_scope": ["coarse_village", "work_window"],
            "ttl_days": 30,
        },
        "consent": {
            "policy_version": policy,
            "ttl_days": 1,
            "recipient": SARVAM_PARTNER_ID,
            "purpose": "ASSISTANT",
            "field_scope": SCOPES,
        },
    }


class Turn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2500)


class Chat(BaseModel):
    locale: Locale
    consent_id: UUID
    messages: list[Turn] = Field(min_length=1, max_length=11)

    @model_validator(mode="after")
    def validate_turns(self):
        if len(self.messages) % 2 == 0 or any(
            turn.role != ("assistant" if i % 2 else "user") for i, turn in enumerate(self.messages)
        ):
            raise ValueError("Alternate turns and end with a question")
        return self


class Speech(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    locale: Locale
    consent_id: UUID
    text: str = Field(min_length=1, max_length=2500)


def authorize(
    platform: CompliancePlatform, session: SessionIdentity, consent_id: UUID, scope: str
) -> None:
    if session.role != SessionRole.FARMER:
        raise HTTPException(403, "Farmer session required")
    now = datetime.now(UTC)
    with platform.lock:
        platform.registry.is_partner_active(SARVAM_PARTNER_ID, PartnerKind.AI_PROCESSOR, now)
        policy = platform.registry.is_approval_active(GateKey.PILOT_DPDP_NOTICES, now)
        permission = platform.privacy.verify_sharing_consent(
            consent_id, session.actor_id, "ASSISTANT", now
        )
        if (
            permission.recipient != SARVAM_PARTNER_ID
            or scope not in permission.field_scope
            or policy.document_ref != permission.policy_version
        ):
            raise HTTPException(403, "Consent does not cover this request")


@router.post("/chat")
async def chat(body: Chat, session: Session, platform: Platform, response: Response):
    authorize(platform, session, body.consent_id, "messages")
    response.headers.update(NO_STORE)
    return {"reply": await sarvam.chat(body.locale, [turn.model_dump() for turn in body.messages])}


@router.post("/transcribe")
async def transcribe(
    file: UploadFile,
    locale: Annotated[Locale, Form()],
    consent_id: Annotated[UUID, Form()],
    session: Session,
    platform: Platform,
    response: Response,
):
    mime = (file.content_type or "").split(";")[0]
    if mime not in {"audio/webm", "audio/mp4", "audio/ogg", "audio/wav"}:
        raise HTTPException(415, "Unsupported audio format")
    audio = await file.read(MAX_AUDIO + 1)
    if not audio or len(audio) > MAX_AUDIO:
        raise HTTPException(413, "Expected a short voice clip")
    authorize(platform, session, consent_id, "voice")
    response.headers.update(NO_STORE)
    return {"transcript": await sarvam.transcribe(locale, audio, mime)}


@router.post("/speak")
async def speak(body: Speech, session: Session, platform: Platform):
    authorize(platform, session, body.consent_id, "messages")
    return Response(
        await sarvam.speak(body.locale, body.text), media_type="audio/wav", headers=NO_STORE
    )


@router.get("/manifest.webmanifest")
def manifest(platform: Platform):
    words = catalog("en-IN")["ui"]
    with platform.lock:
        tenant = platform.registry.tenant
        name = words["brand"] if tenant.trademark_clearance_approved else tenant.tenant_brand_name
    return Response(
        json.dumps(
            {
                "name": name,
                "short_name": name,
                "description": words["intro"],
                "start_url": "/",
                "display": "standalone",
                "theme_color": "#164C36",
                "background_color": "#F6F4EA",
                "icons": [{"src": "/field-mark.svg", "sizes": "any", "type": "image/svg+xml"}],
            }
        ),
        media_type="application/manifest+json",
    )
