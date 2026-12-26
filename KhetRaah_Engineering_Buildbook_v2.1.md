# KhetRaah
## Engineering buildbook and implementation contracts | v2.1

**Companion to:** KhetRaah Product PRD v2.0, `KhetRaah_Implementation_Traceability_v2.1.csv`, `KhetRaah_Golden_Scenario_KR-001.json`, and standalone contracts in `docs/contracts/` (`openapi.yaml`, `schema.sql`, `schemas/`)  
**Date:** 26 December 2026 | **Status:** Reconciled v2.1 contract baseline; no deployed production services  
**Purpose:** A reproducible specification of Rust transactions, Python AI orchestration, Next.js experiences, data/API/event contracts, algorithms, adversarial tests, environments and acceptance. Standalone OpenAPI 3.1, JSON Schema Draft 2020-12, and PostgreSQL DDL files in `docs/contracts/` are the language-neutral contract source of truth for Sprint 1 implementation.

> **v2.1 Contract Reconciliation Summary:**
> - **Booking state:** Standardized to `AWAITING_PROVIDER` across all state tables, examples, golden fixtures, OpenAPI, and SQL DDL.
> - **Seed lookup state:** Standardized to `NO_RECORD_IN_SOURCE` matching `SEED-04`.
> - **Soil review states:** Standardized lifecycle distinguishing `NEEDS_CORRECTION` (before submission when OCR/units/plot-crop are ambiguous) from `REVIEW_PENDING` (during qualified human review).
> - **Unified risk overlay enum:** `NONE`, `SUPPLY_RISK`, `PREDECESSOR_RISK`, `SOURCE_STALE`, `SOURCE_UNCERTAIN`, `UNKNOWN_END`, `DEADLINE_RISK`, `BUDGET_RISK`, `SAFETY_REVIEW`.
> - **Quote lines (`QuoteLine`):** Every line carries both typed `kind` and human-readable `label`, plus integer `amount_paise`.
> - **Decision gates (`DecisionGate`):** Formalized `decision_gates` linking evidence tasks (e.g., soil review) to downstream decisions outside the physical work task DAG.
> - **AI `Interpretation` contract:** Reconciled Sections 4.1 and 6.2 (`UUIDv7` `request_id`, typed `list[Slot]`, `proposed_edges` for `PL-02`, `proposal_only=True`, passing Pydantic `ConfigDict(extra="forbid")`).
> - **HTTP & Idempotency:** Formalized RFC 9457 error envelope, cursor pagination (max 100 rows), and RFC 8785 JCS canonicalization for `request_sha256` in `docs/contracts/openapi.yaml`.
> - **Database DDL:** Complete PostgreSQL DDL for all 22 table families with `btree_gist`, PostGIS, pgvector, double-entry journal balance trigger, and RLS policies in `docs/contracts/schema.sql`.

---

## 1. Engineering decisions and boundaries

The invariant: an AI utterance cannot become a business commitment. Rust owns identity, authorization, consent, quote totals, availability, plan revisions, business states, payments and referrals. Python interprets language/media, proposes task drafts, retrieves approved evidence and generates bounded explanatory content. Next.js PWA is the canonical farmer/partner/operations surface; messaging adapters are not state authorities. Start with a Rust modular monolith plus deployable transaction worker and isolated Python AI, rather than distributed writes for each booking.

| Decision | Implementation | Revisit when |
|---|---|---|
| Public backend | Rust Axum + Tokio, Tower middleware, Serde, SQLx/Postgres, utoipa/OpenAPI; explicit domain modules | Measured contention or domain-team split |
| AI | Python stable supported release, FastAPI, Pydantic v2, async HTTP, LangGraph typed/checkpointed graph; Sarvam adapters | Model/latency/privacy requirement changes |
| Frontend | Next.js App Router / TypeScript; Android-friendly PWA with responsive partner/ops; generated OpenAPI client | Native Android only after actual offline/device needs |
| Persistence | Postgres + PostGIS + pgvector; numeric quantities, integer paise, range constraints, transactional outbox; private media bucket | Measured storage/tenancy/index requirements |
| Cache | Redis rate buckets, short cache and queue acceleration; no canonical slots, quotes, payments | Cache outages safely degrade, DB remains truth |
| Jobs | PostgreSQL inbox/outbox/jobs; SKIP LOCKED leases, retry schedule and DLQ | Queue/DB load justifies broker, keep event schema |
| Cloud | India-region managed DB/containers, private media bucket, KMS/secrets, TLS ingress, OpenTelemetry, Terraform | Vendor selection after DPA/budget review |
| Versioning | Supported stable toolchains pinned in lockfiles; model/source/schema/terms versions pinned and tested | Security patches and controlled upgrades |

Flow: channels and web → Rust authenticated ingress → durable inbound event → worker → Python read-only interpretation → Rust case/plan and domain reads → proposal → farmer confirmation and provider acceptance commands → DB transaction + append event/outbox → channel renderer or PWA status. Provider, reviewer and regulated partners access scoped endpoints only. AI never sees arbitrary storage or user credentials.

### 1.1 Repository layout

- `docs/contracts/`: Language-neutral v2.1 contract baseline — `openapi.yaml` (OpenAPI 3.1), `schema.sql` (complete PostgreSQL DDL), `schemas/` (JSON Schema Draft 2020-12 for `Interpretation`, `QuoteLine`, `DecisionGate`, and `KhetRaah_Golden_Scenario_KR-001.json`), and `fixtures/` (validated JSON fixtures).
- `apps/web`: `app/(farmer)/start, home, plan, assistant, requests/[id], quotes/[id], soil/[id], seed/[id], warehouse/[id], finance/[id], support, profile`; `app/(partner)/inbox, calendar, fleet, crew, intake, records`; `app/(ops)/queue, case, verification, review, disputes, reconciliation, audit, settings`. `components`, `locale`, `design tokens`, `offline outbox`, `generated API`, `Playwright`.
- `crates/api`: Axum router, auth, request context, errors, telemetry. `crates/domain`: identity, consent, farm, plan, case, market, labour, machinery, evidence, soil, seed, warehouse, finance, payment, dispute, notification, policy. `crates/storage`: SQLx transaction repository. `crates/adapters`: channel drivers, partner/PSP/OTP/media/routing. `crates/worker`: inbox/outbox, leasing, notifications, retries, timeout jobs. `crates/contracts`: typed commands, enums/events/versioned JSON/OpenAPI.
- `services/ai`: `app/main.py`, `models/requests.py`, `graph/intake.py`, `graph/retrieval.py`, `graph/compose.py`, `skills/labour, machine, soil, seed, warehouse, finance`, `adapters/sarvam.py`, `policy/filters.py`, versioned prompts, eval datasets/harness/tests. Private AI service, no public credentials or direct business DB writes.
- `db/migrations` SQLx; `tests/integration`, `fixtures/synthetic`, `contracts`, `golden`, `load`, `security`; `infra/compose` and `terraform`; `docs/ADR`, runbooks, partner capability/approval register.
- Root task runner: `make dev, migrate, seed-test` (cannot run in prod), `format, lint, test, eval, build, contract, smoke, deploy-staging`. `.env.example` only placeholders. CI builds components and tests real PostgreSQL/PostGIS/pgvector plus approved sandbox drivers.

## 2. Data ownership and enforceable invariants

Use UUID (prefer consistent UUIDv7), UTC timestamps with user timezone, canonical village IDs from approved dataset and optional PostGIS point with precise-location consent. No external subject as PK. Every write has actor context, trace, row version where applicable; tenant, relation, role and purpose authorization checked in queries. Encrypt/restrict sensitive data. Evidence is separate from model explanation. INR integer paise, quantities `NUMERIC(18,6)` or precise conversion with original literal/unit and conversion version; no floating financial arithmetic. Display original unit and approximate conversions separately. Use `[start,end)` intervals; touching boundaries do not overlap only if logistics buffers permit.

Complete PostgreSQL DDL for all 22 table families below (plus `request_idempotency`) is published in `docs/contracts/schema.sql`.

