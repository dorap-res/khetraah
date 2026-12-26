# KhetRaah v2.0 — Canonical Contracts, Compliance Gates & SQLx Baseline

Read the Product PRD PDF first, then the Engineering Buildbook. The Markdown files are editable input for coding agents. The CSV maps requirements to test groups; the JSON is a sandbox-only golden fixture. Open the HTML in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

## Canonical Contracts & SQLx Baseline

`crates/contracts` is the single executable contract source of truth for KhetRaah's Rust API, Python AI orchestration (`services/ai`), Next.js PWA (`apps/web`), and PostgreSQL 16 + PostGIS + pgvector schema (`db/migrations`).

### Architecture & Guardrails

- **Rust is the sole business authority** for identity, consent, integer `paise` totals, holds, bookings, and referrals.
- **No floating-point currency or quantities**: all INR amounts use integer `paise` (`i64` / `BIGINT`), and all quantities use exact decimal strings (`DecimalString` / `NUMERIC(18,6)`).
- **No generic PATCH status endpoints** on bookings or plans; every state transition is an explicit typed POST command.
- **Strict AI proposal boundaries**: `Interpretation`, `Intent`, `Slot`, and `ProposedEdge` enforce `#[serde(deny_unknown_fields)]` in Rust, `ConfigDict(extra="forbid")` in Pydantic v2, RFC 9562 UUIDv7 `request_id`, and `proposal_only: true`.
- **Deterministic idempotency**: `contracts::jcs::compute_request_sha256` implements RFC 8785 JSON Canonicalization Scheme (JCS) + SHA-256.

## Staged Compliance Gates for Non-Lending Pilot Launch

This repository implements the staged Gate G3 compliance architecture that unblocks an invitation-only FPO pilot for non-lending farm execution (`Mazdoor` labour, `Yantra` machinery, `Bhandar` storage) while keeping regulated lender referrals (`FIN-01` through `FIN-07`) hard-closed (`NO_OUTBOUND_REFERRAL`) until RBI counsel and regulated-entity contracts are signed.

### Key Capabilities

1. **Hard-Closed Finance Feature Flags (`FIN-01`–`FIN-07`, `OPS-06`)**
   - Feature flags scoped by `(region, category, channel)` default to closed.
   - All live lender endpoints require an active feature flag, active RBI Digital Lending Directions 2025 counsel signoff, signed Regulated Entity contract, and unrevoked lender partner record.
2. **Truthful Finance Fallback (`FIN-02`)**
   - Educational eligibility checklist, clearly labeled integer-paise hypothetical calculator (`is_hypothetical: true`, `is_live_offer: false`), and manual handoff receipts explicitly marked `NOT_SUBMITTED` with zero outbound transmission.
   - Rejects any financial credential fields (`PIN`, `OTP`, `Aadhaar`, `CVV`, banking passwords).
3. **Parameterized DPDP Retention & Data Rights (`ID-03`, `OPS-06`, `OPS-10`)**
   - Configurable retention windows (defaults: `30` days raw media, `30` days unverified drafts, `180` days transcripts) updatable at runtime by Ops without code redeployment.
   - Explicit consent capture and immediate withdrawal (blocking future sharing, logging auditable rights events, never falsely promising external third-party erasure).
   - Deterministic deletion propagation across object storage, search indexes, and caches while preserving records under active legal holds with plain-language explanations.
4. **Mazdoor Labour Compliance Gate (`LAB-01`, `LAB-06`)**
   - Gates crew onboarding and dispatch on active counsel-reviewed labour terms, adult verification, statutory minimum wage floor, and zero continuous worker location surveillance.
   - Non-retaliatory worker and farmer grievance intake.
5. **Vendor DPA Register & Pilot Brand Isolation**
   - Tracks Sarvam AI and India-region cloud DPAs (explicitly requiring validated DPDP controls beyond India hosting region alone) with runtime partner/source revocation.
   - Isolates pilot branding behind configurable tenant labels (`Khed FPO Pilot Desk`, `invite_only: true`, `public_store_listing_enabled: false`) until trademark and domain clearance are archived.
6. **AI Policy Guard**
   - Blocks AI-originated automated wage, lending, or access decisions and promises of external third-party erasure.

## Commands & Quick Start

```bash
# Export OpenAPI 3.1.0, JSON Schemas, Python Pydantic v2 models, TS client, and validate KR-001
make contract

# Rust checks & workspace tests
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Run PostgreSQL 16 migration & constraint integration tests
DATABASE_URL=postgres://user:pass@localhost:5432/khetraah_test cargo test -p contracts --test postgres_migrations

# Run Rust Compliance API (127.0.0.1:8080)
cargo run -p khetraah-api

# Run Invite-Only Pilot PWA (127.0.0.1:3000)
cd apps/web && npm install && npm run dev
```

See `docs/compliance/approval-register.md` and `db/migrations/0001_compliance_gates.sql` for the compliance register and schema.
