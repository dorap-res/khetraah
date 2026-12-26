# KhetRaah v2.0

Read the Product PRD PDF first, then the Engineering Buildbook. The Markdown files are editable input for coding agents. The CSV maps requirements to test groups; the JSON is a sandbox-only golden fixture. Open the HTML in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

## High-Density FPO Anchor Clusters, B2B Subscriptions & Pre-Qualification

Rust modular monolith workspace implementing KhetRaah's cluster unit-economics recovery and G5 cohort expansion readiness architecture (PRD v2.0 & Engineering Buildbook v2.0).

### Architecture

- **`crates/contracts`**: Shared typed DTOs, RFC 9457 `ProblemDetails`, service categories, pre-qualification decisions, subscription statuses, and G5 readiness report schemas.
- **`crates/domain`**:
  - `money`: Strictly integer paise (`Paise(i64)`) arithmetic and basis-point threshold checks (zero floating-point arithmetic).
  - `cluster`: `Village`, `FpoRoster`, and `ServiceZone` supporting 6+ contiguous villages under one shared FPO operations roster with BFS polygon contiguity validation.
  - `prequalification`: Deterministic pre-qualification engine executed before Python AI or human support (verifies active service zone, active category, verified non-expired provider supply, valid `[start, end)` time window, no provider exclusivity lock-in, and free core farmer assistance).
  - `subscription`: `OPS-07` FPO B2B seasonal operational subscription lifecycle (`Pilot` -> `Signed` -> `Active`), requiring a written signed contract before counting toward G5 break-even.
  - `delegation`: `ID-02` scoped delegation enforcing aggregated cluster metrics and assigned tasks only for FPO coordinators, prohibiting cross-cluster access and farmer PII exports.
  - `economics`: PRD Section 13.3 unit-economics telemetry ledger, transparent contractual provider-fee validation (never hidden in worker wages or farmer prices), GMV/lender-credit non-revenue separation, and automatic G5 policy gate blocking negative seasonal margin.
- **`crates/storage`**: Transactional repository and durable telemetry outbox matching `db/migrations/0001_fpo_clusters_economics.sql`.
- **`crates/worker`**: Background telemetry outbox processor computing live per-cluster and per-category contribution and publishing G5 gate readiness snapshots.
- **`crates/api`**: Axum HTTP service exposing `/api/v1/*` endpoints and the Harvest Ledger `OPS-07` dashboard at `/ops/fpo-dashboard`.
- **`db/migrations/0001_fpo_clusters_economics.sql`**: PostgreSQL/PostGIS/btree_gist schema with integer paise (`BIGINT`) and policy check constraints.

### Key Endpoints

- `POST /api/v1/requests/prequalify` — Deterministic pre-qualification gate before AI/support routing.
- `GET/POST /api/v1/clusters`, `GET /api/v1/clusters/{cluster_id}` — High-density 6+ contiguous village cluster polygons.
- `POST /api/v1/ops/fpo/subscriptions`, `POST /api/v1/ops/fpo/subscriptions/{subscription_id}/sign` — FPO B2B subscription contract & billing management.
- `GET /api/v1/ops/fpo/clusters/{cluster_id}/dashboard` — `OPS-07` dashboard API enforcing `ID-02` scoped delegation (`x-actor-role`, `x-actor-id`).
- `GET /api/v1/ops/fpo/clusters/{cluster_id}/farmers/export` — Enforces `ID-02`/`OPS-07` block (`403 Forbidden`) against unauthorized farmer PII export.
- `POST /api/v1/telemetry/events`, `GET /api/v1/telemetry/clusters/{cluster_id}/economics` — PRD Section 13.3 unit-economics telemetry ledger.
- `GET /api/v1/gates/g5/{cluster_id}` — Published G5 cohort expansion gate readiness report with excluded/ineligible denominators.
- `GET /ops/fpo-dashboard` — Harvest Ledger `OPS-07` operational UI.

### Local Development & Verification

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Start local API with synthetic non-production sandbox clusters (refused in production):
KHETRAAH_SEED_SANDBOX=1 PORT=8080 cargo run -p khetraah-api
```