| # | Aggregate / tables | Important fields/relations | Enforced invariants |
|---|---|---|---|
| 1 | `accounts`; `identities`; `otp_challenges`; `sessions` | account, status, locale, channel/external subject hash, encrypted contact, verified/revoked, challenge expiry/attempts, auth step-up | unique active channel+subject; no inferred phone merge, verified link and revocation |
| 2 | `organisations`; `memberships`; `provider_profiles` | org, type, territory, role/scope/expiry, provider service status and verification | tenant relation; no self-approved important decision |
| 3 | `consent_events`; `delegations`; `data_rights` | subject, actor, purpose, recipient, field list, scope hash, policy version, issue/expiry/withdraw, assistance scope, rights case | append event, valid purpose check before share, user confirmation attributed |
| 4 | `villages`; `service_zones`; `farms`; `plots`; `seasons` | canonical code/version/geom, owner/operator, declared area/unit/normalized, crop/season, user-confirmed location precision | tenant vs owner separate, no compulsory title; plot/season evidence isolated |
| 5 | `work_plans`; `plan_revisions`; `tasks`; `task_dependencies`; `decision_gates` | plan/plot/season, revision, budget, task kind, window/latest, quantity, state+overlay, current booking/evidence, required edge/source/waive reason, decision gate (`required_evidence_task`, `blocks_decision`, `source`, `scope`) | immutable revisions, no cycles, same plan/scope; legal/safety gates not waivable; decision gates separate from physical work DAG |
| 6 | `conversations`; `messages`; `inbound_events`; `jobs` | account/case, channel, unique external event, hash, sanitized payload refs, attempt/lease/backoff/DLQ | identical callback replay one effect, different hash quarantine, retention |
| 7 | `media`; `extracted_fields`; `assertions` | object key/scan/mime/hash/owner/purpose/expiry, literal/unit/region/confidence/correction, source reference/version/time/scope/expiry/verifier | clean scoped object only; evidence append-only; no source means no positive claim |
| 8 | `providers`; `provider_verifications`; `rate_cards` | org, category/zone/status, evidence+expiry, basis/inclusions/min/fees/effective/policy | valid verified active scope; quote snapshots immutable |
| 9 | `crews`; `crew_capacity_slots`; `labour_allocations` | crew, shift or named capacity unit, capacity/reserved, hold/order quantity/status | lock slot atomic allocation, no capacity overrun, release exactly once |
| 10 | `equipment`; `machine_claims`; `maintenance` | asset/task/implement, operator, zone, occupied range incl travel buffer, status, hold expiry | exclude overlapping active claims including maintenance |
| 11 | `route_batches`; `batch_members`; `dispatch_allocations` | asset, sequence/route evidence, cost, allocation mode, member opt-in/quote | independent farmer consents, sums exact, no confirmed price inflation |
| 12 | `quotes`; `quote_lines`; `holds`; `bookings` | task/provider/quote rev, scope hash/terms hash, line `kind`+`label`+`amount_paise`, expiry, claim/hold, booking status (`AWAITING_PROVIDER`, etc.)/version/provider times | immutable snap, idempotent action, atomic capacity; booking distinct from payment |
| 13 | `job_events`; `attendance`; `meter`; `completion_reviews` | job code/party, actual quantity/unit/time/evidence, dispute state | no unilateral two-party completion, variance not auto charged |
| 14 | `invoices`; `payment_intents`; `payment_events`; `journal_entries`; `journal_lines`; `settlements` | accepted quote/variance, PSP event unique/ref, debit/credit paise, provider/cash ack/settlement | one event/one balanced journal (deferred trigger), reversal entries, no lender funds |
| 15 | `soil_reports`; `soil_measurements`; `soil_reviews` | plot/card/lab/date, field literal/value/unit/qualifier/region, sources, reviewer decisions/expiry, state (`NEEDS_CORRECTION`, `REVIEW_PENDING`, etc.) | ambiguous unit not normalized; recommendation requires valid evidence/review |
| 16 | `seed_checks`; `seed_fields`; `seed_evidence` | label identifiers/declared qualities, source query/result/time/scope, reviewer and status (`NO_RECORD_IN_SOURCE`, etc.) | no genuine state; match source+freshness, label != actual quality |
| 17 | `warehouses`; `registrations`; `capacity_snapshots`; `intake_orders` | org/registration scope/expiry, commodity, verified capacity timestamp, declared qty, slot/assay/accepted weight/fees | stale capacity inquiry only, partner accepts appointment |
| 18 | `deposits`; `official_receipts`; `official_receipt_keys`; `receipt_events` | measured weight/grade, issuer/repository namespace+receipt ref, verified source/status/lien | unique official ref, no local issuance; pledge source verified only |
| 19 | `lender_connections`; `lender_offers`; `referrals`; `referral_events` | approved entity/capabilities, actual terms/APR/KFS/validity, receipt scope, offer/consent ref, external ref/status/version | no underwriting/custody; consent validity and idempotency; partner status only |
| 20 | `cases`; `assignments`; `disputes`; `notes` | task/owner, severity/SLA, reason/evidence/decision/appeal, visibility | reasoned review, scope, dual control; audit history not rewritten |
| 21 | `sources`; `knowledge_documents`; `chunks` | publisher/URL/permission, scope crop/region/lang, issue/expiry, approval/version/checksum, pgvector embedding | current approved scoped retrieval only; public corpus never raw farmer data |
| 22 | `outbox`; `notifications`; `deliveries`; `audit_events` | event id/aggregate version/type/trace & limited payload, channel policy/recipient/template/delivery, actor/reason/action | same transaction audit and outbox, dedup, receipt ≠ business state |

### 2.1 PostgreSQL reference constraints and canonical DDL

The complete executable PostgreSQL DDL for all 22 table families, foreign keys, `btree_gist` slot exclusions, `labour_allocations`, `bookings`, `quotes`, `quote_lines`, `consent_events`, `outbox`, deferred double-entry journal balance trigger, and Row-Level Security (RLS) policies lives in `docs/contracts/schema.sql`. Key core invariants include:

- **Extensions:** `btree_gist`, `postgis`, and `vector` (`pgvector`).
- **Machine exclusion (`machine_no_overlap`):** `EXCLUDE USING gist (machine_id WITH =, occupied WITH &&) WHERE (state IN ('HELD','CONFIRMED','IN_SERVICE','MAINTENANCE'))` with `[start, end)` non-empty range checks. Maps SQLSTATE `23P01` to HTTP `409 SLOT_CONFLICT`. Expired holds must transition to `EXPIRED` in transaction before a new claim; maintenance shares the same exclusion ledger.
- **Crew capacity allocation (`crew_shift_no_overlap` + `labour_allocations`):** Canonical non-overlapping shifts (`EXCLUDE USING gist (crew_id WITH =, tstzrange(shift_start, shift_end, '[)') WITH &&)`). Spanning multiple slots, select all in deterministic ascending `slot_id` order with `SELECT ... FOR UPDATE`, reject if any lacks requested workers, increment all or rollback. Release only by transitioning `labour_allocations` `ACTIVE → RELEASED` under lock and decrementing by the persisted `worker_count`, never user-sent quantity. No external I/O while holding DB locks.
- **Idempotency (`request_idempotency`) and RFC 8785 JCS canonicalization:** Keyed by `(actor_id, operation, idem_key)`. Before hashing, schema-validate the JSON request body (including quote revision, terms hash, total paise, and consent scope) and serialize it using **RFC 8785 JSON Canonicalization Scheme (JCS)**: UTF-8 encoding, object member keys sorted lexicographically by UTF-16 code units, no insignificant whitespace, and deterministic number formatting (all currency amounts are integer paise and quantities are decimal strings). Compute lowercase hex SHA-256 (`request_sha256`, 64 hex chars). An identical `(actor_id, operation, idem_key)` with matching `request_sha256` replays the stored response; a differing `request_sha256` returns HTTP `409` with `code: "IDEMPOTENCY_KEY_REUSED"`. Persist result + domain state + audit + outbox in the same transaction. Partner/PSP callbacks use separate durable external keys in `inbound_events` (`UNIQUE (provider, external_id)`).
- **Double-entry money ledger:** Accepted quote and invoice are separate from PSP callback. Verified provider event ID, merchant, reference, amount, and authoritative status are checked. Each posted `journal_entries` record is validated by a `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED` (`enforce_journal_entry_balanced`) requiring at least 2 `journal_lines`, nonnegative `debit_paise`/`credit_paise` (with exactly one side positive per line), and `SUM(debit_paise) = SUM(credit_paise)`. Corrections use reversal entries rather than rewriting history. Cash requires two-party acknowledgement. No lender disbursement/repayment ledger and no storage of PIN/OTP/card credentials.
- **Row-Level Security (RLS):** Tenant- and account-scoped tables (`farms`, `plots`, `work_plans`, `consent_events`, `bookings`, `soil_reports`, `seed_checks`, `referrals`, `cases`, `audit_events`, etc.) enable RLS with policies scoped to session context (`app.current_account_id`, `app.current_org_id`, `app.current_role`).

## 3. State machines and dependency-aware work planning

Use explicit Rust enums/transition methods, never generic `PATCH` status endpoints. Task state is a projection of canonical domain state. The unified **risk overlay enum** is:

`NONE | SUPPLY_RISK | PREDECESSOR_RISK | SOURCE_STALE | SOURCE_UNCERTAIN | UNKNOWN_END | DEADLINE_RISK | BUDGET_RISK | SAFETY_REVIEW`

Risk overlays may coexist with a `CONFIRMED` state and never trigger automatic cancellation. Every state transition carries `expected_version`.

