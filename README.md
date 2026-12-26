# KhetRaah v2.0 — Harvest Ledger Web Foundation & Staged Compliance Gates

## Baseline Package & Documentation

Read `KhetRaah_Product_PRD_v2.0.pdf` first, then `KhetRaah_Engineering_Buildbook_v2.0.pdf`. The Markdown files (`KhetRaah_Product_PRD_v2.0.md`, `KhetRaah_Engineering_Buildbook_v2.0.md`) are editable input for coding agents. `KhetRaah_Implementation_Traceability_v2.0.csv` maps requirements to test groups; `KhetRaah_Golden_Scenario_KR-001.json` is a sandbox-only golden fixture. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

## Production Web Application (`apps/web/`)

Production-intent Next.js App Router frontend in `apps/web/` implementing the **Harvest Ledger** design system, all 23 Buildbook Section 7 components, role-separated route groups (`(farmer)`, `(partner)`, `(ops)`), Marathi/Hindi/English localization, and automated `KR-20` accessibility CI gates. The Staged Non-Lending Pilot Compliance Desk UI is also available at `/pilot` (connecting to the Rust Compliance API at `NEXT_PUBLIC_API_BASE_URL`, defaulting to `http://127.0.0.1:8080`).

### Architectural Guardrails
- **Authorization boundary**: Next.js route groups organize farmer, partner, and operations views only. They are never authorization boundaries; the Rust backend enforces all object access.
- **PWA security**: `apps/web/public/sw.js` caches only explicit public static assets (`/manifest.webmanifest`, `/icon.svg`) and never caches signed media URLs, private responses, or auth tokens.
- **Fixture mode**: Until all Rust API services are wired to every view, the Harvest Ledger views in `apps/web/` run on typed sandbox fixtures derived from `KR-001` (`apps/web/src/fixtures/kr001.ts`), while `/pilot` connects directly to the Rust Compliance API.
- **Deprecated prototype**: `KhetRaah_Harvest_Ledger_Prototype.html` is archived and deprecated in favor of `apps/web/` (retained with its KR-001 interactive reference flow).

### Local Development & KR-20 Verification

```bash
cd apps/web
npm install
npm run lint
npm run typecheck
npm run check:i18n
npm run build
npm run check:budget
npm run test:kr20
```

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

### Quick Start (Rust Compliance API & Pilot Desk)

```bash
# Rust checks & tests
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Run Rust Compliance API (127.0.0.1:8080)
cargo run -p khetraah-api

# Run Web App & Invite-Only Pilot Desk (127.0.0.1:3000 and /pilot)
cd apps/web && npm install && npm run dev
```

See `docs/compliance/approval-register.md` and `db/migrations/0001_compliance_gates.sql` for the compliance register and schema.
