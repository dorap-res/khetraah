"""Bounded TTL replay cache for retried POST/PUT requests carrying ``Idempotency-Key``.

Pure ASGI middleware so the request body
is streamed untouched and only small, complete responses are buffered for replay.
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .auth import extract_verified_session

IDEMPOTENCY_KEY_HEADER = "idempotency-key"
IDEMPOTENT_REPLAYED_HEADER = "x-idempotent-replayed"
DEFAULT_MAX_ENTRIES = 1024
DEFAULT_TTL_SECONDS = 300.0
MAX_CACHED_BODY_BYTES = 1024 * 1024  # 1 MiB
MAX_KEY_LENGTH = 256

# Authentication responses set or clear cookies and must never be replayed. Assistant chat/voice
# responses carry assistant audio and per-request consent checks, so they are never cached.
# Weather POSTs are private lookups, not writes. Always recheck source approval and freshness.
EXCLUDED_PATH_PREFIXES: tuple[str, ...] = ("/api/v1/auth/", "/api/v1/assistant", "/api/v1/weather/")

CacheKey = tuple[str, str, str]  # (method, uri, scoped key)


@dataclass
class CachedResponse:
    status: int
    content_type: bytes | None
    body: bytes
    inserted_at: float = field(default_factory=time.monotonic)


class IdempotencyStore:
    """Thread-safe bounded FIFO cache with TTL expiry."""

    def __init__(
        self,
        max_entries: int = DEFAULT_MAX_ENTRIES,
        ttl_seconds: float = DEFAULT_TTL_SECONDS,
    ) -> None:
        self._entries: OrderedDict[CacheKey, CachedResponse] = OrderedDict()
        self._max_entries = max(max_entries, 1)
        self._ttl = ttl_seconds
        self._lock = threading.Lock()

    def _prune_expired(self, now: float) -> None:
        while self._entries:
            oldest_key = next(iter(self._entries))
            if now - self._entries[oldest_key].inserted_at >= self._ttl:
                del self._entries[oldest_key]
            else:
                break

    def lookup(self, key: CacheKey) -> CachedResponse | None:
        now = time.monotonic()
        with self._lock:
            self._prune_expired(now)
            entry = self._entries.get(key)
            if entry is None:
                return None
            if now - entry.inserted_at >= self._ttl:
                del self._entries[key]
                return None
            return entry

    def store(self, key: CacheKey, response: CachedResponse) -> None:
        now = time.monotonic()
        with self._lock:
            self._prune_expired(now)
            if key in self._entries:
                # Replace in place, keeping the original eviction position.
                self._entries[key] = response
                return
            while len(self._entries) >= self._max_entries:
                self._entries.popitem(last=False)
            self._entries[key] = response

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)


def _header(scope: Scope, name: bytes) -> list[str]:
    return [
        value.decode("latin-1") for key, value in scope.get("headers", []) if key.lower() == name
    ]


class IdempotencyMiddleware:
    def __init__(self, app: ASGIApp, store: IdempotencyStore) -> None:
        self.app = app
        self.store = store

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT"):
            await self.app(scope, receive, send)
            return

        raw_keys = _header(scope, IDEMPOTENCY_KEY_HEADER.encode())
        key = raw_keys[0].strip() if raw_keys else ""
        path: str = scope.get("path", "")
        if (
            not key
            or len(key) > MAX_KEY_LENGTH
            or any(path.startswith(prefix) for prefix in EXCLUDED_PATH_PREFIXES)
        ):
            await self.app(scope, receive, send)
            return

        session = extract_verified_session(_header(scope, b"cookie"))
        if session is None:
            await self.app(scope, receive, send)
            return

        query = scope.get("query_string", b"").decode("latin-1")
        uri = f"{path}?{query}" if query else path
        cache_key: CacheKey = (
            scope["method"],
            uri,
            f"{session.role.pascal}:{session.actor_id}:{key}",
        )

        cached = self.store.lookup(cache_key)
        if cached is not None:
            await self._replay(cached, send)
            return

        await self._run_and_capture(scope, receive, send, cache_key)

    async def _replay(self, cached: CachedResponse, send: Send) -> None:
        headers = [(b"content-length", str(len(cached.body)).encode())]
        if cached.content_type is not None:
            headers.append((b"content-type", cached.content_type))
        headers.append((IDEMPOTENT_REPLAYED_HEADER.encode(), b"true"))
        await send({"type": "http.response.start", "status": cached.status, "headers": headers})
        await send({"type": "http.response.body", "body": cached.body, "more_body": False})

    async def _run_and_capture(
        self, scope: Scope, receive: Receive, send: Send, cache_key: CacheKey
    ) -> None:
        state: dict[str, Any] = {"start": None, "chunks": [], "size": 0, "cacheable": True}

        async def capture(message: Message) -> None:
            if message["type"] == "http.response.start":
                state["start"] = message
                headers = dict((k.lower(), v) for k, v in message.get("headers", []))
                length = headers.get(b"content-length")
                # Leave large and streaming responses intact rather than buffering them.
                if length is None or not length.isdigit() or int(length) > MAX_CACHED_BODY_BYTES:
                    state["cacheable"] = False
                await send(message)
                return
            if message["type"] == "http.response.body" and state["cacheable"]:
                body = message.get("body", b"")
                state["size"] += len(body)
                if state["size"] > MAX_CACHED_BODY_BYTES:
                    state["cacheable"] = False
                    state["chunks"] = []
                else:
                    state["chunks"].append(body)
                if not message.get("more_body", False) and state["cacheable"]:
                    self._remember(state["start"], b"".join(state["chunks"]), cache_key)
            await send(message)

        await self.app(scope, receive, capture)

    def _remember(self, start: Message | None, body: bytes, cache_key: CacheKey) -> None:
        if start is None:
            return
        status = int(start["status"])
        # Only cache deterministic responses (< 500) so transient server errors stay retryable.
        if status >= 500:
            return
        content_type = None
        for k, v in start.get("headers", []):
            if k.lower() == b"content-type":
                content_type = v
                break
        self.store.store(cache_key, CachedResponse(status, content_type, body))