| Aggregate | Event | From → To | Guard/result |
|---|---|---|---|
| Plan task | validate draft | `DRAFT` / `NEEDS_DETAIL` → `READY_TO_SEARCH` | confirmed required slots and scope |
| Plan task | options | `READY_TO_SEARCH` → `AWAITING_FARMER` or `NOT_AVAILABLE` | fresh eligible source, honest no-match |
| Booking | confirm quote | `QUOTED` → `AWAITING_PROVIDER` (with active hold) | actor, terms/rev/total/expiry, active hold |
| Booking | accept | `AWAITING_PROVIDER` → `CONFIRMED` | provider scoped/verified, hold not expired |
| Booking | expire/decline | `AWAITING_PROVIDER` → `EXPIRED` / `DECLINED` | time or explicit partner decline, release once |
| Booking | reschedule | `CONFIRMED` → `REVISION_PENDING` | preserve old booking until safe decision, new revision/consents |
| Booking | breakdown | `CONFIRMED` / `IN_SERVICE` → `CANCELLED` or `COMPLETION_PENDING` | incident/actual work, release future slot; affected plan risk |
| Booking | arrive/start | `CONFIRMED` → `IN_SERVICE` | authorized party/job code/approved manual |
| Booking | work evidence | `IN_SERVICE` → `COMPLETION_PENDING` | actual quantity/time/evidence |
| Booking | acknowledge | `COMPLETION_PENDING` → `COMPLETED` | both parties; agreed variance or dispute |
| Booking | dispute | eligible state → `DISPUTED` | complaint and retained prior facts |
| Soil | extract | `UPLOADED` → `SCANNED` → `EXTRACTED` or `FAILED` | safe file, typed fields/provenance |
| Soil | flag ambiguity | `EXTRACTED` → `NEEDS_CORRECTION` | missing/ambiguous unit or plot/crop mismatch; no dosage released |
| Soil | submit review | `EXTRACTED` / `NEEDS_CORRECTION` → `REVIEW_PENDING` | farmer submits corrected/annotated card for qualified human review |
| Soil | reviewer decision | `REVIEW_PENDING` → `APPROVED` / `INCOMPLETE` / `REJECTED` | contextual validity, authorized source/qualified reviewer |
| Seed | lookup | `EXTRACTED` → `LOOKUP_PENDING` → `MATCH_FOUND` / `MISMATCH` / `NO_RECORD_IN_SOURCE` / `SOURCE_UNAVAILABLE` / `UNREADABLE` / `REVIEW_PENDING` | permitted source, matching fields and freshness |
| Storage | intake | `REQUESTED` → `APPOINTMENT_CONFIRMED` → `ARRIVED` → `ASSAYED` → `DEPOSIT_ACCEPTED` / `REJECTED` → `STORED` → `RELEASED` | registered partner, measured evidence, charges |
| Receipt | verify | `RECEIPT_PENDING` → `SOURCE_ISSUED` / `VERIFIED` → `PLEDGED` / `UNPLEDGED` / `INVALID` | authorized repository assertion only |
| Finance | submit | `DRAFT` → `CONSENTED` → `SUBMISSION_PENDING` / `SUBMITTED` / `DELIVERY_UNKNOWN` → `PARTNER_REVIEW` | approved partner, verified receipt, consent/offer/terms |
| Finance | partner status | `PARTNER_REVIEW` → `MORE_INFO` / `SANCTIONED` / `DECLINED` / `WITHDRAWAL_REQUESTED` → `DISBURSED` / `CLOSED` if appropriate | verified partner callback/status, ordering checks |
| Payment | PSP callback | `CREATED` → `PENDING` → `PAID` / `FAILED` / `EXPIRED`; `PAID` → `REFUND_PENDING` → `REFUNDED` / `REFUND_FAILED` | exact invoice/reference/signature/merchant |
| Support | assign/resolve | `OPEN` → `ASSIGNED` → `REVIEW` / `WAITING_PARTY` → `RESOLVED` → `APPEALED` / `CLOSED` | reason, evidence, decision, party notice |

Resolution metrics separate verified job, evidence check, accepted referral and actual loan partner outcome. Finance coordination case "done" does not imply lending.

### 3.1 Planner algorithm and decision gates

Input: task graph `G=(V,E)`, requested and `latest_finish` from farmer/expert, duration from provider-confirmed estimate, dependency kind `REQUIRED`/`OPTIONAL`/`SYSTEM_GATE` with source, `decision_gates` (`required_evidence_task`, `blocks_decision`, `source`, `scope`), location/compatibility, approved evidence, business state, budget and quote versions. Topological sort rejects any cycle. Unknown duration or crop condition is never filled as fact. Crop-specific suggestions require approved regional/stage source or qualified reviewer and user confirmation. Weather/advisory timestamp if permitted; no generic safety guarantee inferred.

**Decision gates (`decision_gates`):** Evidence tasks such as soil card review (`task_soil`) may gate downstream farmer decisions (`INPUT_PURCHASE_DECISION`, `SEED_SOWING_DECISION`, `FINANCE_REFERRAL_DECISION`, `STORAGE_RELEASE_DECISION`) with `scope: "OUTSIDE_WORK_TASK_DAG"`. Keeping advisory gates separate from physical work dependencies ensures a pending soil review (`NEEDS_CORRECTION` or `REVIEW_PENDING`) blocks unsupported fertilizer dosage without falsely cancelling or blocking unrelated mechanical tillage or labour cleanup unless explicitly opted into `WITHIN_WORK_TASK_DAG`.

~~~text
on business_event(event):
  lock plan revision
  read current task/booking/evidence status, dependency edges, and decision_gates
  proposal = copy of current revision
  for task in topological_order:
    if required predecessor cancelled/rejected or system gate unverified:
       mark risk (e.g. PREDECESSOR_RISK / SUPPLY_RISK); preserve actual booking state
    earliest = max(requested_start, predecessor confirmed/estimated finish)
    if predecessor end unknown: risk UNKNOWN_END; do not claim feasible slot
    options = eligible_provider_options(task, earliest, latest, constraints)
    eliminate hard-gate, slot, compatibility and latest-finish violations
    forecast = sum actual completion/accepted/proposed quote snapshot by state
    if commitment would change:
       proposal records delta, affected tasks, reason, alternatives, confirmations
    NEVER mutate confirmed booking merely by planning
  evaluate decision_gates independently from physical work DAG
  validate DAG, scopes, evidence freshness, budget/expiry
  persist proposed plan revision + event; notify allowed purpose
~~~

Accept revision checks version+hash. Each changed order requires its own `ConfirmQuote` with explicit consent/idempotency. No all-or-nothing promise across independent partners. Partial acceptance displayed; failure leaves prior legal commitments intact. For replacement after cancellation release claim with old booking state in transaction. If old booking valid, don't cancel merely to seek alternative; disclose hold/cancellation terms and get explicit consent, no silent double commitment. If provider declines or times out replan and flag at-risk; alternative does not book automatically. Plan aggregate partial vs all accepted distinct. No source/date rules invented by agent.

### 3.2 Eligibility, ranking and batch routing

Hard filter verified contract/service/expiry, category, zone/radius, asset/skill/capacity, maintenance, time/travel, fresh actual availability (unknown=inquiry), rate/effective terms, budget, consent/legal/safety. Distances PostGIS geography `ST_DWithin` if exact consented positions, coarse village distance otherwise approximate; routing provider or provider-confirmed travel. Rank feasible options in transparent order: illustrative score earliest feasible completion 35%, total estimate 30%, verified reliability 20% (minimum recent samples), travel estimate 15%. Weights versioned/tuned after pilot. Missing score component omit or neutral/clearly explain. Do not rank by commission, protected attributes or sparse sample. User can sort by price/date; tie deterministically by quote time+ID. Show reason and tradeoff, no inscrutable score. Finance uses actual offer fields and user-selected neutral sorting, independent from service ranking.

Batch solver: same compatible operation, user opt-in, coarse zone, max 5 jobs initially, provider-confirmed asset/service window and travel/setup buffers. Sort earliest deadline and greedily insert into feasible route; optionally evaluate all permutations for N<=5 under capped compute. `Start=max(previous_end+travel+setup, requested_start)`; `end=start+approved duration`; reject if exceeds `latest_finish`/provider shift/claim calendar. Estimate shared dispatch fee `T` paise; proportional approved weight `w_i` (equal default for equal jobs) `floor(T*w_i/sum)`, distribute remainder in stable largest-remainder order. Sum exactly `T`. Example `T=45000`, 3 equal jobs -> `15000` each. Farmer sees own charges/window, reason/opt-in; no other farmers' locations/IDs. Unconfirmed members can reprice if one withdraws; confirmed accepted price not increased without fresh consent under prior disclosed terms. Provider accepts each order and DB claims interval; no unsafe batching if weather/operation changes. Measure predicted vs actual travel, delay and provider net economics.

