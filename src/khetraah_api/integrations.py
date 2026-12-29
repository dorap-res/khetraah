"""Versioned, read-only capacity feed for automation clients. No session impersonation."""

from __future__ import annotations

import os
import secrets
from datetime import date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import APIKeyHeader
from pydantic import BaseModel

from .auth import require_ops_session
from .contracts import Channel, GateKey, ServiceCategory
from .deps import get_platform
from .labour import work_day
from .platform import CompliancePlatform
from .timeutil import utc_now

router = APIRouter(prefix="/api/v1/integrations", tags=["Read-only integrations"])
key_header = APIKeyHeader(name="X-KhetRaah-Key", auto_error=False)


def _configured_key() -> str:
    key = os.getenv("KHETRAAH_CAPACITY_KEY", "").strip()
    return key if len(key) >= 32 and key.isascii() else ""


def require_reader(key: Annotated[str | None, Depends(key_header)]) -> None:
    expected = _configured_key()
    if not expected:
        raise HTTPException(503, "capacity_feed_disabled")
    if not key or not key.isascii() or not secrets.compare_digest(expected, key):
        raise HTTPException(401, "capacity_key_required")


@router.get("")
def discover(response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return {
        "version": 1,
        "openapi": "/openapi.json",
        "capabilities": [
            {
                "id": "crew.capacity.read",
                "method": "GET",
                "path": "/api/v1/integrations/capacity",
                "auth": key_header.model.name,
                "enabled": bool(_configured_key()),
            }
        ],
    }


class Capacity(BaseModel):
    day: date
    region: str
    workers_remaining: int
    lowest_daily_wage_paise: int | None
    largest_single_crew: int
    estimated_daily_total_paise: int | None


class Feed(BaseModel):
    as_of: datetime
    timezone: str = "Asia/Kolkata"
    workers_requested: int
    currency: str = "INR"
    rows: list[Capacity]


@router.get("/preview", dependencies=[Depends(require_ops_session)], include_in_schema=False)
@router.get("/capacity", dependencies=[Depends(require_reader)])
def capacity(
    platform: Annotated[CompliancePlatform, Depends(get_platform)],
    response: Response,
    start: date | None = None,
    days: Annotated[int, Query(ge=1, le=30)] = 7,
    workers: Annotated[int, Query(ge=1, le=999)] = 1,
) -> Feed:
    """Aggregate free headcount and the lowest single-crew estimate, not an offer or reservation."""
    response.headers["Cache-Control"] = "no-store"
    now = utc_now()
    today = work_day(now)
    start = start or today
    if start < today or start + timedelta(days=days) > today + timedelta(days=30):
        raise HTTPException(422, "outside_booking_window")
    with platform.lock:
        registry = platform.registry
        registry.is_approval_active(GateKey.LOCAL_LABOUR_TERMS, now)
        registry.is_approval_active(GateKey.PILOT_DPDP_NOTICES, now)
        crews = [
            crew
            for crew in platform.labour.schedules(now)
            if registry.is_feature_enabled(crew.region, ServiceCategory.LABOUR, Channel.PWA)
        ]
    rows = []
    for offset in range(days):
        day = start + timedelta(days=offset)
        for region in sorted({crew.region for crew in crews}):
            quotes = [
                (max(0, c.capacity - c.confirmed_by_date.get(day, 0)), c.wage_paise)
                for c in crews
                if c.region == region
            ]
            best = min((rate for available, rate in quotes if available >= workers), default=None)
            rows.append(
                Capacity(
                    day=day,
                    region=region,
                    workers_remaining=sum(n for n, _ in quotes),
                    lowest_daily_wage_paise=best,
                    largest_single_crew=max(n for n, _ in quotes),
                    estimated_daily_total_paise=best * workers if best is not None else None,
                )
            )
    return Feed(as_of=now, workers_requested=workers, rows=rows)
