# KhetRaah v2.0

Read the Product PRD PDF first, then the Engineering Buildbook. The Markdown files are editable input for coding agents. The CSV maps requirements to test groups; the JSON is a sandbox-only golden fixture. Open the HTML in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

## Harvest Ledger PWA (`apps/web/`)

Canonical Next.js App Router PWA (`apps/web/`) and OpenAPI contract (`crates/contracts/openapi/openapi.json`) for KhetRaah across Farmer, Partner, and FPO/Operations role surfaces.

### Architecture Boundaries

- **UI Route Groups as Navigation Boundaries Only**: `app/(farmer)`, `app/(partner)`, and `app/(ops)` separate role workflows in the UI, while the Rust backend enforces object-level authorization on every request.
- **Typed OpenAPI Client**: All API calls in `apps/web/` consume the generated TypeScript client derived from `crates/contracts/openapi/openapi.json`.
- **Offline Outbox (`CH-04`)**: The service worker caches public static assets only (never `/api/`, signed media URLs, private responses, or auth tokens). Non-sensitive local drafts are stored in IndexedDB with TTL and cleared on logout. Stale quote revisions are blocked from execution and forced into review.
- **Localization**: Reviewed English (`en`), Hindi (`hi`), and Marathi (`mr`) catalogs cover 100% of labels, statuses, errors, consent screens, and receipts, with integer-paise INR formatting and critical date/money/unit readback.
- **Staged Compliance Pilot Console**: Available at `/compliance` when connected to the Rust `khetraah-api` compliance server (`NEXT_PUBLIC_COMPLIANCE_API_BASE_URL`).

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

# Run Harvest Ledger PWA & Compliance Pilot UI (0.0.0.0:3000)
cd apps/web
npm install
npm run generate:api
npm run dev
```

### Verification

```bash
cd apps/web
npm run check:openapi
npm run typecheck
npm run lint
npm run test:unit
npm run build
npm run check:budget
npm run test:e2e
```

See `docs/compliance/approval-register.md` and `db/migrations/0001_compliance_gates.sql` for the compliance register and schema.