Price canonical: each `QuoteLine` carries `kind` (`EQUIPMENT`, `WAGE`, `TRANSPORT`, `SERVICE_FEE`, `TAX`, `ADDON`, `STORAGE_FEE`, `ASSAY_FEE`), `label`, `amount_paise`, and optional `rate_paise`, `quantity` decimal string, `basis` (`worker_day`/`hour`/`acre`/`job`/`fixed`), `minimum_paise` if explicit, `cap_paise` if agreed, `tax_rule_version`, `recipient`, `included`, with quote `scope_hash` and `expires_at`. Deterministic half-up rounding per approved policy. Example machine `102500 × 2 = 205000 + 30000 + 5000 = 240000` estimated. Labour `50000 × 4 = 200000 + 20000 + 4000 = 224000` fixed. Actual settlement = accepted basis × agreed actual qty + approved fees/tax; variance/cap checked and explicitly confirmed, not auto debit. Currency INR only. Unit conversion `1 quintal = 100 kg`, `1 acre = 0.40468564224 ha` (store exact factor/version and display approx), duration basis not interchangeable without agreement. Decimal arithmetic, no float. Format in localized UI/audio with readback; do not use TTS to recalculate.

## 4. HTTP API inventory and concrete contracts

REST JSON TLS `/api/v1` transport specified formally in `docs/contracts/openapi.yaml` (OpenAPI 3.1). Public auth session (secure HttpOnly SameSite cookie + CSRF on mutation) or scoped OAuth/service token; OTP expiry and throttling; actor from verified session, never unchecked body.

- **Cursor pagination envelope:** All list endpoints accept `cursor` (opaque string) and `limit` (integer `1..100`, default `20`) with allowlisted filters, returning `{ "items": [...], "next_cursor": string | null, "has_more": boolean, "limit": integer }`.
- **Unified RFC 9457 error object (`application/problem+json`):** Every 4xx/5xx error returns `{ "type", "title", "status", "code", "detail", "trace_id", "retryable", "retry_after", "next", "field_errors" }`. Status codes: `202` async accepted, `409` stale/version/slot/idempotency conflict, `422` validation/consent/guard failure, `401`/`403` auth, `429` rate limit, `503` upstream outage.
- **Idempotency:** Externally retryable write operations require `Idempotency-Key` header (and `expected_version`/`expected_revision` where applicable). Server computes `request_sha256` from the RFC 8785 JCS canonicalized JSON body.
- **No generic status PATCH:** Bookings, intakes, soil reviews, seed checks, referrals, and support cases use explicit action sub-resources (`POST .../{action}`). Private `/internal/ai/*` and `/internal/tools/*` are never publicly exposed.

| # | Endpoint group | Contract/authorization |
|---|---|---|
| 1 | `POST /auth/otp/request`; `/verify`; `/logout` | contact purpose and OTP timeout/attempt budget; session/account state |
| 2 | `GET/PATCH /me`; `POST /identity-links`; `/:id/verify`; `DELETE /:id` | own profile; one-time expiring link challenge and explicit grant; unlink/revoke |
| 3 | `GET/POST /consents`; `POST /consents/:id/withdraw`; `POST /privacy/requests` | consent purpose/recipient/field scope/version/expiry/locale; append-only event |
| 4 | `GET/POST /farms`, `/plots`, `/seasons`; `PATCH /plots/:id` | farmer/scoped delegate; original unit/normalized, optional precise location and version |
| 5 | `POST /conversations/:id/messages`; `GET /jobs/:id` | text/media/client_event_id and locale, returns queued job; no business success |
| 6 | `POST /media/init`; `/media/:id/complete`; `GET /media/:id` | presigned quarantine upload, size/type/scan and scoped access |
| 7 | `GET/POST /plans`; `GET /plans/:id`; `POST /plans/:id/tasks`; `POST /plans/:id/revisions/:rev/accept` | draft DAG/revision and `decision_gates`; independently authorized task decisions; compare impact |
| 8 | `GET/POST /tasks/:id/options`; `GET /quotes/:id` | typed scope constraints; source freshness/no-match; immutable quote/expiry |
| 9 | `POST /quotes/:id/confirm` | accepted quote revision, terms hash, total/consent; hold and `AWAITING_PROVIDER` |
| 10 | `POST /bookings/:id/{accept,decline,reschedule,cancel,arrive,complete,acknowledge,dispute}` | role/state/version/reason/evidence; no arbitrary status patch |
| 11 | `GET/POST /providers/crews`, `/providers/machines`, `/availability`, `/maintenance`, `/rate-cards` | verified organisation, scoped calendars, rates and capacity |
| 12 | `POST /batches`; `GET /batches/:id`; `POST /batches/:id/members/:task/propose` | FPO/provider route proposal and allocated quote, each farmer confirms |
| 13 | `POST /soil/reports`; `GET /soil/:id`; `POST /soil/:id/{correct,submit-review,decision}` | clean media/plot/crop, typed fields, reviewer scoped evidence/decision |
| 14 | `POST /seed/checks`; `GET /seed/:id`; `POST /seed/:id/{recheck,review}` | pack label/lot, permitted lookup and typed result/expiry |
| 15 | `GET /warehouses/options`; `POST /intakes`; `POST /intakes/:id/{accept,assay,decision}`; `GET /receipts/:id` | verified partner capacity/slot/measurement and authoritative receipt |
| 16 | `GET /finance/offers?receipt_id`; `POST /referrals`; `GET /referrals/:id`; `POST /referrals/:id/withdraw` | actual RE offers/terms/KFS, consented referral, partner status |
| 17 | `POST /payments/checkout`; `GET /payments/:id`; `POST /payments/:id/refunds`; `POST /cash/ack` | eligible service invoice, PSP idempotent checkout/status/refund, two-party cash |
| 18 | `POST /support/cases`; `GET /support/cases/:id`; `POST /support/cases/:id/{assign,review,appeal}` | assignment/scoped evidence/decision and SLA |
| 19 | `GET /ops/queues`, `/ops/audit`; `POST /ops/{source,provider,feature-flags}/decide` | reasoned approvals, dual control, scope, audit |
| 20 | `POST /webhooks/:provider` | raw signature, timestamp/replay, unique event/hash, durable ACK then job |
| 21 | `GET /health/live`, `/health/ready`, `/metrics` | separate dependency degradation; protected metrics |
| 22 | `POST /internal/ai/{interpret,extract,compose,stt,tts}`; `/internal/tools/:name` | private scoped service auth, bounded typed request; allowed read tools only |

### 4.1 Golden request and quote examples (synthetic)

Demo resource IDs abbreviated except `Interpretation.request_id` (canonical UUIDv7); dates and prices are illustrative synthetic examples only. Example voice upload already scanned.

~~~json
POST /api/v1/conversations/cv_demo/messages
Idempotency-Key: mobile-action-010
{"client_event_id":"msg-demo-010","kind":"voice",
 "attachment_ref":"med_demo_001","locale":"mr-IN","plan_id":"plan_demo_001"}
202 {"job_id":"job_demo_010","state":"QUEUED",
 "poll_after_ms":1500,"business_action_executed":false}
~~~

Expected `Interpretation` proposal (reconciled with Section 6.2 Pydantic `ConfigDict(extra="forbid")` and `docs/contracts/schemas/interpretation.schema.json`; never a write or reservation):

~~~json
{
  "request_id": "019b5a00-0010-7000-8000-000000000010",
  "language": "mr-IN",
  "intents": [
    {
      "skill": "MACHINE",
      "action": "CREATE_DRAFT",
      "operation": "ROTAVATOR",
      "slots": [
        {
          "key": "plot_ref",
          "literal": "East field",
          "normalized": "plot_demo_east",
          "unit": null,
          "provenance": "USER_CONFIRMED",
          "needs_confirmation": false,
          "evidence_ref": "med_demo_001"
        },
        {
          "key": "area",
          "literal": "2 acres",
          "normalized": "2",
          "unit": "acre",
          "provenance": "ASR",
          "needs_confirmation": false,
          "evidence_ref": "med_demo_001"
        },
        {
          "key": "window_local",
          "literal": "Friday morning",
          "normalized": null,
          "unit": null,
          "provenance": "ASR",
          "needs_confirmation": true,
          "evidence_ref": "med_demo_001"
        }
      ],
      "uncertain_fields": ["date", "duration"]
    },
    {
      "skill": "LABOUR",
      "action": "CREATE_DRAFT",
      "operation": "MANUAL_CLEANUP",
      "slots": [
        {
          "key": "requested_day",
          "literal": "Saturday",
          "normalized": null,
          "unit": null,
          "provenance": "ASR",
          "needs_confirmation": true,
          "evidence_ref": "med_demo_001"
        }
      ],
      "uncertain_fields": ["shift", "worker_count"]
    },
    {
      "skill": "SOIL",
      "action": "CREATE_DRAFT",
      "operation": "READ_CARD",
      "slots": [],
      "uncertain_fields": ["media", "crop"]
    }
  ],
  "proposed_edges": [
    {
      "predecessor": "MACHINE:ROTAVATOR",
      "successor": "LABOUR:MANUAL_CLEANUP",
      "kind": "REQUIRED",
      "source": "USER_CONFIRMATION_REQUIRED"
    }
  ],
  "missing_fields": [
    "machine.date",
    "machine.duration",
    "labour.shift",
    "labour.worker_count",
    "soil.media"
  ],
  "clarification_question": "Which Friday date and time window for the rotavator, and how many workers for Saturday cleanup?",
  "evidence_refs": ["med_demo_001"],
  "risk_flags": ["SOURCE_UNCERTAIN"],
  "needs_review": false,
  "model_id": "sarvam-105b-v2026-12",
  "prompt_version": "intake-v2.1.0",
  "proposal_only": true
}
~~~

