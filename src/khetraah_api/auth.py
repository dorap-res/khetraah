"""Signed HTTP-only session cookies and role-gated FastAPI dependencies.

Tokens are ``base64url(payload_json).base64url(hmac)`` using HMAC-SHA256 over the
encoded payload, signed with ``SESSION_SIGNING_SECRET``.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import Request
from pydantic import BaseModel, ConfigDict, StrictInt, StrictStr, TypeAdapter, ValidationError

from .contracts import SessionIdentity, SessionRole
from .errors import AuthRejection
from .timeutil import utc_now

SESSION_COOKIE_NAME = "khetraah_session"
SESSION_TTL_SECONDS = 8 * 60 * 60
DEV_FALLBACK_SECRET = "khetraah-pilot-dev-session-secret-change-me"

_B64URL_RE = re.compile(r"^[A-Za-z0-9_-]*$")


class _SessionTokenPayload(BaseModel):
    actor_id: StrictStr
    display_name: StrictStr
    location: StrictStr
    role: SessionRole
    exp: StrictInt


# --- Configuration -------------------------------------------------------------------


def signing_secret() -> str:
    secret = os.environ.get("SESSION_SIGNING_SECRET", "")
    return secret if secret.strip() else DEV_FALLBACK_SECRET


def should_set_secure_cookie(headers: Mapping[str, str]) -> bool:
    explicit = os.environ.get("SESSION_COOKIE_SECURE")
    if explicit is not None:
        lower = explicit.strip().lower()
        if lower in ("true", "1"):
            return True
        if lower in ("false", "0"):
            return False
    app_env = os.environ.get("APP_ENV")
    if app_env is not None and app_env.strip().lower() in ("production", "preprod"):
        return True
    proto = headers.get("x-forwarded-proto")
    return proto is not None and proto.strip().lower() == "https"


# --- Pilot invite directory ----------------------------------------------------------


class Invite(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, str_min_length=1)
    actor_id: StrictStr
    display_name: StrictStr
    location: StrictStr
    role: SessionRole


def load_invites() -> dict[str, Invite]:
    filename = os.environ.get("PILOT_INVITES_FILE")
    source = Path(filename) if filename else Path(__file__).with_name("pilot_invites.json")
    try:
        raw = TypeAdapter(dict[str, Invite]).validate_json(source.read_bytes())
    except (OSError, ValidationError):
        raise ValueError("Unable to read pilot invites") from None
    invites = {key.strip().upper(): value for key, value in raw.items()}
    if "" in invites or len(raw) != len(invites):
        raise ValueError("Invite codes must be nonempty and distinct")
    return invites


def resolve_pilot_invite_code(
    code: str, now: datetime, invites: Mapping[str, Invite] | None = None
) -> SessionIdentity | None:
    """A configured invite directory replaces the synthetic local fixture completely."""
    if invites is None:
        invites = load_invites()
    entry = invites.get(code.strip().upper())
    if entry is None:
        return None
    actor_id, display_name, location, role = (
        entry.actor_id,
        entry.display_name,
        entry.location,
        entry.role,
    )
    # Tokens carry whole-second expiry; truncate so the issued identity matches verification.
    expires_at = (now + timedelta(seconds=SESSION_TTL_SECONDS)).replace(microsecond=0)
    return SessionIdentity(
        actor_id=actor_id,
        display_name=display_name,
        location=location,
        role=role,
        expires_at=expires_at,
    )


# --- Token signing ---------------------------------------------------------------------


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes | None:
    if not _B64URL_RE.match(text) or len(text) % 4 == 1:
        return None
    try:
        return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except ValueError:
        return None


def _hmac_sha256(secret: str, message: bytes) -> bytes:
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).digest()


def sign_session_token(identity: SessionIdentity, secret: str) -> str:
    payload = {
        "actor_id": identity.actor_id,
        "display_name": identity.display_name,
        "location": identity.location,
        "role": identity.role.value,
        "exp": int(identity.expires_at.timestamp()),
    }
    payload_json = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    payload_b64 = _b64url_encode(payload_json)
    sig_b64 = _b64url_encode(_hmac_sha256(secret, payload_b64.encode("ascii")))
    return f"{payload_b64}.{sig_b64}"


def verify_session_token(token: str, secret: str, now: datetime) -> SessionIdentity | None:
    payload_b64, sep, sig_b64 = token.partition(".")
    if not sep or not payload_b64 or not sig_b64 or "." in sig_b64:
        return None

    provided_sig = _b64url_decode(sig_b64)
    if provided_sig is None or not _B64URL_RE.match(payload_b64):
        return None
    expected_sig = _hmac_sha256(secret, payload_b64.encode("ascii"))
    if not hmac.compare_digest(provided_sig, expected_sig):
        return None

    payload_bytes = _b64url_decode(payload_b64)
    if payload_bytes is None:
        return None
    try:
        payload = _SessionTokenPayload.model_validate_json(payload_bytes)
        expires_at = datetime.fromtimestamp(payload.exp, UTC)
    except (ValidationError, ValueError, OverflowError, OSError):
        return None
    if expires_at <= now:
        return None

    return SessionIdentity(
        actor_id=payload.actor_id,
        display_name=payload.display_name,
        location=payload.location,
        role=payload.role,
        expires_at=expires_at,
    )


def extract_verified_session(
    cookie_headers: Sequence[str], now: datetime | None = None
) -> SessionIdentity | None:
    """Return the first valid ``khetraah_session`` cookie across all ``Cookie`` headers."""
    now = now or utc_now()
    secret = signing_secret()
    for raw in cookie_headers:
        for pair in raw.split(";"):
            name, sep, value = pair.strip().partition("=")
            if sep and name.strip() == SESSION_COOKIE_NAME:
                identity = verify_session_token(value.strip(), secret, now)
                if identity is not None:
                    return identity
    return None


def session_from_request(request: Request) -> SessionIdentity | None:
    return extract_verified_session(request.headers.getlist("cookie"))


def build_session_cookie_header(token: str, secure: bool) -> str:
    cookie = (
        f"{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; "
        f"Max-Age={SESSION_TTL_SECONDS}"
    )
    return f"{cookie}; Secure" if secure else cookie


def build_clear_session_cookie_header(secure: bool) -> str:
    cookie = f"{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
    return f"{cookie}; Secure" if secure else cookie


# --- FastAPI dependencies --------------------------------------------------------------


def optional_session(request: Request) -> SessionIdentity | None:
    """Verified session if a valid cookie is present, otherwise ``None``."""
    return session_from_request(request)


def require_session(request: Request) -> SessionIdentity:
    """Any authenticated role (Farmer or Ops); 401 ``UNAUTHENTICATED`` otherwise."""
    identity = session_from_request(request)
    if identity is None:
        raise AuthRejection.unauthorized("A valid signed session cookie is required.")
    return identity


def require_ops_session(request: Request) -> SessionIdentity:
    """Operations staff only; 401 without a session, 403 ``INSUFFICIENT_ROLE`` for farmers."""
    identity = session_from_request(request)
    if identity is None:
        raise AuthRejection.unauthorized("An operations session is required.")
    if identity.role != SessionRole.OPS:
        raise AuthRejection.forbidden(
            "Operations role is required to access compliance control plane endpoints."
        )
    return identity
