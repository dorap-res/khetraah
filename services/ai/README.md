# KhetRaah Phase 1 AI Service (`services/ai/`)

Strictly read-only private FastAPI service implementing Phase 1 deterministic guided intake, isolated Sarvam Saaras STT and Document AI OCR adapters, fail-closed policy filters, and the Phase 1 CI safety harness before Phase 2 LangGraph orchestration.

## Architecture & Guardrails

- **Strictly read-only**: No business database credentials or write permissions (`DATABASE_URL`, `POSTGRES_URL`, `PGPASSWORD`, `DB_WRITE_URL`, `SQLX_DATABASE_URL` are explicitly rejected at startup).
- **Buildbook Section 6.2 contract**: `Slot`, `Intent`, and `Interpretation` in `models/requests.py` enforce `ConfigDict(extra="forbid")` and `proposal_only: Literal[True] = True`. Rust and Next.js callers do not require breaking API changes when Phase 2 activates.
- **No autonomous mutations**: Every endpoint returns `proposal_only=True` and `business_action_executed=False`.
- **OCR provenance & unit safety (`KR-10`)**: Soil and seed extractions preserve literal text, original unit, bounding region, and confidence. Missing or unrecognized units remain unnormalized (`normalized_value=None`) and route to `RUST_SOIL_REVIEW`.
- **Untrusted input sanitization (`KR-11`, `KR-18`)**: QR URLs, HTML, and embedded prompt-injection directives are stripped and never executed. Seed checks always return `physical_authenticity="NOT_ESTABLISHED"` and never emit "genuine" claims.
- **Voice readback & fallback (`CH-01`, `CH-02`)**: Sarvam Saaras STT returns an editable transcript, explicit readback items for dates/quantities/amounts (flagging ambiguous spans like `15/50`), and falls back to guided text or FPO human assistance on unclear audio or unsupported locales.

## Endpoints

- `GET /health/live` — Liveness probe (`read_only: true`).
- `GET /health/ready` — Readiness probe including adapter mode and Phase 2 gate status.
- `GET /internal/ai/flags` — Effective feature flags and Phase 2 gate evaluation status.
- `POST /internal/ai/interpret` — Deterministic guided form and template intake router (`Interpretation`).
- `POST /internal/ai/stt` — Isolated Sarvam Saaras STT adapter with readback and fallback (`STTResponse`).
- `POST /internal/ai/extract` — Isolated Sarvam Document AI OCR adapter for `SOIL_CARD` and `SEED_LABEL` (`ExtractResponse`).
- `POST /internal/ai/compose` — Deterministic localized templates (`en-IN`, `hi-IN`, `mr-IN`) verified through fail-closed policy filters (`ComposeResponse`).
- `POST /internal/ai/tts` — Phase 2 Bulbul TTS endpoint (returns HTTP `501` with text fallback notice in Phase 1).

## Running Locally & CI

```bash
make lint-ai  # ruff check services/ai
make test-ai  # pytest services/ai/tests -v
make eval     # Phase 1 CI safety harness (schema, KR-10, KR-11, KR-18, multilingual STT WER <= 25%)
make dev-ai   # Run private FastAPI server on 127.0.0.1:8001
```

## Phase 2 Feature-Flagged Expansion Path

Phase 2 modules (`ENABLE_LANGGRAPH_SUPERVISOR`, `ENABLE_SARVAM_105B_CHAT`, `ENABLE_BULBUL_TTS`, `ENABLE_PGVECTOR_RAG`, `ENABLE_FREEFORM_MULTI_INTENT`) are disabled by default and **forcibly blocked** in `staging` and `production` by `config/flags.py` until a CI-signed `Phase2GateReport` meets all Buildbook Section 9.1 thresholds:

- `>= 900` total utterances (`>= 200` each Marathi, Hindi, English), holdout by speaker/village
- Intent macro F1 `>= 0.90`
- Critical slot exact match `>= 0.95`
- Noisy STT WER `<= 25%`
- Factual source-grounded claims `>= 95%`
- `0` critical adversarial failures