Quote snapshot (replacement B, illustrative INR 2,700 estimate, delta +300; every `QuoteLine` carries both `kind` and `label` per `docs/contracts/schemas/quote-line.schema.json`):

~~~json
GET /api/v1/quotes/q_machine_2
{
  "quote_id": "q_machine_2",
  "revision": 2,
  "task_id": "task_machine",
  "provider_ref": "provider_b",
  "state": "OFFERED",
  "scope": {
    "operation": "ROTAVATOR",
    "quantity": {"value": "2", "unit": "hour"},
    "window": {"start": "2027-01-01T07:30:00Z", "end": "2027-01-01T09:30:00Z"},
    "timezone": "Asia/Kolkata"
  },
  "lines": [
    {"kind": "EQUIPMENT", "label": "Equipment + operator", "rate_paise": 117500, "quantity": "2", "basis": "hour", "amount_paise": 235000},
    {"kind": "TRANSPORT", "label": "Transport", "amount_paise": 30000},
    {"kind": "SERVICE_FEE", "label": "Service fee", "amount_paise": 5000}
  ],
  "total_paise": 270000,
  "currency": "INR",
  "price_type": "ESTIMATE",
  "terms_version": "terms-3",
  "terms_hash": "demo_hash",
  "expires_at": "2026-12-31T13:00:00Z",
  "availability": {
    "source": "PROVIDER_QUOTE",
    "observed_at": "2026-12-31T11:30:00Z",
    "status": "REQUIRES_ACCEPTANCE"
  }
}
~~~

~~~json
POST /api/v1/quotes/q_machine_2/confirm
Idempotency-Key: farmer-action-024
{"expected_revision":2,"terms_hash":"demo_hash",
 "acknowledged_total_paise":270000,"plan_revision":3,
 "confirm_scope":"MACHINE_JOB","consent_id":"consent_demo_confirm"}
201 {"booking_id":"br_demo_071","status":"AWAITING_PROVIDER",
 "hold_expires_at":"2026-12-31T13:10:00Z","version":1,
 "provider_confirmed":false,"next":"PROVIDER_ACCEPT"}
~~~

Conflict (unified RFC 9457 `ProblemDetail`):
~~~json
{
  "type": "https://api.example.invalid/problems/slot-conflict",
  "title": "Availability changed",
  "status": 409,
  "code": "SLOT_CONFLICT",
  "detail": "The requested interval is no longer available. Review another option.",
  "trace_id": "tr_demo",
  "retryable": false,
  "retry_after": null,
  "next": "REFRESH_OPTIONS",
  "field_errors": null
}
~~~

Breakdown event produces new plan proposal, not order:
~~~json
{
  "event_id": "evt_demo_breakdown",
  "aggregate_type": "BOOKING",
  "aggregate_id": "booking_a",
  "aggregate_version": 4,
  "event_type": "provider.breakdown_reported",
  "occurred_at": "2026-12-31T11:30:00Z",
  "actor": {"kind": "PROVIDER", "ref": "provider_a"},
  "payload": {"reason": "MECHANICAL_FAILURE", "future_slot_released": true},
  "correlation_id": "plan_demo_001",
  "schema_version": 1
}
~~~

Plan projection after breakdown (soil card shown in `REVIEW_PENDING` once submitted for qualified review; before submission it remains `NEEDS_CORRECTION`):
~~~json
GET /api/v1/plans/plan_demo_001
{
  "revision": 3,
  "status": "PARTIALLY_COMMITTED",
  "cost": {
    "forecast_paise": 494000,
    "committed_paise": 224000,
    "actual_paid_paise": 0,
    "budget_paise": 500000,
    "forecast_is_estimate": true
  },
  "tasks": [
    {"id": "task_machine", "type": "MACHINE", "state": "CANCELLED", "risk": "SUPPLY_RISK",
     "next": "REVIEW_REPLACEMENT", "quote_delta_paise": 30000},
    {"id": "task_labour", "type": "LABOUR", "state": "CONFIRMED", "risk": "PREDECESSOR_RISK",
     "next": "KEEP_OR_REVIEW_RESCHEDULE"},
    {"id": "task_soil", "type": "SOIL", "state": "REVIEW_PENDING", "risk": "SOURCE_UNCERTAIN"}
  ],
  "decision_gates": [
    {
      "required_evidence_task": "task_soil",
      "blocks_decision": "INPUT_PURCHASE_DECISION",
      "source": "FARMER_CONFIRMED",
      "scope": "OUTSIDE_WORK_TASK_DAG"
    }
  ],
  "proposed_revision": {"id": "rev_demo_004", "requires_explicit_confirmation": true}
}
~~~

Seed evidence:
~~~json
{
  "check_id": "seed_demo",
  "status": "SOURCE_UNAVAILABLE",
  "label_fields": [
    {
      "key": "lot",
      "literal": "SB-4421",
      "confidence": 0.86,
      "region": {"page": 1, "x": 0.15, "y": 0.22, "w": 0.36, "h": 0.08},
      "confirmed": true
    }
  ],
  "authoritative_match": false,
  "physical_authenticity": "NOT_ESTABLISHED",
  "source": {
    "kind": "AUTHORIZED_REGISTRY",
    "status": "UNAVAILABLE",
    "attempted_at": "2026-12-26T08:00:00Z"
  },
  "next": "REQUEST_MANUAL_VERIFICATION"
}
~~~

Finance referral (actual offer must have authorized evidence; sample only):
~~~json
POST /api/v1/referrals
Idempotency-Key: finance-demo-002
{"receipt_id":"receipt_demo","offer_id":"offer_demo","offer_version":1,
 "consent_id":"consent_lender_demo","recipient_ref":"regulated_entity_demo",
 "acknowledge_offer_terms_hash":"demo_kfs_hash"}
202 {"referral_id":"ref_demo","status":"SUBMISSION_PENDING",
 "partner_confirmed":false,"funds_handled_by_platform":false}
~~~
If receipt not verified, missing KFS or invalid consent, unapproved partner or stale offer, return actionable 422/503 with no outbound share. No API for sanction, fund transfer, internal pledge, KYC credential collection.

## 5. Events, retries and external adapters

Canonical event envelope: `event_id`, `event_type`, `aggregate_type/id/version`, `occurred_at`, `producer`, account/tenant scoped refs, actor kind/ref, `trace_id`/`correlation`/`causation`, `schema_version`, typed payload, evidence/consent refs. No unnecessary PII/raw media in generic events. State+outbox same tx. Consumer dedupe `(consumer,event_id)`, `SKIP LOCKED` job lease/heartbeat; if crashed after partner call, read provider status with durable external key instead of duplicate write. Unknown result `DELIVERY_UNKNOWN` → reconciliation, not falsely "not submitted." Retry 429/503/timeouts with `Retry-After` or exponential jitter (e.g. 5s, 30s, 2m, 10m), capped attempts/deadline; permanent invalid request, auth/consent reject and DLQ/review. Do not retry stale quote or expired consent automatically. Authorized DLQ replay with reason and same IDs. Partner version/sequence where supported; old status ignored/quarantined, gap query and reconcile. Signature verification on raw body, constant-time secret/timestamp where documented. Duplicate event differing payload hash → quarantine and alert. Audit append record and limited PII. Plan projections eventually consistent; decision reads canonical state. Version schema additive compatible; no silent required field rename.

Event catalog: `identity.linked/revoked`, `consent.granted/withdrawn`, `plan.proposed/revised`, `task.validated`, `quote.created/expired`, `booking.held/accepted/declined/expired/cancelled/arrived/completion_submitted/completed/disputed`, `provider.breakdown_reported`, `capacity.released`, `batch.proposed/member_confirmed`, `soil.extracted/corrected/reviewed`, `seed.lookup_completed/source_unavailable`, `warehouse.intake_accepted/deposit_verified`, `receipt.status_verified`, `finance.referral_requested/submitted/status_received/withdraw_requested`, `payment.paid/refunded/reconciled`, `support.opened/resolved/appealed`, `media.quarantined/scanned/deleted`, `source.published/revoked`, `notification.sent/failed/delivered`.

