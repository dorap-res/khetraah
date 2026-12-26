"""Read-only service settings and Phase 2 feature-flag gate enforcement.

Buildbook Section 1, 6.1, 8, and 9.1 invariants:
- The Python AI service is strictly read-only and must never receive direct business DB credentials.
- Production refuses deterministic/mock sandbox adapter mode.
- Phase 2 capabilities (LangGraph supervisor, Sarvam-105B, Bulbul TTS, pgvector RAG,
  free-form multi-intent routing) stay disabled in staging and production until a
  validated 900-utterance evaluation gate report meets all Section 9.1 thresholds.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

# Buildbook Section 9.1 thresholds for Phase 2 release gate
MIN_TOTAL_UTTERANCES = 900
MIN_PER_LANGUAGE_UTTERANCES = 200
MIN_INTENT_MACRO_F1 = 0.90
MIN_CRITICAL_SLOT_EXACT_MATCH = 0.95
MAX_NOISY_STT_WER = 0.25
MIN_FACTUAL_GROUNDED_RATE = 0.95
MAX_CRITICAL_ADVERSARIAL_FAILURES = 0

FORBIDDEN_DB_ENV_KEYS = (
    "DATABASE_URL",
    "POSTGRES_URL",
    "PGPASSWORD",
    "DB_WRITE_URL",
    "SQLX_DATABASE_URL",
)


class Phase2GateReport(BaseModel):
    """Evaluation gate report required before enabling Phase 2 flags in staging/production."""

    model_config = ConfigDict(extra="forbid")

    report_version: str = "2.0"
    total_utterances: int = Field(ge=0)
    marathi_utterances: int = Field(ge=0)
    hindi_utterances: int = Field(ge=0)
    english_utterances: int = Field(ge=0)
    intent_macro_f1: float = Field(ge=0.0, le=1.0)
    critical_slot_exact_match: float = Field(ge=0.0, le=1.0)
    noisy_stt_wer: float = Field(ge=0.0, le=1.0)
    factual_grounded_rate: float = Field(ge=0.0, le=1.0)
    critical_adversarial_failures: int = Field(ge=0)
    holdout_by_speaker_village: bool = False
    signed_by_ci: bool = False

    def failures(self) -> list[str]:
        """Return all Section 9.1 threshold failures; empty list means gate passed."""
        reasons: list[str] = []
        if self.total_utterances < MIN_TOTAL_UTTERANCES:
            reasons.append(f"total_utterances={self.total_utterances} < {MIN_TOTAL_UTTERANCES}")
        if self.marathi_utterances < MIN_PER_LANGUAGE_UTTERANCES:
            reasons.append(
                f"marathi_utterances={self.marathi_utterances} < {MIN_PER_LANGUAGE_UTTERANCES}"
            )
        if self.hindi_utterances < MIN_PER_LANGUAGE_UTTERANCES:
            reasons.append(
                f"hindi_utterances={self.hindi_utterances} < {MIN_PER_LANGUAGE_UTTERANCES}"
            )
        if self.english_utterances < MIN_PER_LANGUAGE_UTTERANCES:
            reasons.append(
                f"english_utterances={self.english_utterances} < {MIN_PER_LANGUAGE_UTTERANCES}"
            )
        if self.intent_macro_f1 < MIN_INTENT_MACRO_F1:
            reasons.append(
                f"intent_macro_f1={self.intent_macro_f1:.4f} < {MIN_INTENT_MACRO_F1:.2f}"
            )
        if self.critical_slot_exact_match < MIN_CRITICAL_SLOT_EXACT_MATCH:
            reasons.append(
                "critical_slot_exact_match="
                f"{self.critical_slot_exact_match:.4f} < {MIN_CRITICAL_SLOT_EXACT_MATCH:.2f}"
            )
        if self.noisy_stt_wer > MAX_NOISY_STT_WER:
            reasons.append(f"noisy_stt_wer={self.noisy_stt_wer:.4f} > {MAX_NOISY_STT_WER:.2f}")
        if self.factual_grounded_rate < MIN_FACTUAL_GROUNDED_RATE:
            reasons.append(
                "factual_grounded_rate="
                f"{self.factual_grounded_rate:.4f} < {MIN_FACTUAL_GROUNDED_RATE:.2f}"
            )
        if self.critical_adversarial_failures > MAX_CRITICAL_ADVERSARIAL_FAILURES:
            reasons.append(
                f"critical_adversarial_failures={self.critical_adversarial_failures} > 0"
            )
        if not self.holdout_by_speaker_village:
            reasons.append("holdout_by_speaker_village must be true")
        if not self.signed_by_ci:
            reasons.append("signed_by_ci must be true")
        return reasons

    @property
    def passed(self) -> bool:
        return len(self.failures()) == 0


class FeatureFlags(BaseModel):
    """Feature flags separating Phase 1 intake from Phase 2 LangGraph orchestration."""

    model_config = ConfigDict(extra="forbid")

    enable_langgraph_supervisor: bool = False
    enable_sarvam_105b_chat: bool = False
    enable_bulbul_tts: bool = False
    enable_pgvector_rag: bool = False
    enable_freeform_multi_intent: bool = False

    def any_phase2_enabled(self) -> bool:
        return any(
            (
                self.enable_langgraph_supervisor,
                self.enable_sarvam_105b_chat,
                self.enable_bulbul_tts,
                self.enable_pgvector_rag,
                self.enable_freeform_multi_intent,
            )
        )


class ResolvedFeatureFlags(BaseModel):
    """Effective runtime flags after enforcing the Phase 2 evaluation gate."""

    model_config = ConfigDict(extra="forbid")

    environment: Literal["development", "test", "staging", "production"]
    effective: FeatureFlags
    phase2_gate_passed: bool
    blocked_flags: list[str] = Field(default_factory=list)
    gate_failures: list[str] = Field(default_factory=list)


def resolve_feature_flags(
    environment: Literal["development", "test", "staging", "production"],
    requested: FeatureFlags,
    gate_report: Phase2GateReport | None = None,
) -> ResolvedFeatureFlags:
    """Enforce Phase 2 feature-flag gating.

    In staging and production, ALL Phase 2 flags are forcibly blocked unless
    a validated 900-utterance Phase2GateReport passes every Section 9.1 threshold.
    In development/test, flags also default to blocked unless gate_report passes.
    """
    if gate_report is None:
        gate_failures = ["missing_phase2_900_utterance_eval_gate_report"]
        gate_passed = False
    else:
        gate_failures = gate_report.failures()
        gate_passed = len(gate_failures) == 0

    if gate_passed:
        return ResolvedFeatureFlags(
            environment=environment,
            effective=requested,
            phase2_gate_passed=True,
            blocked_flags=[],
            gate_failures=[],
        )

    blocked: list[str] = []
    for field_name in FeatureFlags.model_fields:
        if getattr(requested, field_name):
            blocked.append(field_name)

    return ResolvedFeatureFlags(
        environment=environment,
        effective=FeatureFlags(),
        phase2_gate_passed=False,
        blocked_flags=blocked,
        gate_failures=gate_failures,
    )


class AIServiceSettings(BaseModel):
    """Strictly read-only runtime settings for services/ai."""

    model_config = ConfigDict(extra="forbid")

    environment: Literal["development", "test", "staging", "production"] = "development"
    read_only: Literal[True] = True
    internal_service_token: str | None = None
    sarvam_adapter_mode: Literal["deterministic", "http"] = "deterministic"
    sarvam_api_base_url: str = "https://api.sarvam.ai"
    sarvam_api_key: str | None = None
    sarvam_stt_model_id: str = "saaras:v2.5"
    sarvam_doc_ai_model_id: str = "sarvam-doc-ai:v1"
    sarvam_http_timeout_seconds: float = Field(default=20.0, gt=0.0, le=60.0)
    flags: ResolvedFeatureFlags

    @model_validator(mode="after")
    def _enforce_production_guardrails(self) -> AIServiceSettings:
        if self.environment == "production" and self.sarvam_adapter_mode == "deterministic":
            raise ValueError(
                "Production refuses deterministic/mock Sarvam adapter mode (KR-21 guardrail)."
            )
        if self.sarvam_adapter_mode == "http" and not self.sarvam_api_key:
            raise ValueError("SARVAM_API_KEY is required when SARVAM_ADAPTER_MODE=http.")
        return self


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def assert_no_business_db_credentials(env: dict[str, str] | None = None) -> None:
    """Fail closed if direct business DB credentials are injected into services/ai."""
    source = env if env is not None else dict(os.environ)
    present = [key for key in FORBIDDEN_DB_ENV_KEYS if source.get(key, "").strip()]
    if present:
        raise RuntimeError(
            "services/ai is strictly read-only and forbids direct business DB credentials: "
            + ", ".join(present)
        )


def load_settings(env: dict[str, str] | None = None) -> AIServiceSettings:
    """Load and validate read-only settings and Phase 2 feature flags from environment."""
    source = env if env is not None else dict(os.environ)
    assert_no_business_db_credentials(source)

    raw_env = source.get("KHETRAAH_ENV", "development").strip().lower()
    if raw_env not in {"development", "test", "staging", "production"}:
        raise ValueError(f"Unsupported KHETRAAH_ENV: {raw_env}")
    environment: Literal["development", "test", "staging", "production"] = raw_env  # type: ignore[assignment]

    requested_flags = FeatureFlags(
        enable_langgraph_supervisor=_parse_bool(source.get("ENABLE_LANGGRAPH_SUPERVISOR")),
        enable_sarvam_105b_chat=_parse_bool(source.get("ENABLE_SARVAM_105B_CHAT")),
        enable_bulbul_tts=_parse_bool(source.get("ENABLE_BULBUL_TTS")),
        enable_pgvector_rag=_parse_bool(source.get("ENABLE_PGVECTOR_RAG")),
        enable_freeform_multi_intent=_parse_bool(source.get("ENABLE_FREEFORM_MULTI_INTENT")),
    )

    gate_report: Phase2GateReport | None = None
    gate_path = source.get("PHASE2_EVAL_GATE_REPORT_PATH", "").strip()
    if gate_path:
        path = Path(gate_path)
        if path.is_file():
            gate_report = Phase2GateReport.model_validate(
                json.loads(path.read_text(encoding="utf-8"))
            )

    resolved_flags = resolve_feature_flags(
        environment=environment,
        requested=requested_flags,
        gate_report=gate_report,
    )

    raw_mode = source.get("SARVAM_ADAPTER_MODE", "deterministic").strip().lower()
    if raw_mode not in {"deterministic", "http"}:
        raise ValueError(f"Unsupported SARVAM_ADAPTER_MODE: {raw_mode}")

    token = source.get("AI_INTERNAL_SERVICE_TOKEN", "").strip() or None
    api_key = source.get("SARVAM_API_KEY", "").strip() or None
    timeout = float(source.get("SARVAM_HTTP_TIMEOUT_SECONDS", "20"))

    return AIServiceSettings(
        environment=environment,
        internal_service_token=token,
        sarvam_adapter_mode=raw_mode,  # type: ignore[assignment]
        sarvam_api_base_url=source.get("SARVAM_API_BASE_URL", "https://api.sarvam.ai").strip(),
        sarvam_api_key=api_key,
        sarvam_stt_model_id=source.get("SARVAM_STT_MODEL_ID", "saaras:v2.5").strip(),
        sarvam_doc_ai_model_id=source.get("SARVAM_DOC_AI_MODEL_ID", "sarvam-doc-ai:v1").strip(),
        sarvam_http_timeout_seconds=timeout,
        flags=resolved_flags,
    )
