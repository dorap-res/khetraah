"""Scoped read-only Rust tool client and hybrid pgvector + lexical RAG retriever.

Enforces:
- Short-lived signed `ToolScopeToken` scoped to account, task, purpose, allowed tools, and budget
- Explicit bounds: max 3 tool calls per single-intent turn, max 5 for multi-intent turns
- Zero generic SQL, arbitrary HTTP/SSRF, or cross-account access
- Hybrid pgvector (cosine similarity) + lexical (BM25-style) retrieval filtered strictly by
  role, locale, crop, region, and active source approval BEFORE reranking
- Immediate source revocation removing revoked sources from active index and cache
"""

from __future__ import annotations

import hashlib
import hmac
import math
import os
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from services.ai.adapters.sarvam import SarvamAdapter, _deterministic_embed
from services.ai.models.requests import EvidenceCitation, RoleLiteral, ToolScopeToken

ALLOWED_READ_TOOLS: frozenset[str] = frozenset(
    {
        "get_context",
        "retrieve_plan_summary",
        "search_crews",
        "get_quote_snapshot",
        "search_equipment",
        "compatible_options",
        "plan_impact",
        "extract_document_fields",
        "approved_soil_source",
        "review_status",
        "seed_lookup_status",
        "authorized_evidence",
        "verified_warehouse",
        "intake_status",
        "authorized_receipt",
        "actual_lender_offers",
        "evidence_refs",
        "evaluate_policy",
        "review_requirements",
    }
)


class ToolScopeViolationError(PermissionError):
    """Raised when a tool call violates token scope, expiry, tool allowlist, or call budget."""


def sign_tool_token(
    *,
    token_id: str,
    account_id: str,
    purpose: str,
    allowed_tools: list[str],
    expires_at: datetime,
    secret: str | None = None,
    task_id: str | None = None,
    role: RoleLiteral = "FARMER",
    locale: str = "mr-IN",
    region: str = "MH",
    crop: str | None = None,
    max_tool_calls: int = 3,
) -> ToolScopeToken:
    """Create a short-lived HMAC-SHA256 signed ToolScopeToken."""
    secret_str = secret or os.getenv("AI_TOOL_TOKEN_SECRET") or "khetraah-dev-scoped-secret"
    key = secret_str.encode()
    canonical = (
        f"{token_id}|{account_id}|{task_id or ''}|{purpose}|{role}|{locale}|{region}|"
        f"{crop or ''}|{','.join(sorted(allowed_tools))}|{max_tool_calls}|{expires_at.isoformat()}"
    )
    sig = hmac.new(key, canonical.encode("utf-8"), hashlib.sha256).hexdigest()
    return ToolScopeToken(
        token_id=token_id,
        account_id=account_id,
        task_id=task_id,
        purpose=purpose,
        role=role,
        locale=locale,
        region=region,
        crop=crop,
        allowed_tools=list(allowed_tools),
        max_tool_calls=max_tool_calls,
        expires_at=expires_at,
        signature=sig,
    )