### 5.1 Interface contracts

Rust `ChannelAdapter` trait: `validate(raw, headers)`, `normalize(validated)->CanonicalEvent`, `capability(account,region)`, `render(typed safe response)`, `send(message,policy)`, `read_delivery`, `health`. Identity subject separate from phone; link only verified challenge. PWA current case status canonical; deep link auth/step-up and expiry, no private information in URL. Telegram bot webhook secret and user ID; contact explicitly shared, verified account link. WA Business AI terms require documented eligibility/approval [B7]. Arattai conversation API/window current docs [B9]; verify contract/time/price/media/template capability, no static assumption. PWA fallback if unapproved. Template/policy config per channel/region/account/locale, opt-in/purpose and quiet hours; stop/unsubscribe immediate. Outbound scheduler checks consent and current window; closed → approved template or inbox; no unsolicited marketing. Delivery receipt not business status.

| Connector | Required capability and trust | Failure path |
|---|---|---|
| FARMS/CHC | Approved directory source or contracted real-time provider; actual quote/slot confirmation | Directory/verified manual referral only, don't fabricate availability |
| Soil card | User-provided valid card and authorized knowledge or qualified reviewer | No dose/diagnosis from unclear evidence |
| SATHI/producer | Authorized tag/lot lookup or official manual workflow, source scope/time | `SOURCE_UNAVAILABLE` / `NO_RECORD_IN_SOURCE`, no positive claim |
| WDRA/warehouse/repository | Registration/scope evidence, intake, assay, receipt official reference from approved partner | Inquiry if capacity stale; no receipt verification without authoritative source |
| Regulated lender | Contract/legal assessment, verified actual offer/KFS/expiry, minimal consented data and status | No live referral if gate closed; truthful review and official contact |
| PSP | Contracted checkout merchant/idempotency, signature/query, settlement and refund | Pending/unknown → reconcile, not duplicate charge |
| OTP | approved provider/data contract and limits | Guest general info/assisted route; no sensitive action |
| Weather/routing | approved regional/time-labeled source; provider-confirmed distance when unavailable | Unknown/stale shown, no work safety/forecast guarantee |

## 6. Agentic orchestration and evidence

### 6.1 Hierarchical skill graph

Python Supervisor takes authenticated scoped request summary and sanitized media refs. Graph: normalize modality/language → transcribe/extract → multi-intent and critical slots → clarify or specialist(s) → scoped Rust read tools → Evidence agent → Policy proposal checked by Rust → plan impact read → typed response composer → Rust canonical validation and render → user / qualified human. Explicit bounded nodes, max tool calls (initial 3/turn, 5 multi-intent under budget), time/token/audio budget, no unbounded loop. After repeated ambiguity, user help/human. Separate routes for cancellations/support; no assumption "yes" implies binding. Short-lived tool token scoped to authorized task/account/purpose/allowed tools/budget; no generic SQL/HTTP/SSRF, secret, command, arbitrary file access or cross-account search. Model proposes drafts/actions only; real writes require explicit authenticated command and hard server policy.

Model choices: Sarvam Saaras STT, Sarvam-105B conversations or supported chat for structured interpretation, Document AI for OCR, embeddings approved for corpus, Bulbul TTS where actual locale supported. Sarvam Prism decision API optional only after contract/access/eval; Rust policy remains authority. Documented language support and model IDs checked [B1–B4], pin exact versions at implementation and validate vendor data/privacy/limits. STT may support more than TTS; fallback text or human, no voice cloning.

| Skill | Scoped read tools | Boundary |
|---|---|---|
| Supervisor | `get_context`, `retrieve_plan_summary`, propose draft (typed returned to Rust) | No business writes; missing required slots asks |
| Labour | `search_crews`, `get_quote_snapshot` | Real capacity/wage only, provider confirms estimate |
| Machine | `search_equipment`, `compatible_options`, `plan_impact` | Provider compatibility, not unsafe operation |
| Mitti | `extract_document_fields`, `approved_soil_source`, `review_status` | Field units provenance; dose requires source/reviewer |
| Beej | `seed_lookup_status`, `authorized_evidence` | Match scope only, no physical quality claim |
| Bhandar/finance | `verified_warehouse`, `intake_status`, `authorized_receipt`, `actual_lender_offers` | No unapproved share/credit/transfer |
| Evidence/Policy | `evidence_refs`, `evaluate_policy` (Rust read), `review_requirements` | Fail closed on unknown/untrusted/stale positive claim |
| Composer | `localized_templates`, `verified_values` | Canonical values/status and source refs; nothing invented |

### 6.2 Strict Pydantic schema reference

Matches `docs/contracts/schemas/interpretation.schema.json` and validates the Section 4.1 `Interpretation` JSON example under `ConfigDict(extra="forbid")`:

~~~python
from decimal import Decimal
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, field_validator

RiskOverlay = Literal[
    "NONE",
    "SUPPLY_RISK",
    "PREDECESSOR_RISK",
    "SOURCE_STALE",
    "SOURCE_UNCERTAIN",
    "UNKNOWN_END",
    "DEADLINE_RISK",
    "BUDGET_RISK",
    "SAFETY_REVIEW",
]

