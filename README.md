# KhetRaah v2.1

Read the Product PRD first (`KhetRaah_Product_PRD_v2.0.md`), then the reconciled Engineering Buildbook (`KhetRaah_Engineering_Buildbook_v2.1.md`) and standalone language-neutral contracts in `docs/contracts/`:

- `docs/contracts/openapi.yaml` — OpenAPI 3.1.0 specification covering all 22 endpoint groups, unified RFC 9457 errors, cursor pagination (max 100 rows), and RFC 8785 JCS idempotency rules.
- `docs/contracts/schema.sql` — Complete PostgreSQL 16 DDL for all 22 table families with `btree_gist` exclusions, PostGIS, pgvector, deferred double-entry journal balance trigger, and RLS policies.
- `docs/contracts/schemas/` — Standalone JSON Schema Draft 2020-12 files for `Interpretation`, `QuoteLine`, `DecisionGate`, and `KhetRaah_Golden_Scenario_KR-001.json`.
- `KhetRaah_Implementation_Traceability_v2.1.csv` — Reconciled requirements-to-contract-and-test traceability matrix.
- `KhetRaah_Golden_Scenario_KR-001.json` — Sandbox-only golden acceptance fixture validated against `docs/contracts/schemas/golden-scenario-kr-001.schema.json`.

Open `KhetRaah_Harvest_Ledger_Prototype.html` in a browser, simulate Provider A breakdown, review Provider B quote, request the replacement and switch to Provider to accept. Switch FPO / Operations to review soil evidence. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.
