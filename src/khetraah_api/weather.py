"""Opt-in town forecasts. Never forward a farmer's account, messages or device location."""

from __future__ import annotations

import unicodedata
from datetime import date, datetime, timedelta
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from .auth import require_session
from .compliance import WEATHER_SOURCE_ID
from .contracts import GateKey, PartnerKind
from .deps import get_platform
from .labour import work_day
from .platform import CompliancePlatform
from .timeutil import utc_now

router = APIRouter(
    prefix="/api/v1/weather", tags=["Weather"], dependencies=[Depends(require_session)]
)
Platform = Annotated[CompliancePlatform, Depends(get_platform)]


class Search(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    town: str = Field(min_length=2, max_length=64)

    @field_validator("town")
    @classmethod
    def only_place_names(cls, value: str) -> str:
        if not all(c in " .-'" or unicodedata.category(c)[0] in "LM" for c in value) or not any(
            c.isalpha() for c in value
        ):
            raise ValueError("Use a town name, not an address or coordinates")
        return value


class Coordinates(BaseModel):
    latitude: float = Field(ge=6, le=38)
    longitude: float = Field(ge=68, le=98)


class Place(Coordinates):
    name: str
    admin1: str = ""
    admin2: str = ""


class Day(BaseModel):
    date_local: date
    precipitation_probability: float | None = Field(ge=0, le=100)
    precipitation_mm: float | None = Field(ge=0)
    high_c: float | None = Field(ge=-100, le=70)
    model_config = ConfigDict(allow_inf_nan=False)


class Forecast(BaseModel):
    fetched_at: datetime
    days: list[Day]
    source: str = "https://open-meteo.com/"
    timezone: str = "Asia/Kolkata"


def check_source(platform: CompliancePlatform) -> None:
    with platform.lock:
        now = utc_now()
        platform.registry.is_approval_active(GateKey.PILOT_DPDP_NOTICES, now)
        platform.registry.is_partner_active(WEATHER_SOURCE_ID, PartnerKind.DATA_SOURCE, now)


async def fetch(url: str, params: dict) -> dict:
    try:
        async with httpx.AsyncClient(timeout=7) as client:
            result = await client.get(url, params=params)
            result.raise_for_status()
            data = result.json()
            if isinstance(data, dict) and not data.get("error"):
                return data
    except (httpx.HTTPError, ValueError):
        pass
    raise HTTPException(503, "weather_unavailable")


@router.post("/places")
async def places(body: Search, platform: Platform, response: Response) -> list[Place]:
    response.headers["Cache-Control"] = "no-store"
    check_source(platform)
    data = await fetch(
        "https://geocoding-api.open-meteo.com/v1/search",
        {"name": body.town, "countryCode": "IN", "count": 6},
    )
    results = data.get("results", [])
    if not isinstance(results, list):
        raise HTTPException(502, "weather_invalid_places")
    options = []
    for row in results[:6]:
        if not isinstance(row, dict) or row.get("country_code") != "IN":
            continue
        try:
            place = Place.model_validate(row)
        except ValidationError:
            continue
        place.latitude = round(place.latitude, 2)
        place.longitude = round(place.longitude, 2)
        options.append(place)
    return options


@router.post("/week")
async def week(body: Coordinates, platform: Platform, response: Response) -> Forecast:
    response.headers["Cache-Control"] = "no-store"
    check_source(platform)
    fields = ("precipitation_probability_max", "precipitation_sum", "temperature_2m_max")
    data = await fetch(
        "https://api.open-meteo.com/v1/forecast",
        {
            "latitude": round(body.latitude, 2),
            "longitude": round(body.longitude, 2),
            "timezone": "Asia/Kolkata",
            "daily": ",".join(fields),
            "forecast_days": 7,
            "temperature_unit": "celsius",
            "precipitation_unit": "mm",
        },
    )
    now = utc_now()
    try:
        daily = data["daily"]
        units = data["daily_units"]
        if data["timezone"] != "Asia/Kolkata" or [units[f] for f in fields] != ["%", "mm", "°C"]:
            raise ValueError("Unexpected units or timezone")
        rows = zip(daily["time"], *(daily[f] for f in fields), strict=True)
        days = [
            Day(
                date_local=d, precipitation_probability=chance, precipitation_mm=amount, high_c=high
            )
            for d, chance, amount, high in rows
        ]
        if len(days) != 7 or any(
            day.date_local != work_day(now) + timedelta(days=i) for i, day in enumerate(days)
        ):
            raise ValueError("Incomplete or stale forecast")
        return Forecast(fetched_at=now, days=days)
    except (TypeError, KeyError, ValueError):
        raise HTTPException(502, "weather_invalid_forecast") from None
