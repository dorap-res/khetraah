"""FastAPI application factory for the compliance-gated KhetRaah pilot API."""

from __future__ import annotations

import logging
import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import integrations, localenv, weather
from .auth import load_invites
from .contracts import ProblemDetails
from .errors import ApiProblemError
from .idempotency import IDEMPOTENCY_KEY_HEADER, IdempotencyMiddleware, IdempotencyStore
from .platform import CompliancePlatform
from .routes import router
from .timeutil import utc_now

# Local development origins (any port) are always allowed; others come from ALLOWED_ORIGINS.
LOCAL_ORIGIN_REGEX = r"^http://(127\.0\.0\.1|localhost)(:\d+)?$"


def _problem_response(problem: ProblemDetails) -> JSONResponse:
    return JSONResponse(problem.model_dump(mode="json", by_alias=True), status_code=problem.status)


async def _api_problem_handler(_request: Request, exc: ApiProblemError) -> JSONResponse:
    return _problem_response(exc.to_problem_details())


async def _validation_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    errors = exc.errors()
    malformed = any(err.get("type") == "json_invalid" for err in errors)
    parts = []
    for err in errors:
        location = ".".join(str(p) for p in err.get("loc", ()) if p != "body")
        message = err.get("msg", "invalid value")
        parts.append(f"{location}: {message}" if location else message)
    detail = "; ".join(parts) or "Request could not be validated"
    if malformed:
        problem = ProblemDetails.new(400, "VALIDATION_ERROR", "Malformed JSON body", detail)
    else:
        problem = ProblemDetails.new(422, "VALIDATION_ERROR", "Invalid request", detail)
    return _problem_response(problem)


def _allowed_origins() -> list[str]:
    raw = os.environ.get("ALLOWED_ORIGINS", "")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


def create_app(
    platform: CompliancePlatform | None = None,
    idempotency_store: IdempotencyStore | None = None,
) -> FastAPI:
    """Build the API. Defaults to the staged non-lending pilot state (finance hard-closed)."""
    app = FastAPI(
        title="KhetRaah Compliance-Gated Pilot API",
        version="0.2.0",
        description=(
            "Invite-only FPO pilot API: DPDP consent & data rights, Mazdoor labour safety, "
            "hard-closed regulated finance gate, AI policy guard and ops control plane."
        ),
    )
    app.state.platform = platform or CompliancePlatform.new_pilot_staged(utc_now())
    app.state.invites = load_invites()
    registry = app.state.platform.registry
    overrides = {
        field: os.environ[env].strip()
        for field, env in (
            ("tenant_brand_name", "TENANT_BRAND_NAME"),
            ("allowed_domain", "TENANT_ALLOWED_DOMAIN"),
        )
        if os.getenv(env, "").strip()
    }
    if overrides:
        registry.update_tenant_branding(registry.tenant.model_copy(update=overrides), utc_now())
    app.state.idempotency = idempotency_store or IdempotencyStore()

    app.add_exception_handler(ApiProblemError, _api_problem_handler)
    app.add_exception_handler(RequestValidationError, _validation_handler)

    app.include_router(router)
    app.include_router(weather.router)
    app.include_router(integrations.router)

    from khetraah_assistant.routes import router as assistant_router

    app.include_router(assistant_router)

    # Starlette applies the most recently added middleware outermost: CORS wraps idempotency.
    app.add_middleware(IdempotencyMiddleware, store=app.state.idempotency)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_allowed_origins(),
        allow_origin_regex=LOCAL_ORIGIN_REGEX,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["content-type", "accept", "authorization", "cookie", IDEMPOTENCY_KEY_HEADER],
    )
    return app


def _load_local_env() -> None:
    """``uvicorn khetraah_api.main:app`` reads a developer's .env; tests build their own apps."""
    count = localenv.load()
    if count:
        # uvicorn configures this logger, so the line appears in its startup output.
        logging.getLogger("uvicorn.error").info(
            "Variables loaded from the local env file: %d", count
        )


# Before create_app(): it reads APP_ENV, PILOT_INVITES_FILE, TENANT_* and ALLOWED_ORIGINS.
_load_local_env()
app = create_app()
