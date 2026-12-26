# KhetRaah v2.0

> **From farm need to work done.**  
> Capability-flagged agricultural service orchestration with truthful, FPO-verified manual fallback workflows on day one.

## Baseline Package

Read the Product PRD PDF (`KhetRaah_Product_PRD_v2.0.pdf`) first, then the Engineering Buildbook (`KhetRaah_Engineering_Buildbook_v2.0.pdf`). The Markdown files are editable input for coding agents. The CSV (`KhetRaah_Implementation_Traceability_v2.0.csv`) maps requirements to test groups; the JSON (`KhetRaah_Golden_Scenario_KR-001.json`) is a sandbox-only golden fixture. Open the HTML (`KhetRaah_Harvest_Ledger_Prototype.html`) in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

## Architecture

KhetRaah follows the **Engineering Buildbook v2.0** modular Rust monolith layout:

- `crates/contracts`: Shared typed contracts for connector modes (`PRODUCTION`, `CERTIFIED_SANDBOX`, `MANUAL_FALLBACK`), provenance envelopes, dual-signoff approvals, channel events, vertical workflows, and FPO tickets.
- `crates/domain`: Capability registry per connector/channel/cluster with fail-closed dual sign-off validation, FPO operations desk ticket queue with append-only audit trail, and guest/FPO-assisted onboarding guardrails.
- `crates/adapters`:
  - `ChannelAdapter` trait (`validate`, `normalize`, `capability`, `render`, `send`, `read_delivery`, `health`) + `OutboundScheduler`.
  - Active day-one channels: **PWA** and **Telegram**.
  - Gated channels: **WhatsApp** (AI primary-use eligibility + 24h service-window/template gates) and **Arattai** (48h service-window + contract/template gates).
  - All eight external connectors (`FARMS/CHC`, `Soil Health Card`, `SATHI Seed Trace`, `WDRA Warehouse`, `Regulated Lender`, `PSP`, `OTP`, `Weather/Routing`), all fail-closed in `MANUAL_FALLBACK` on day one with zero unauthorized outbound calls and zero scraping.
- `crates/api`: Axum REST API + static Harvest Ledger PWA and FPO Operations Desk.
- `apps/web`: Mobile-first Harvest Ledger PWA (Farmer 5-vertical workflows, FPO Operations Desk, and Capability Registry governance view).
- `config/capabilities.default.json`: Configuration-driven cluster capability flags (flippable without code changes once approvals and contract tests pass).
- `docs/partner-capability-register.md`: Parallel written-permission and partner-onboarding tracker for all external connectors and gated channels.

## Safety Guardrails

1. **Zero unauthorized scraping or outbound API calls** in `MANUAL_FALLBACK`.
2. **Beej (Seed)** reads tags/QRs strictly as untrusted plain data and never displays a positive verification badge when SATHI returns `SOURCE_UNAVAILABLE`.
3. **Bhandar (Warehouse & Finance)** never issues local receipts, treats stale/unverified capacity as `INQUIRY_ONLY`, and blocks live regulated lender referrals until written legal/partner approval.
4. **Dual sign-off required** (distinct compliance + engineering approvers, written approval reference, passing contract tests, and channel-specific policy gates) before any connector or gated channel can promote from `MANUAL_FALLBACK` to `PRODUCTION`.

## Quickstart

```bash
# Run formatting, clippy, and all unit/contract/integration tests
make check

# Start the API server and Harvest Ledger PWA on http://127.0.0.1:3000
make run
```
