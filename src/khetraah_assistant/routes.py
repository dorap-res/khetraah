"""The assistant is read-only. No session identifiers or account records go to the model."""

import json
import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from khetraah_api.auth import require_session
from khetraah_api.compliance import LOCAL_AI_ID, SARVAM_PARTNER_ID, WEATHER_SOURCE_ID
from khetraah_api.contracts import GateKey, PartnerKind, SessionIdentity, SessionRole
from khetraah_api.deps import get_platform
from khetraah_api.errors import DomainError
from khetraah_api.platform import CompliancePlatform

from . import images, ollama, sarvam
from .prompts import LANGUAGES
from .suggestions import split_reply

router = APIRouter(prefix="/api/v1/assistant", tags=["Assistant"])
Locale = Literal["en-IN", "hi-IN", "mr-IN"]
Session = Annotated[SessionIdentity, Depends(require_session)]
Platform = Annotated[CompliancePlatform, Depends(get_platform)]
MAX_AUDIO = 4 * 1024 * 1024


def provider_id() -> str:
    # Resolve from operator settings, not health checks. A failed provider never triggers a handoff.
    provider = os.environ.get("KHETRAAH_AI_PROVIDER", "auto").strip().lower()
    if provider == "auto":
        provider = "ollama" if ollama.model_name() and not sarvam.configured() else "sarvam"
    if provider == "ollama":
        return LOCAL_AI_ID
    if provider == "sarvam":
        return SARVAM_PARTNER_ID
    return "disabled"


NO_STORE = {"Cache-Control": "no-store"}


def catalog(name: str) -> dict:
    directory = Path(os.environ.get("KHETRAAH_CONTENT_DIR") or Path(__file__).with_name("content"))
    return json.loads((directory / f"{name}.json").read_text(encoding="utf-8"))


@router.get("/ui")
async def ui(request: Request, response: Response, platform: Platform):
    response.headers.update(NO_STORE)
    now = datetime.now(UTC)
    policy = None
    allowed = False
    weather = False
    provider = provider_id()
    with platform.lock:
        try:
            policy = platform.registry.is_approval_active(
                GateKey.PILOT_DPDP_NOTICES, now
            ).document_ref
            platform.registry.is_partner_active(provider, PartnerKind.AI_PROCESSOR, now)
            allowed = True
        except DomainError:
            pass
        try:
            platform.registry.is_partner_active(WEATHER_SOURCE_ID, PartnerKind.DATA_SOURCE, now)
            weather = policy is not None
        except DomainError:
            pass
        tenant = platform.registry.tenant.tenant_brand_name
    local = provider == LOCAL_AI_ID
    features = await ollama.capabilities(ollama.model_name()) if local and allowed else set()
    enabled = allowed and ("completion" in features if local else sarvam.configured())
    return {
        "locales": {locale: catalog(locale) for locale in LANGUAGES},
        "ops": catalog("ops"),
        "tenant": tenant,
        "enabled": enabled,
        "provider": provider,
        "vision": enabled and (not local or "vision" in features),
        "voice": enabled and not local,
        # Operator switch for tap-to-listen with the device's own speech engine. Nothing is sent.
        "device_voice": os.getenv("KHETRAAH_DEVICE_VOICE", "1").strip() != "0",
        "weather": weather,
        "demo": [
            {"code": code, "name": invite.display_name, "role": invite.role}
            for code, invite in request.app.state.invites.items()
            if code in {"KHED-FARMER-01", "KHED-OPS-DPO"}
        ]
        if os.getenv("KHETRAAH_LOCAL_DEMO") == "1"
        and os.getenv("APP_ENV") == "demo"
        and not os.getenv("PILOT_INVITES_FILE")
        and request.client
        and request.client.host in {"127.0.0.1", "::1"}
        else [],
        "photos": {
            "count": images.MAX_IMAGES,
            "fileBytes": images.MAX_FILE,
            "totalBytes": images.MAX_TOTAL,
            "formats": list(images.FORMATS),
        },
        "booking_consent": {
            "purpose": "LABOUR_BOOKING",
            "policy_version": policy,
            "field_scope": ["coarse_village", "work_window"],
            "ttl_days": 30,
        },
        "consent": {
            "policy_version": policy,
            "ttl_days": 1,
            "recipient": provider,
            "purpose": "ASSISTANT",
            "field_scope": ["messages"] if local else ["messages", "voice"],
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
    platform: CompliancePlatform,
    session: SessionIdentity,
    consent_id: UUID,
    scope: str,
    provider: str,
) -> None:
    if session.role != SessionRole.FARMER:
        raise HTTPException(403, "Farmer session required")
    if provider != provider_id():
        raise HTTPException(403, "Provider does not match this workspace")
    now = datetime.now(UTC)
    with platform.lock:
        platform.registry.is_partner_active(provider, PartnerKind.AI_PROCESSOR, now)
        policy = platform.registry.is_approval_active(GateKey.PILOT_DPDP_NOTICES, now)
        permission = platform.privacy.verify_sharing_consent(
            consent_id, session.actor_id, "ASSISTANT", now
        )
        if (
            permission.recipient != provider
            or scope not in permission.field_scope
            or policy.document_ref != permission.policy_version
        ):
            raise HTTPException(403, "Consent does not cover this request")


async def complete(
    body: Chat,
    session: SessionIdentity,
    platform: CompliancePlatform,
    photos: list[str] | None = None,
) -> str:
    provider = provider_id()
    authorize(platform, session, body.consent_id, "messages", provider)
    if photos:
        authorize(platform, session, body.consent_id, "images", provider)
    turns = [turn.model_dump() for turn in body.messages]
    if provider == LOCAL_AI_ID:
        model = ollama.model_name()
        features = await ollama.capabilities(model)
        if not features or (photos and "vision" not in features):
            raise HTTPException(503, "local_model_unavailable")
        authorize(platform, session, body.consent_id, "messages", provider)
        return await ollama.chat(model, body.locale, turns, photos)
    return await sarvam.chat(body.locale, turns, photos)


@router.post("/chat")
async def chat(body: Chat, session: Session, platform: Platform, response: Response):
    response.headers.update(NO_STORE)
    reply, suggestions = split_reply(await complete(body, session, platform))
    # Suggestions are advisory text. The key is left out when there are none.
    return {"reply": reply, "suggestions": suggestions} if suggestions else {"reply": reply}


@router.post("/photos")
async def photo_question(
    files: list[UploadFile],
    context: Annotated[str, Form(max_length=200_000)],
    session: Session,
    platform: Platform,
    response: Response,
):
    try:
        body = Chat.model_validate_json(context)
    except ValidationError as exc:
        raise HTTPException(422, "Invalid photo question") from exc
    authorize(platform, session, body.consent_id, "images", provider_id())
    normalized = await images.prepare(files)
    response.headers.update(NO_STORE)
    # Text inside a photo could steer quick replies, so an options line is removed, never offered.
    answer, _ = split_reply(await complete(body, session, platform, normalized))
    return {"reply": answer, "image_count": len(normalized)}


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
    authorize(platform, session, consent_id, "voice", SARVAM_PARTNER_ID)
    response.headers.update(NO_STORE)
    return {"transcript": await sarvam.transcribe(locale, audio, mime)}


@router.post("/speak")
async def speak(body: Speech, session: Session, platform: Platform):
    # Read-aloud is voice processing. A photo-batch consent (messages + images) never covers it.
    authorize(platform, session, body.consent_id, "voice", SARVAM_PARTNER_ID)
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