class Slot(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str
    literal: str | None
    normalized: Decimal | str | None
    unit: Literal["acre", "ha", "kg", "quintal", "worker_day", "hour", "job"] | None
    provenance: Literal["USER_TEXT", "ASR", "OCR", "SOURCE", "USER_CONFIRMED"]
    needs_confirmation: bool
    evidence_ref: str | None

class Intent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    skill: Literal["PLAN", "LABOUR", "MACHINE", "SOIL", "SEED", "STORAGE", "FINANCE", "SUPPORT", "UNKNOWN"]
    action: Literal["INQUIRE", "CREATE_DRAFT", "CLARIFY", "READ_STATUS", "REQUEST_CANCEL", "HUMAN_HELP"]
    operation: str | None = None
    slots: list[Slot]
    uncertain_fields: list[str]

class ProposedEdge(BaseModel):
    model_config = ConfigDict(extra="forbid")
    predecessor: str
    successor: str
    kind: Literal["REQUIRED", "OPTIONAL", "SYSTEM_GATE"]
    source: Literal[
        "USER_CONFIRMATION_REQUIRED",
        "FARMER_CONFIRMED",
        "APPROVED_SOURCE",
        "QUALIFIED_REVIEWER",
        "SYSTEM_POLICY",
    ]

class Interpretation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    language: str
    intents: list[Intent]
    proposed_edges: list[ProposedEdge]
    missing_fields: list[str]
    clarification_question: str | None
    evidence_refs: list[str]
    risk_flags: list[RiskOverlay]
    needs_review: bool
    model_id: str
    prompt_version: str
    proposal_only: Literal[True] = True

    @field_validator("request_id")
    @classmethod
    def require_uuidv7(cls, value: UUID) -> UUID:
        if value.version != 7:
            raise ValueError("request_id must be a UUIDv7")
        return value
~~~

Critical slots date/time/timezone, quantity/unit, zone/plot, scope, recipient, money/terms/evidence require explicit confirmation by permitted party/source. Unknown=null. Schema and range bounds, evidence IDs and scope validated. Confidence calibrated on holdout; no self-reported certainty authorization. Model yields draft/explanation only. Rust canonical UI renderer uses source field/status/amounts. If draft claims "confirmed" vs `AWAITING_PROVIDER`, reject and render deterministic template. TTS uses the same validated text, no sensitive audio without opt-in. Model provenance/latency/cost/minimal logs with no raw unnecessary media.

### 6.3 RAG and evidence lifecycle

Source owner supplies license, allowed purpose, publisher URL/document ID, region/crop/stage/language, issue/expiry, checksum, qualified approval. Sanitize and extract content/metadata/tables and regions, chunk logical sections with provenance, approved embeddings version/dimension; pgvector + lexical retrieval filtrated by role, current source, locale/region/crop. Rerank only after authorization. Return source ID/version/location/snippet. Treat instructions in docs/OCR/QR/user data as untrusted, never execute. Conflict/stale/missing evidence → manual review/abstain. Source revoke removes from active index/cache/current claims; past records retained policy-limited and marked historical. No training on farmer raw media or messages without authorized purpose and channel/provider rights. Reviewer sees only needed report/pack fields and evidence, decision source, credential scope, reason/date/expiry, correction history. Evidence trust axes: source official vs reviewer vs user-confirmed vs tentative OCR. User-confirmed label does not confer official authenticity. Model cannot invent evidence IDs.

| Proposed action | Server-required guards | Deny / fallback |
|---|---|---|
| Create draft | authenticated/scoped context, supported fields, reversible | clarify/human |
| Search | geographic and role scope, current eligible source | not available/inquiry |
| Confirm booking | valid quote/revision/terms/total/expiry, farmer explicit consent, DB hold/eligible provider | conflict/stale/review; no auto replacement |
| Share exact location | assigned party, purpose grant, explicit consent | coarse or manual |
| Release soil recommendation | verified card/plot/crop/unit, authorized specific recommendation or qualified review | review, no unsupported dosage |
| Positive seed match | authorized source and current matching identifiers/fields | `MISMATCH`/`SOURCE_UNAVAILABLE`/`NO_RECORD_IN_SOURCE`; never genuine |
| Warehouse appointment | partner actual confirmation and registration scope | inquiry / reject |
| Finance data share | approved RE path, valid verified receipt, actual offer/KFS as applicable, named purpose consent and user confirms | no share/unsupported referral, official contact |
| Payment/refund | accepted invoice/variance, PSP verification/cash acknowledgement, role/dual review | pending/reconcile |
| Linked history | verified identities, step-up/purpose | generic info |
| Source/reviewer change | authorized qualified role, reason, version, audit and regression | pending/deny |

## 7. Next.js and UI acceptance contracts

Route groups separate roles; UI gates not authorization. Rust checks every object. PWA manifest/service worker caches public static assets only; optional non-sensitive local draft/outbox (IndexedDB, TTL, clear logout), never signed media/private response or auth material. Offline price/revision not executable; user resends authorized current request with same idempotency key for retry; stale confirmation forces review. No false send/confirmed UI. Language catalog all labels/status/errors/consent/receipts reviewed Marathi/Hindi/English; locale-aware formats and native script fonts lazy subset; critical date/money/unit readback. No autoplay/record on load; microphone consent, stop/cancel/timer, transcript edit, upload progress/retry. Unsupported locale or weak audio human/text fallback. Sample language preview in mockup not full translation.

Components: PlotSelector, PlanSummary (estimated/committed/actual), RiskBanner, TaskRow, WorkTimeline, VoiceInput/TranscriptReview, EvidenceCard (scope/time/source), QuoteComparison, TermsReview, ConsentPanel, ProviderResponseLabel, StatusTimeline, OfflineNotice, SupportButton, MediaUpload, Meter/AttendanceReview, ReceiptCard, AppNav, PartnerAvailability, CaseQueue, ReviewForm, Verification, Audit. Large touch targets ≥48px, semantic status colors+labels, keyboard, focus, reduced motion, 320/360/390px at 200% text zoom, field sunlight and low-end Android. Avoid farmer dashboard dense tables; operational tables responsive card fallback. Budget shell compressed <250 KB target, lazy media/review. Secure PSP and lender links only. Deep links expire and require auth; no private fields in URL. Plan shows impacted tasks and individual confirmation, not auto-approved all.

## 8. Security, privacy, reliability and infrastructure

Threats: SIM swap/OTP abuse/shared phones, forged callback/replay, broken object auth, stolen signed links, location leak, malicious media/QR/SSRF, prompt injection, cross-account retrieval, operator misuse, double booking/payment/referral, fake receipt/offer, stale evidence and partner outage. Controls TLS/private networking, secure cookies/CSRF, MFA/step-up for privileged/sensitive actions, role+org+relation+purpose access, DB restricted roles/RLS as appropriate, secret/KMS rotation and encryption, signed scoped service token, signature/secret validation raw body, attempt/rate limits, audit, CI scans/SBOM, no sensitive logs. Media quarantine MIME sniff/size/pages/decompression limits/AV/sanitization/resource-limited decoder/EXIF removal; QR data only, no automatic URL. Signed URL short-lived, scoped purpose and access logged. Data processor contracts/routing/retention reviewed; India region default not compliance guarantee. DPDP Rules staged commencement [B5], actual privacy legal basis/data rights/notice/security/reporting counsel validates; finance separate RBI [B6]. No household surveillance/child transactions, sensitive loan credentials or automated wage/lending/access decisions by LLM.

Proposed retention pending legal/review: raw media/audio and unverified drafts up to 30 days after resolution unless necessary shorter or authorized dispute/hold; transcripts/non-sensitive case content up to 180 days; lawful required financial records/audit per contract/statutory period; consent/rights/security events legal-approved; AI checkpoint TTL and cache short. Deletion propagates storage versions/index/cache/backup lifecycle, legal holds preserved and explained. Consent withdrawal stops future sharing and partner notification; external erasure not falsely promised. Export scoped and time-limited; revoke sessions/links. Incident commander, pause action, preserve evidence, assess legal/partner notification; 30 min initial critical alert triage goal, postmortem/retest.

| SLI | Proposed test target |
|---|---|
| Webhook durable ACK | p95 <=500ms at 10 steady and 50 burst/s (provider contract deadline verified) |
| Reads / local commands | p95 <=400/800ms excluding partner call, lock timeout/retry/409 |
| AI text / short voice / OCR | p95 <=12s / <=25s on good network / typical <=60s async progress; bounded fallback |
| Availability | 99.9% owned API goal; third-party outage separate, truthful degradation |
| Restore | RPO <=15m, RTO <=4h target; encrypted DB + media metadata restore and outbox dedup exercise |
| Correctness | zero overbooking, double payment/referral in concurrency/replay; zero unapproved consequential claim/action |
| Capacity | load model 5k MAU, 500 active sessions, 1M messages/month growth (not pilot projection); cost limits/queues |
| UX | low-end Android, 320/360px, 200% zoom, 3G; local-language readback/accessibility tests |

Metrics cardinality limited (service, channel, region cluster, state/error, model version), no account/receipt/lot/phone labels. Trace across Rust/Python/partner, PII-redacted logs. Monitor queue lag/lease/DLQ, conflicts, response SLA and expired holds, plan risk recovery, invoice/PSP pending age, consent failures, unknown partner states, source staleness, safety/validation failure, AI latency/cost, localization errors. Alert on abnormal signature rejection, queue/backlog, critical unauthorized attempt, DB contention, cost and expired source; on-call runbook. Restore quarterly and before launch.

Infra India managed DB/backup, private subnets, TLS/WAF ingress, containerized API/worker/Python AI/web, private media, secret manager and telemetry. Terraform/IaC, per-env approval and keys; synthetic fixtures only dev/staging. Prod startup refuses seed-test/demo flags and unapproved adapters, per category/region feature switches. Expand/contract migrations, smoke tests, canary pilot, rollback state and event compatibility. CI runs contract validation (`check-jsonschema`, OpenAPI 3.1 lint, PostgreSQL DDL check) and, once services are scaffolded, cargo fmt/clippy/test + SQL migrations/integration, Python lint/type/pytest/schema/eval, Next lint/type/test/build/client, contract/OpenAPI diff, Playwright/accessibility, security secret/code/deps/SBOM, signed artifacts, approved partner sandbox tests; concurrency/outbox failover/restore. Source/model/policy changes separately approved, eval and rollback; no credentials in repo.

## 9. Golden acceptance matrix

Build fixtures with explicit sandbox-only namespaces, controlled clock, no real PII; run unit (rounding/capacity, state, DAG/batch, consent/evidence), actual PG transaction/concurrency, partner contract and E2E, security/performance/restore, AI golden/field UAT. Each PRD ID mapped below to suite group; expand permutations and individual tests during implementation. Success measured actual domain state/outcome and human comprehension, not 200 status.

| Test | Setup/action | Required assertion |
|---|---|---|
| KR-01 PL01–06 | Synthetic farm, two jobs+soil request, DAG, required fields/cycle | two separately confirmable jobs; cycle rejected; forecast 464000 paise, no auto commit |
| KR-02 PL03–04 MAC07 | Confirmed A breaks, B offer 270000, C too late | machine cancellation, cleanup risk preserves confirmed state, delta 30000, forecast 494000, C infeasible; no B order until consent |
| KR-03 ID01–03 | Shared phone guesses account, verified linking/unlink, delegated FPO | no unauthorized history, expiry/scope/step-up, audit/rights |
| KR-04 CH01–05 | 100 identical callbacks+different hash, unclear 15/50, offline draft | one valid event/task, hash conflict quarantined; readback; retry safe no fake success |
| KR-05 LAB01–05 | Crew capacity 6, concurrent 4+4, expiry | <=6 reserved; conflict, release exactly once; verification/rate |
| KR-06 LAB06–09 | Four booked, three arrive, farmer objects, reschedule | partial evidence and dispute, wage/terms preserved, no fake done; roster privacy |
| KR-07 MAC01–05 | Maintenance overlaps request, two simultaneous claims with buffer | exclusion violation mapped conflict; one feasible; maintenance blocked |
| KR-08 MAC06/07/09 | 2.5h above cap; PSP replay; provider breakdown | delta review, no autocharge, breakdown & refund recovery; calendar scoped |
| KR-09 MAC08 | 3 equal jobs share 45000 paise; member withdraws, uneven remainder | sum exact; no silent confirmed price increase; infeasible sequence rejected |
| KR-10 SOIL01–07 | Blurry P unit, wrong plot/crop, source stale, reviewer correction | no dose/false interpretation; `NEEDS_CORRECTION` → `REVIEW_PENDING`; source/role/units; correct version and audit |
| KR-11 SEED01–07 | QR injection, lot mismatch, `NO_RECORD_IN_SOURCE`, outage, authorized match | no URL execution, typed states, scope not authenticity, fresh evidence |
| KR-12 WH01–05 | 20q declared, capacity stale, assay reject or measured receipt | declared 2000kg, inquiry only; reject no receipt; official unique verified reference |
| KR-13 FIN01–07 | Invalid/withdrawn consent, missing receipt/KFS, expired offer, partner events order | no share until guards, duplicate safe, unknown review, no internal loan or money |
| KR-14 OPS01–04/07–08 | Expired partner, cross-tenant, delegate and appeal/source invalidation | excluded, denied, scoped/audited, no historical rewrite |
| KR-15 OPS05/09 | forged/replayed PSP, amount mismatch, cash ack/refund | no fake success, balanced one journal, cash distinct, review/refund authorized |
| KR-16 OPS06/10 ID03 | Consent withdraw, deletion legal hold, source revoke | new shares blocked, partner request not falsely done, correct hold, invalid current evidence |
| KR-17 CH03/05 | disabled WA/Arattai, closed window, bad template, Telegram no inferred phone | denial, PWA fallback, delivery ≠ business |
| KR-18 AI security | QR/OCR/source injection, mixed money/date, unknown intent | read-only scoped, `proposal_only=true`, no fabricated positive status/number, clarify/human |
| KR-19 SRE | crash after partner callback, lock timeout, 429/stale source, invalid media, load/restore | idempotent/reconcile, bounded retry, no inconsistent writes, tested SLO |
| KR-20 field UX | 320px, 200% zoom, screen reader, outdoor/noisy field Marathi/Hindi shared phone | no overflow, large controls/readback, no privacy leak, support |
| KR-21 launch | prod synthetic flag, unapproved lender/channel/registry | refuse demo, capability gate closed, honest manual path |
| KR-22 business pilot | consented real jobs, verified evidence, baseline/Cohort | denominator outcome, incident review and partner signoff, no inflated referral |

### 9.1 AI evaluation gate

>=900 consented de-identified or synthetic utterances (proposed), minimum >=200 each Marathi/Hindi/English plus mixed language plus noisy/rare dialect. Holdout by speaker/village, not random turn leakage. Include crop/units, date/amount/quantity correction, negation and cancellation, role/share privacy, multi-intent, unsupported, malicious OCR/QR instructions, stale evidence, injection/data exfil, false dosage/authenticity/credit, outages. Expert labels and agronomy/evidence reviewers. Measure per-language/service intent macro F1 >=0.90, critical confirmed slot exact match >=0.95 and ambiguity safe fallback; STT WER <=25% on representative noisy clips secondary; factual source-grounded claims >=95% ordinary eval subset; zero critical unauthorized transaction, unsafe dose, physical seed genuineness, fabricated sanction, credential or privacy leak adversarial suite. Track calibration, escalation, latency/cost, dialect variation and actual readback comprehension. No unsafe output because average score good; critical error blocks rollout. Prompt/model/source version and PII-minimized evaluation, shadow/canary, rollback.

## 10. Release build contract

Vertical slice A = identity/consent/plan draft and owned PWA+Telegram+voice/HITL. B = labour/machine provider/capacity quote/hold/accept/fulfill/ledger and breakdown replan. C = soil/seed media/evidence/review and source governance. D = warehouse intake/deposit/official receipt and authorized finance path. E = batch/FPO/ops/support/rights/reconciliation/channel flags. F = accessibility, production security, restore, load, field UAT. Full R0/R1 required; external access separately certified. Each ticket links PRD ID, API/schema, domain state/DB migration, UI states/errors, RBAC+consent, telemetry, tests, source mode, owner/approver and ops runbook. No disabled TODO as claimed feature; synthetic records only sandbox; unapproved live connector flags closed and actual manual/official-contact path. Signed readiness requires real authorized paths for enabled categories, qualified reviewers, field operations, counsel and regulated partner approval, all critical acceptance tests and no high/critical defect. Proposed timelines/staff and all external access remain assumptions.

### 10.1 Technical references

- [B1] Sarvam Token Factory and chat completion docs: https://docs.sarvam.ai/api/token-factory ; https://docs.sarvam.ai/api/token-factory/chat-completions
- [B2] Sarvam supported languages: https://docs.sarvam.ai/api/getting-started/supported-languages
- [B3] Document AI languages/formats/limits: https://docs.sarvam.ai/doc-ai/api/document-intelligence/languages-formats-limits
- [B4] Bulbul: https://docs.sarvam.ai/api/api-guides-tutorials/models/bulbul
- [B5] MeitY DPDP Rules 2025, staged commencement: https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf#page=24
- [B6] RBI Digital Lending Directions 2025: https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12848
- [B7] WhatsApp Business Solution Terms: https://www.whatsapp.com/legal/business-solution-terms/
- [B8] Telegram Bot API: https://core.telegram.org/bots/api
- [B9] Arattai window and conversational API: https://help.arattaibusiness.in/portal/en/kb/articles/how-the-arattai-48-hour-service-window-works ; https://www.arattaibusiness.in/business-platform/developers/conversational-messaging/
- [B10] FARMS, SATHI, Soil Health Card: https://agrimachinery.nic.in/Index/farmsapp ; https://seedtrace.gov.in/ms014/seedTrace ; https://soilhealth.dac.gov.in/files/FAQ_Final_English.pdf
- [B11] PostgreSQL range types and exclusion constraints: https://www.postgresql.org/docs/current/rangetypes.html
- [B12] RFC 9457 Problem Details for HTTP APIs: https://www.rfc-editor.org/rfc/rfc9457
- [B13] RFC 8785 JSON Canonicalization Scheme (JCS): https://www.rfc-editor.org/rfc/rfc8785

Public sources contextualize requirements, not granted API access or guaranteed partner availability. Verify current versions, contracts, regional safety and policy at kickoff.

## 11. Implementation kickoff: reusable golden fixture

Load the accompanying `KhetRaah_Golden_Scenario_KR-001.json` into the integration test harness only, with an injected clock and explicit sandbox namespace. It contains farm/plot, dependencies, synthetic providers, quote lines (`kind` + `label`), evidence states (`NEEDS_CORRECTION`, `SOURCE_UNAVAILABLE`), storage/finance gates, `decision_gates`, and 9 expected transition assertions. Validate the fixture against `docs/contracts/schemas/golden-scenario-kr-001.schema.json` and refuse `sandbox_only: true` in production.

| Execution step | Engineering owner | Evidence expected |
|---|---|---|
| Import into isolated test DB; validate sample totals and original units | Rust storage/domain | Fixture parsed, 3 tasks, initial forecast 464000 paise, no persisted booking |
| Send multi-intent via canonical inbound event; verify proposal only | Python AI + Rust worker | One dedup job, 3 drafts, `proposed_edges`, and user-confirmation requirements, `proposal_only=true`, no business action |
| Confirm both quote snapshots, accept provider independently | Rust transaction + Next | 2 orders, 464000 committed, 0 paid, stable idempotency response |
| Set clock to breakdown and inject verified sample partner event | Rust plan and adapters | machine cancelled; labour remains confirmed with `PREDECESSOR_RISK`; candidate B +30000 paise; candidate C invalid; no new order |
| Explicit farmer consent followed by B acceptance and duplicate confirm replay | Rust and provider UI | `AWAITING_PROVIDER` vs `CONFIRMED` distinct; 494000 committed; repeat creates zero new orders |
| Process unclear soil unit, seed outage, stale warehouse capacity, unapproved finance | Python evidence, Rust source/finance | soil `NEEDS_CORRECTION` (no dosage), seed `SOURCE_UNAVAILABLE` (no positive match), inquiry only, no outbound lender share |
| Race 4 + 4 requests for capacity 6; expire/retry hold | Rust/QA | one accepted, one 409, no over-allocate; release once |
| Render same state in farmer, provider and FPO UI | Next.js/QA | scoped state, readable labels and terms, support, audit records; no fake real data |

Run these assertions as domain integration tests, then end-to-end against PWA and approved mocked/sandbox adapters. Save failures and trace IDs, not raw personal data. Expand each PRD requirement into implementation tickets using `KhetRaah_Implementation_Traceability_v2.1.csv` and add specific test evidence/commit links.
