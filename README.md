# KhetRaah v2.0 — Canonical Contracts & SQLx Baseline

Read the Product PRD PDF first, then the Engineering Buildbook. The Markdown files are editable input for coding agents. The CSV maps requirements to test groups; the JSON is a sandbox-only golden fixture. Open the HTML in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

`crates/contracts` is the single executable contract source of truth for KhetRaah's Rust API, Python AI orchestration (`services/ai`), Next.js PWA (`apps/web`), and PostgreSQL 16 + PostGIS + pgvector schema (`db/migrations`).

## Architecture & Guardrails

- **Rust is the sole business authority** for identity, consent, integer `paise` totals, holds, bookings, and referrals.
- **No floating-point currency or quantities**: all INR amounts use integer `paise` (`i64` / `BIGINT`), and all quantities use exact decimal strings (`DecimalString` / `NUMERIC(18,6)`).
- **No generic PATCH status endpoints** on bookings or plans; every state transition is an explicit typed POST command.
- **Strict AI proposal boundaries**: `Interpretation`, `Intent`, `Slot`, and `ProposedEdge` enforce `#[serde(deny_unknown_fields)]` in Rust, `ConfigDict(extra="forbid")` in Pydantic v2, RFC 9562 UUIDv7 `request_id`, and `proposal_only: true`.
- **Deterministic idempotency**: `contracts::jcs::compute_request_sha256` implements RFC 8785 JSON Canonicalization Scheme (JCS) + SHA-256.

## Commands

```bash
# Export OpenAPI 3.1.0, JSON Schemas, Python Pydantic v2 models, TS client, and validate KR-001
make contract

# Run Rust, Python, and TypeScript contract checks
make test

# Format & lint Rust workspace
make format
make lint

# Run PostgreSQL 16 migration & constraint integration tests
DATABASE_URL=postgres://user:pass@localhost:5432/khetraah_test cargo test -p contracts --test postgres_migrations
```
