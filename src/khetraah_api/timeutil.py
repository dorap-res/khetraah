"""UTC time helpers and the stable datetime formats used in messages and JSON."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from pydantic import TypeAdapter

_DATETIME_ADAPTER: TypeAdapter[datetime] = TypeAdapter(datetime)


def utc_now() -> datetime:
    return datetime.now(UTC)


def display_dt(value: datetime) -> str:
    """Human-readable UTC timestamp used in error messages (``2026-01-01 10:00:00.500 UTC``)."""
    value = value.astimezone(UTC)
    base = value.strftime("%Y-%m-%d %H:%M:%S")
    micros = value.microsecond
    if micros == 0:
        frac = ""
    elif micros % 1000 == 0:
        frac = f".{micros // 1000:03d}"
    else:
        frac = f".{micros:06d}"
    return f"{base}{frac} UTC"


def json_dt(value: datetime | None) -> Any:
    """Serialize a datetime exactly as response models do (RFC 3339, ``Z`` suffix)."""
    if value is None:
        return None
    return _DATETIME_ADAPTER.dump_python(value.astimezone(UTC), mode="json")
