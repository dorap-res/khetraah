# KhetRaah v2.0

Read the Product PRD PDF first, then the Engineering Buildbook. The Markdown files are editable input for coding agents. The CSV maps requirements to test groups; the JSON is a sandbox-only golden fixture. Open the HTML in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

## Vertical Slice A+B Rust Core

Rust transactional authority for KhetRaah (Vertical Slices A and B), backed by PostgreSQL (`btree_gist` + PostGIS) and verified against the `KR-GOLDEN-001` golden scenario harness.

### Workspace Layout

- `crates/contracts`: Clock abstraction (`SystemClock` / `InjectedClock`), integer-paise INR money (`Paise`), `NUMERIC(18,6)` unit conversions, RFC 9457 `ProblemDetails`, canonical event envelope & SHA-256 JSON hashing, `/api/v1` DTOs, and `GoldenScenarioFixture` loader with production refusal guard.
- `crates/domain`: Explicit Rust state machines (`PlanStatus`, `TaskState`, `RiskOverlay`, `BookingStatus`, `MachineClaimState`, `AllocationState`), DAG topological sort & breakdown replanner, quote confirmation guards, fail-closed policy stubs (soil, seed, warehouse, finance), and production startup guard.
- `crates/storage`: SQLx migrations and single-transaction PostgreSQL repositories (`btree_gist` exclusion mapping `23P01 -> 409 SLOT_CONFLICT`, deterministic ascending `SELECT FOR UPDATE` crew allocation & single-release, `request_idempotency`, `inbound_events` dedup/quarantine, `audit_events`, and `FOR UPDATE SKIP LOCKED` outbox leasing).
- `crates/adapters`: `ChannelAdapter` and `OutboxDispatcher` boundaries with sandbox implementations refused in production.
- `crates/worker`: Transactional worker processing inbound events, expiring overdue holds, and dispatching outbox events outside DB locks.
- `crates/api`: Axum `/api/v1` HTTP server and the `KR-GOLDEN-001` integration test suite (`crates/api/tests/kr_golden_001.rs`).
- `db/migrations`: SQLx PostgreSQL migrations (`0001`–`0003`).
- `tests/fixtures/synthetic/KhetRaah_Golden_Scenario_KR-001.json`: Synthetic golden scenario fixture (`sandbox_only: true`).

### Quickstart

```bash
cp .env.example .env
# Ensure PostgreSQL 16 with btree_gist and PostGIS is running and DATABASE_URL is set
make lint
make build
make test
```
