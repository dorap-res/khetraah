"""Read a developer's local ``.env`` file into the API process.

Local development only: ``load`` reads nothing when ``APP_ENV`` names another environment,
and it never replaces a variable that already exists, even an empty one. ``KHETRAAH_ENV_FILE``
names another file; an empty value turns loading off. Lines are ``NAME=value`` with ``#``
comments, an optional ``export`` prefix and single or double quotes without escapes.
Multi-line values and ``$VAR`` expansion are not supported; malformed lines are skipped.
Nothing here logs or prints names or values.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

ENV_FILE_VAR = "KHETRAAH_ENV_FILE"
LOCAL_APP_ENVS = frozenset({"", "development", "local"})

_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
# In an unquoted value a comment starts at whitespace followed by "#": "a#b" stays as it is.
_COMMENT = re.compile(r"\s#")
_TRAILING_COMMENT = re.compile(r"\s+#.*")


def _value(raw: str) -> str | None:
    text = raw.strip()
    quote = text[:1]
    if quote in ("'", '"'):
        # A quoted value ends at the matching quote that is last or followed by a comment.
        end = text.find(quote, 1)
        while end != -1:
            rest = text[end + 1 :]
            if not rest or _TRAILING_COMMENT.fullmatch(rest):
                return text[1:end]
            end = text.find(quote, end + 1)
        return None  # unterminated, or other text after the closing quote
    return _COMMENT.split(raw, maxsplit=1)[0].strip()


def _entry(line: str) -> tuple[str, str] | None:
    text = line.strip()
    if not text or text.startswith("#"):
        return None
    if text.startswith("export") and text[6:7].isspace():
        text = text[6:].lstrip()
    name, sep, raw = text.partition("=")
    name = name.strip()
    if not sep or not _NAME.fullmatch(name):
        return None
    value = _value(raw)
    if value is None or "\0" in value:
        return None
    return name, value


def parse(path: str | os.PathLike[str]) -> dict[str, str]:
    """Return the variables in an env file. A missing or unreadable file gives ``{}``."""
    try:
        # utf-8-sig drops a byte order mark; text mode reads CRLF line endings as "\n".
        text = Path(path).read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError):
        return {}
    entries = (_entry(line) for line in text.split("\n"))
    return dict(entry for entry in entries if entry is not None)


def _default_path() -> Path | None:
    configured = os.environ.get(ENV_FILE_VAR)
    if configured is not None:
        return Path(configured) if configured.strip() else None
    try:
        return Path.cwd() / ".env"
    except OSError:
        return None


def load(path: str | os.PathLike[str] | None = None) -> int:
    """Set the variables from an env file that ``os.environ`` lacks and return how many.

    Without ``path`` the file is ``KHETRAAH_ENV_FILE`` if set, else ``.env`` in the current
    directory. Only runs when ``APP_ENV`` is unset, empty, ``development`` or ``local``.
    """
    if os.environ.get("APP_ENV", "").strip().lower() not in LOCAL_APP_ENVS:
        return 0
    if path is None:
        path = _default_path()
        if path is None:
            return 0
    count = 0
    for name, value in parse(path).items():
        if name in os.environ:
            continue
        try:
            os.environ[name] = value
        except (OSError, ValueError):  # a value the platform cannot store, e.g. too long
            continue
        count += 1
    return count
