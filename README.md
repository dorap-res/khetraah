# KhetRaah v2.1

Read the Product PRD first (`KhetRaah_Product_PRD_v2.0.md`), then the reconciled Engineering Buildbook (`KhetRaah_Engineering_Buildbook_v2.1.md`) and standalone language-neutral contracts in `docs/contracts/`:

- `docs/contracts/openapi.yaml` — OpenAPI 3.1.0 specification covering all 22 endpoint groups, unified RFC 9457 errors, cursor pagination (max 100 rows), and RFC 8785 JCS idempotency rules.
- `docs/contracts/schema.sql` — Complete PostgreSQL 16 DDL for all 22 table families with `btree_gist` exclusions, PostGIS, pgvector, deferred double-entry journal balance trigger, and RLS policies.
- `docs/contracts/schemas/` — Standalone JSON Schema Draft 2020-12 files for `Interpretation`, `QuoteLine`, `DecisionGate`, and `KhetRaah_Golden_Scenario_KR-001.json`.
- `KhetRaah_Implementation_Traceability_v2.1.csv` — Reconciled requirements-to-contract-and-test traceability matrix.
- `KhetRaah_Golden_Scenario_KR-001.json` — Sandbox-only golden acceptance fixture validated against `docs/contracts/schemas/golden-scenario-kr-001.schema.json`.

Open `KhetRaah_Harvest_Ledger_Prototype.html` in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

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

### Quick Start

```bash
# Rust checks & tests
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Run Rust Compliance API (127.0.0.1:8080)
cargo run -p khetraah-api

# Run Invite-Only Pilot PWA (127.0.0.1:3000)
cd apps/web && npm install && npm run dev
```

See `docs/compliance/approval-register.md` and `db/migrations/0001_compliance_gates.sql` for the compliance register and schema.
