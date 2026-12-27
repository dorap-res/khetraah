"""Shared FastAPI dependencies."""

from __future__ import annotations

from fastapi import Request

from .platform import CompliancePlatform


def get_platform(request: Request) -> CompliancePlatform:
    """The process-wide ``CompliancePlatform`` attached by ``create_app``."""
    return request.app.state.platform
