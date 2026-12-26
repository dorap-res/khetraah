# KhetRaah v2.0

> **From farm need to work done.**  
> Capability-flagged agricultural service orchestration with staged Gate G3 compliance controls and truthful, FPO-verified manual fallback workflows on day one.

## Baseline Package

Read the Product PRD PDF (`KhetRaah_Product_PRD_v2.0.pdf`) first, then the Engineering Buildbook (`KhetRaah_Engineering_Buildbook_v2.0.pdf`). The Markdown files are editable input for coding agents. The CSV (`KhetRaah_Implementation_Traceability_v2.0.csv`) maps requirements to test groups; the JSON (`KhetRaah_Golden_Scenario_KR-001.json`) is a sandbox-only golden fixture. Open the HTML (`KhetRaah_Harvest_Ledger_Prototype.html`) in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

## Architecture

KhetRaah follows the **Engineering Buildbook v2.0** modular Rust monolith layout:

- `crates/contracts`: Shared typed contracts for connector modes (`PRODUCTION`, `CERTIFIED_SANDBOX`, `MANUAL_FALLBACK`), provenance envelopes, dual-signoff approvals, channel events, vertical workflows, FPO tickets, compliance gates, DPDP privacy rights, labour onboarding, and finance fallbacks.
- `crates/domain`: Capability registry per connector/channel/cluster with fail-closed dual sign-off validation, FPO operations desk ticket queue with append-only audit trail, guest/FPO-assisted onboarding guardrails, plus staged compliance gates (`compliance`, `finance`, `labour`, `privacy`).
- `crates/adapters`:
  - `ChannelAdapter` trait (`validate`, `normalize`, `capability`, `render`, `send`, `read_delivery`, `health`) + `OutboundScheduler`.
  - Active day-one channels: **PWA** and **Telegram**.
  - Gated channels: **WhatsApp** (AI primary-use eligibility + 24h service-window/template gates) and **Arattai** (48h service-window + contract/template gates).
  - All eight external connectors (`FARMS/CHC`, `Soil Health Card`, `SATHI Seed Trace`, `WDRA Warehouse`, `Regulated Lender`, `PSP`, `OTP`, `Weather/Routing`), all fail-closed in `MANUAL_FALLBACK` on day one with zero unauthorized outbound calls and zero scraping.
- `crates/api`: Axum REST API serving both the staged compliance gates and capability-flagged connector/workflow/FPO desk endpoints.
- `apps/web`: Mobile-first pilot PWA and FPO Operations Desk.
- `config/capabilities.default.json`: Configuration-driven cluster capability flags (flippable without code changes once approvals and contract tests pass).
- `docs/partner-capability-register.md`: Parallel written-permission and partner-onboarding tracker for all external connectors and gated channels.
- `docs/compliance/approval-register.md` & `db/migrations/0001_compliance_gates.sql`: Compliance approval register and database schema.

## Safety Guardrails & Staged Compliance Gates

1. **Zero unauthorized scraping or outbound API calls** in `MANUAL_FALLBACK`.
2. **Beej (Seed)** reads tags/QRs strictly as untrusted plain data and never displays a positive verification badge when SATHI returns `SOURCE_UNAVAILABLE`.
3. **Bhandar (Warehouse & Finance)** never issues local receipts, treats stale/unverified capacity as `INQUIRY_ONLY`, and keeps regulated lender referrals (`FIN-01`–`FIN-07`) hard-closed (`NO_OUTBOUND_REFERRAL`) until RBI counsel and regulated-entity contracts are signed. Truthful fallback provides an educational checklist, integer-paise hypothetical calculator (`is_hypothetical: true`, `is_live_offer: false`), and `NOT_SUBMITTED` manual handoff receipts while rejecting financial credentials (`PIN`, `OTP`, `Aadhaar`, `CVV`).
4. **Dual sign-off required** (distinct compliance + engineering approvers, written approval reference, passing contract tests, and channel-specific policy gates) before any connector or gated channel can promote from `MANUAL_FALLBACK` to `PRODUCTION`.
5. **Parameterized DPDP Retention & Data Rights (`ID-03`, `OPS-06`, `OPS-10`)**: Configurable retention windows updatable at runtime by Ops, explicit consent capture/withdrawal, and deterministic deletion propagation that preserves records under active legal holds.
6. **Mazdoor Labour Compliance Gate (`LAB-01`, `LAB-06`)**: Gates crew onboarding/dispatch on active counsel-reviewed labour terms, adult verification, statutory minimum wage floor, zero continuous worker location surveillance, and non-retaliatory grievance intake.
7. **Vendor DPA Register, Pilot Brand Isolation, & AI Policy Guard**: Tracks Sarvam AI and India-region cloud DPAs, isolates pilot branding behind configurable tenant labels until trademark clearance, and blocks AI-originated automated wage/lending/access decisions or promises of external third-party erasure.

## Quick Start

```bash
# Rust formatting, clippy, and all unit/contract/integration tests
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Run Rust API server (default 127.0.0.1:8080)
cargo run -p khetraah-api

# Run Invite-Only Pilot PWA (127.0.0.1:3000)
cd apps/web && npm install && npm run dev
```