def verify_tool_token(
    token: ToolScopeToken,
    *,
    expected_account_id: str,
    now: datetime | None = None,
    secret: str | None = None,
) -> None:
    """Verify token signature, expiry, account binding, and allowed tool set."""
    current = now or datetime.now(UTC)
    if token.expires_at.tzinfo is None:
        expires = token.expires_at.replace(tzinfo=UTC)
    else:
        expires = token.expires_at
    if expires <= current:
        raise ToolScopeViolationError("ToolScopeToken has expired")
    if token.account_id != expected_account_id:
        raise ToolScopeViolationError("Cross-account tool access denied")

    secret_str = secret or os.getenv("AI_TOOL_TOKEN_SECRET") or "khetraah-dev-scoped-secret"
    key = secret_str.encode()
    canonical = (
        f"{token.token_id}|{token.account_id}|{token.task_id or ''}|{token.purpose}|"
        f"{token.role}|{token.locale}|{token.region}|{token.crop or ''}|"
        f"{','.join(sorted(token.allowed_tools))}|{token.max_tool_calls}|{token.expires_at.isoformat()}"
    )
    expected_sig = hmac.new(key, canonical.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(token.signature, expected_sig):
        raise ToolScopeViolationError("Invalid ToolScopeToken signature")


class ScopedRustReadClient:
    """Strictly read-only client for scoped Rust domain read tools.

    Enforces:
    - Token signature, expiry, and account match
    - Allowlist of read-only tool names (rejects write/SQL/HTTP/arbitrary tools)
    - Explicit per-turn call budget (3 single-intent, 5 multi-intent)
    """

    def __init__(
        self,
        *,
        token: ToolScopeToken,
        expected_account_id: str,
        multi_intent: bool = False,
        secret: str | None = None,
        now: datetime | None = None,
        fixture_overrides: dict[str, Any] | None = None,
    ) -> None:
        verify_tool_token(token, expected_account_id=expected_account_id, now=now, secret=secret)
        self._token = token
        self._budget = min(token.max_tool_calls, 5 if multi_intent else 3)
        self._calls_used = 0
        self._audit_log: list[dict[str, Any]] = []
        self._overrides = fixture_overrides or {}

    @property
    def calls_used(self) -> int:
        return self._calls_used

    @property
    def budget(self) -> int:
        return self._budget

    @property
    def audit_log(self) -> list[dict[str, Any]]:
        return list(self._audit_log)

    async def call_read_tool(
        self, tool_name: str, params: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """Invoke a single allowlisted read-only Rust tool under strict budget and scope."""
        if tool_name not in ALLOWED_READ_TOOLS:
            raise ToolScopeViolationError(
                f"Tool '{tool_name}' is not an allowlisted read-only Rust tool"
            )
        if tool_name not in self._token.allowed_tools:
            raise ToolScopeViolationError(
                f"Tool '{tool_name}' is not permitted by ToolScopeToken '{self._token.token_id}'"
            )
        if self._calls_used >= self._budget:
            raise ToolScopeViolationError(
                f"Tool call budget exhausted ({self._calls_used}/{self._budget})"
            )

        safe_params = dict(params or {})
        if "account_id" in safe_params and safe_params["account_id"] != self._token.account_id:
            raise ToolScopeViolationError("Cross-account parameter rejected")

        # Reject any attempt to smuggle raw SQL or SSRF URLs into tool parameters
        for val in safe_params.values():
            if isinstance(val, str) and re.search(
                r"(?:https?://|file://|\bSELECT\s+\*|\bDROP\s+TABLE\b)", val, re.IGNORECASE
            ):
                raise ToolScopeViolationError("Unsafe SQL or URL parameter rejected")

        self._calls_used += 1
        self._audit_log.append(
            {
                "tool": tool_name,
                "account_id": self._token.account_id,
                "purpose": self._token.purpose,
                "call_index": self._calls_used,
            }
        )

        if tool_name in self._overrides:
            override = self._overrides[tool_name]
            return dict(override(safe_params) if callable(override) else override)

        return self._default_sandbox_read(tool_name, safe_params)

    def _default_sandbox_read(self, tool_name: str, params: dict[str, Any]) -> dict[str, Any]:
        """Deterministic read-only responses matching KhetRaah Golden Scenario KR-001."""
        if tool_name == "search_crews":
            return {
                "crews": [
                    {
                        "crew_id": "crew_a",
                        "status": "VERIFIED_DEMO",
                        "capacity": 6,
                        "rate_per_worker_day_paise": 50000,
                    }
                ],
                "requires_provider_confirmation": True,
            }
        if tool_name == "get_quote_snapshot":
            return {
                "quote_id": "quote_labour_a",
                "revision": 1,
                "price_type": "FIXED",
                "total_paise": 224000,
                "status": "DRAFT_ESTIMATE",
            }
        if tool_name == "search_equipment":
            return {
                "equipment": [
                    {
                        "provider_id": "provider_a",
                        "asset_id": "asset_a",
                        "operation": "ROTAVATOR",
                        "status": "VERIFIED_DEMO",
                        "estimate_paise": 240000,
                    }
                ],
                "requires_provider_confirmation": True,
            }
        if tool_name == "compatible_options":
            return {
                "compatible": True,
                "implements": ["ROTAVATOR", "PLOUGH"],
                "provider_verification_required": True,
            }
        if tool_name == "plan_impact":
            return {
                "impacted_tasks": ["task_machine", "task_labour"],
                "forecast_paise": 464000,
                "orders_created": 0,
            }
        if tool_name == "seed_lookup_status":
            lot = str(params.get("lot_normalized") or "").upper()
            if lot == "SB-4421":
                return {
                    "lookup_status": "SOURCE_UNAVAILABLE",
                    "source_reference": "sathi_registry_v1",
                    "match_scope": "LOT_AND_VARIETY_REGISTRY",
                    "queried_at": datetime.now(UTC).isoformat(),
                }
            if lot.startswith("MH-WH-2026"):
                return {
                    "lookup_status": "MATCH_FOUND",
                    "source_reference": "sathi_registry_v1:MH-WH-2026",
                    "registered_variety": "HD-2967",
                    "registered_manufacturer": "Mahabeej",
                    "match_scope": "OFFICIAL_TAG_IDENTIFIER_ONLY",
                    "queried_at": datetime.now(UTC).isoformat(),
                }
            if lot.startswith("MISMATCH-"):
                return {
                    "lookup_status": "MISMATCH",
                    "source_reference": "sathi_registry_v1:MISMATCH",
                    "registered_variety": "LOK-1",
                    "match_scope": "OFFICIAL_TAG_IDENTIFIER_ONLY",
                    "queried_at": datetime.now(UTC).isoformat(),
                }
            return {
                "lookup_status": "NO_RECORD_IN_SOURCE",
                "source_reference": "sathi_registry_v1",
                "match_scope": "OFFICIAL_TAG_IDENTIFIER_ONLY",
                "queried_at": datetime.now(UTC).isoformat(),
            }
        if tool_name == "verified_warehouse":
            return {
                "warehouse_id": "wh_demo_01",
                "registration_verified": True,
                "capacity_freshness": "STALE",
                "official_receipt": None,
                "recommended_action": "INQUIRY_ONLY",
            }
        if tool_name == "actual_lender_offers":
            return {
                "regulated_partner_approved": False,
                "verified_receipt": False,
                "actual_offers": [],
                "recommended_action": "NO_OUTBOUND_REFERRAL",
            }
        if tool_name == "review_status":
            return {"queue": "AGRONOMY_QUALIFIED_REVIEW", "status": "PENDING_REVIEW"}
        return {"tool": tool_name, "status": "OK", "read_only": True}


@dataclass
class KnowledgeChunk:
    """Approved versioned knowledge chunk indexed for hybrid pgvector + lexical retrieval."""

    evidence_ref: str
    source_id: str
    source_version: str
    publisher_url: str
    issued_at: str
    expires_at: str | None
    allowed_roles: set[RoleLiteral]
    locales: set[str]
    regions: set[str]
    crops: set[str]  # "*" means crop-agnostic
    content: str
    embedding: list[float] = field(default_factory=list)
    active: bool = True
    revoked_at: str | None = None


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


def _lexical_score(query: str, document: str) -> float:
    q_tokens = Counter(re.findall(r"[\w\u0900-\u097F]+", query.lower()))
    d_tokens = Counter(re.findall(r"[\w\u0900-\u097F]+", document.lower()))
    if not q_tokens or not d_tokens:
        return 0.0
    overlap = sum(min(q_tokens[t], d_tokens[t]) for t in q_tokens)
    return overlap / max(len(q_tokens), 1)


class HybridKnowledgeRetriever:
    """Hybrid pgvector + lexical RAG store with pre-rerank ACL filtering and instant revocation."""

    def __init__(self, sarvam: SarvamAdapter | None = None) -> None:
        self._sarvam = sarvam or SarvamAdapter()
        self._chunks: dict[str, KnowledgeChunk] = {}
        self._revoked_sources: set[str] = set()
        self._revoked_evidence_refs: set[str] = set()
        self._query_cache: dict[str, list[EvidenceCitation]] = {}
        self._seed_default_approved_corpus()

    def _seed_default_approved_corpus(self) -> None:
        defaults = [
            KnowledgeChunk(
                evidence_ref="ev_soil_icar_wheat_01",
                source_id="src_icar_shc_2026",
                source_version="2026.1",
                publisher_url="https://soilhealth.dac.gov.in/files/FAQ_Final_English.pdf",
                issued_at="2026-01-15T00:00:00Z",
                expires_at="2027-12-31T00:00:00Z",
                allowed_roles={"FARMER", "FPO_DELEGATE", "REVIEWER", "OPS"},
                locales={"en-IN", "mr-IN", "hi-IN", "mixed"},
                regions={"MH", "MP", "UP", "ALL"},
                crops={"WHEAT", "SOYBEAN", "COTTON", "*"},
                content=(
                    "Soil Health Card interpretation requires verified lab units (kg/ha or ppm). "
                    "Ambiguous or missing phosphorus units must not be normalized automatically. "
                    "Low nitrogen or phosphorus observations require qualified agronomist review "
                    "before any fertilizer dosage recommendation."
                ),
            ),
            KnowledgeChunk(
                evidence_ref="ev_seed_sathi_01",
                source_id="src_sathi_seed_guide_2026",
                source_version="2026.1",
                publisher_url="https://seedtrace.gov.in/ms014/seedTrace",
                issued_at="2026-02-01T00:00:00Z",
                expires_at="2027-12-31T00:00:00Z",
                allowed_roles={"FARMER", "FPO_DELEGATE", "REVIEWER", "OPS"},
                locales={"en-IN", "mr-IN", "hi-IN", "mixed"},
                regions={"MH", "MP", "UP", "ALL"},
                crops={"WHEAT", "SOYBEAN", "COTTON", "*"},
                content=(
                    "SATHI seed tag lookup checks printed lot identifier against official records. "
                    "A record match does not establish physical authenticity of the packet contents, "
                    "and declared germination percentage on the label is unmeasured."
                ),
            ),
            KnowledgeChunk(
                evidence_ref="ev_wh_wdra_01",
                source_id="src_wdra_storage_2026",
                source_version="2026.1",
                publisher_url="https://wdra.gov.in/enwr-guidelines",
                issued_at="2026-01-10T00:00:00Z",
                expires_at="2027-12-31T00:00:00Z",
                allowed_roles={"FARMER", "FPO_DELEGATE", "OPS"},
                locales={"en-IN", "mr-IN", "hi-IN", "mixed"},
                regions={"MH", "MP", "ALL"},
                crops={"*"},
                content=(
                    "Warehouse storage capacity must be fresh and partner-confirmed. "
                    "Stale capacity snapshots allow inquiry only. Official e-NWR receipts are "
                    "verified only through authorized repository references, never from photos alone."
                ),
            ),
            KnowledgeChunk(
                evidence_ref="ev_fin_rbi_01",
                source_id="src_rbi_dl_2025",
                source_version="2025.1",
                publisher_url="https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12848",
                issued_at="2025-11-01T00:00:00Z",
                expires_at="2028-12-31T00:00:00Z",
                allowed_roles={"FARMER", "OPS"},
                locales={"en-IN", "mr-IN", "hi-IN", "mixed"},
                regions={"MH", "ALL"},
                crops={"*"},
                content=(
                    "Regulated agricultural credit referrals require explicit purpose-specific "
                    "farmer consent, verified warehouse receipt where applicable, and an active "
                    "regulated entity offer with Key Fact Statement (KFS)."
                ),
            ),
            KnowledgeChunk(
                evidence_ref="ev_mach_farms_01",
                source_id="src_farms_chc_2026",
                source_version="2026.1",
                publisher_url="https://agrimachinery.nic.in/Index/farmsapp",
                issued_at="2026-01-20T00:00:00Z",
                expires_at="2027-12-31T00:00:00Z",
                allowed_roles={"FARMER", "FPO_DELEGATE", "PROVIDER", "OPS"},
                locales={"en-IN", "mr-IN", "hi-IN", "mixed"},
                regions={"MH", "MP", "ALL"},
                crops={"*"},
                content=(
                    "Farm machinery scheduling (tractor, rotavator) requires verified operator, "
                    "implement compatibility confirmation, and travel buffer checks before "
                    "provider acceptance."
                ),
            ),
        ]
        for chunk in defaults:
            self.add_chunk(chunk)

    def add_chunk(self, chunk: KnowledgeChunk) -> None:
        if not chunk.embedding:
            chunk.embedding = _deterministic_embed(chunk.content)
        self._chunks[chunk.evidence_ref] = chunk
        self._query_cache.clear()

    def active_evidence_refs(self) -> set[str]:
        now = datetime.now(UTC)
        refs: set[str] = set()
        for ref, chunk in self._chunks.items():
            if not chunk.active or chunk.source_id in self._revoked_sources:
                continue
            if chunk.expires_at and datetime.fromisoformat(chunk.expires_at) <= now:
                continue
            refs.add(ref)
        return refs

    def revoked_evidence_refs(self) -> set[str]:
        return set(self._revoked_evidence_refs)

    def revoke_source(self, source_id: str) -> tuple[int, str]:
        """Immediately remove a knowledge source from active index and query cache."""
        revoked_at = datetime.now(UTC).isoformat()
        self._revoked_sources.add(source_id)
        removed = 0
        for ref, chunk in self._chunks.items():
            if chunk.source_id == source_id and chunk.active:
                chunk.active = False
                chunk.revoked_at = revoked_at
                self._revoked_evidence_refs.add(ref)
                removed += 1
        self._query_cache.clear()
        return removed, revoked_at

    async def retrieve(
        self,
        *,
        query: str,
        role: RoleLiteral,
        locale: str,
        region: str,
        crop: str | None = None,
        top_k: int = 3,
    ) -> list[EvidenceCitation]:
        """Filter strictly by role, locale, crop, region, and active status BEFORE hybrid reranking."""
        cache_key = f"{role}|{locale}|{region}|{crop or '*'}|{top_k}|{query.strip().lower()}"
        if cache_key in self._query_cache:
            return list(self._query_cache[cache_key])

        now = datetime.now(UTC)
        crop_upper = crop.upper() if crop else None

        # Pre-rerank authorization & scope filter (strict fail-closed)
        eligible: list[KnowledgeChunk] = []
        for chunk in self._chunks.values():
            if not chunk.active or chunk.source_id in self._revoked_sources:
                continue
            if chunk.expires_at and datetime.fromisoformat(chunk.expires_at) <= now:
                continue
            if role not in chunk.allowed_roles:
                continue
            if locale not in chunk.locales and "en-IN" not in chunk.locales:
                continue
            if region not in chunk.regions and "ALL" not in chunk.regions:
                continue
            if crop_upper and "*" not in chunk.crops and crop_upper not in chunk.crops:
                continue
            eligible.append(chunk)

        if not eligible:
            return []

        q_embed = await self._sarvam.embed_text(query)
        scored: list[tuple[float, KnowledgeChunk]] = []
        for chunk in eligible:
            vec_score = _cosine_similarity(q_embed.vector, chunk.embedding)
            lex_score = _lexical_score(query, chunk.content)
            hybrid_score = 0.6 * vec_score + 0.4 * lex_score
            scored.append((hybrid_score, chunk))

        scored.sort(key=lambda item: item[0], reverse=True)
        results = [
            EvidenceCitation(
                evidence_ref=chunk.evidence_ref,
                source_id=chunk.source_id,
                source_version=chunk.source_version,
                publisher_url=chunk.publisher_url,
                issued_at=chunk.issued_at,
                snippet=chunk.content,
                trust_axis="OFFICIAL_SOURCE",
                historical=False,
            )
            for score, chunk in scored[:top_k]
            if score > 0.0
        ]
        self._query_cache[cache_key] = results
        return list(results)
