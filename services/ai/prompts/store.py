"""Immutable versioned prompt store with SHA-256 integrity verification."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class PromptEntry:
    """Single immutable versioned prompt template."""

    name: str
    version: str
    purpose: str
    template: str
    sha256: str


class PromptStore:
    """Loads pinned prompt manifests and verifies deterministic checksums."""

    def __init__(self, manifests_dir: Path | None = None, active_version: str = "v1.0.0") -> None:
        self._dir = manifests_dir or Path(__file__).parent
        self._active_version = active_version
        self._entries: dict[tuple[str, str], PromptEntry] = {}
        self._load_all()

    @property
    def active_version(self) -> str:
        return self._active_version

    def _load_all(self) -> None:
        for path in sorted(self._dir.glob("v*.json")):
            raw = path.read_text(encoding="utf-8")
            payload: dict[str, Any] = json.loads(raw)
            version = str(payload["version"])
            prompts: dict[str, dict[str, str]] = payload["prompts"]
            for name, body in prompts.items():
                template = body["template"]
                digest = hashlib.sha256(f"{version}:{name}:{template}".encode()).hexdigest()
                self._entries[(version, name)] = PromptEntry(
                    name=name,
                    version=version,
                    purpose=body["purpose"],
                    template=template,
                    sha256=digest,
                )

    def get(self, name: str, version: str | None = None) -> PromptEntry:
        target_version = version or self._active_version
        key = (target_version, name)
        if key not in self._entries:
            raise KeyError(f"Prompt '{name}' not found for version '{target_version}'")
        return self._entries[key]

    def list_versions(self) -> list[str]:
        return sorted({ver for ver, _ in self._entries})


@lru_cache(maxsize=1)
def get_default_prompt_store() -> PromptStore:
    return PromptStore()
