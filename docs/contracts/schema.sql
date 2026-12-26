-- =============================================================================
-- KhetRaah Engineering Buildbook v2.1 — Canonical PostgreSQL Reference Schema
-- =============================================================================
-- Covers all 22 table families from Buildbook v2.1 Section 2, plus
-- request_idempotency, btree_gist slot exclusions, deferred double-entry
-- journal balance trigger, PostGIS geography/geometry, pgvector embeddings,
-- and Row-Level Security (RLS) policy definitions.
--
-- Required extensions: btree_gist, postgis, vector (pgvector)
-- Currency invariant: All monetary amounts are integer INR paise (*_paise).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;

-- =============================================================================
-- Canonical Enums (reconciled across Buildbook v2.1, OpenAPI 3.1, and KR-001)
-- =============================================================================

CREATE TYPE booking_state AS ENUM (
  'QUOTED',
  'AWAITING_PROVIDER',
  'CONFIRMED',
  'EXPIRED',
  'DECLINED',
  'REVISION_PENDING',
  'IN_SERVICE',
  'COMPLETION_PENDING',
  'COMPLETED',
  'CANCELLED',
  'DISPUTED'
);

CREATE TYPE risk_overlay AS ENUM (
  'NONE',
  'SUPPLY_RISK',
  'PREDECESSOR_RISK',
  'SOURCE_STALE',
  'SOURCE_UNCERTAIN',
  'UNKNOWN_END',
  'DEADLINE_RISK',
  'BUDGET_RISK',
  'SAFETY_REVIEW'
);

CREATE TYPE soil_review_state AS ENUM (
  'UPLOADED',
  'SCANNED',
  'EXTRACTED',
  'FAILED',
  'NEEDS_CORRECTION',
  'REVIEW_PENDING',
  'APPROVED',
  'INCOMPLETE',
  'REJECTED'
);

CREATE TYPE seed_lookup_state AS ENUM (
  'EXTRACTED',
  'LOOKUP_PENDING',
  'MATCH_FOUND',
  'MISMATCH',
  'NO_RECORD_IN_SOURCE',
  'SOURCE_UNAVAILABLE',
  'UNREADABLE',
  'REVIEW_PENDING'
);

CREATE TYPE quote_line_kind AS ENUM (
  'EQUIPMENT',
  'WAGE',
  'TRANSPORT',
  'SERVICE_FEE',
  'TAX',
  'ADDON',
  'STORAGE_FEE',
  'ASSAY_FEE'
);

-- =============================================================================
-- Family 1: accounts, identities, otp_challenges, sessions
-- =============================================================================

CREATE TABLE accounts (
  id uuid PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  locale text NOT NULL DEFAULT 'mr-IN',
  spoken_locale text NOT NULL DEFAULT 'mr-IN',
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  voice_readback_enabled boolean NOT NULL DEFAULT true,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE identities (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  channel text NOT NULL CHECK (channel IN ('PWA', 'SMS', 'TELEGRAM', 'WHATSAPP', 'ARATTAI')),
  external_subject_hash text NOT NULL,
  encrypted_contact bytea,
  verified_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX identities_unique_active_channel_subject
  ON identities (channel, external_subject_hash)
  WHERE revoked_at IS NULL;

CREATE TABLE otp_challenges (
  id uuid PRIMARY KEY,
  account_id uuid REFERENCES accounts(id),
  channel text NOT NULL CHECK (channel IN ('SMS', 'TELEGRAM', 'PWA')),
  contact_hash text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('LOGIN', 'LINK_IDENTITY', 'STEP_UP')),
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (attempts <= max_attempts)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  identity_id uuid REFERENCES identities(id),
  token_hash text NOT NULL UNIQUE,
  step_up_verified_at timestamptz,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 2: organisations, memberships, provider_profiles
-- =============================================================================

CREATE TABLE organisations (
  id uuid PRIMARY KEY,
  org_type text NOT NULL CHECK (org_type IN ('FPO', 'CHC', 'CREW_ORG', 'WAREHOUSE_OP', 'LAB', 'LENDER_PARTNER', 'PLATFORM_OPS')),
  name text NOT NULL,
  territory_code text NOT NULL,
  status text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'CLOSED')),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  role text NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'DISPATCHER', 'OPERATOR', 'CREW_LEAD', 'FIELD_ASSOCIATE', 'REVIEWER', 'OPS', 'COMPLIANCE')),
  scope jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, account_id, role)
);

CREATE TABLE provider_profiles (
  id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  service_category text NOT NULL CHECK (service_category IN ('LABOUR', 'MACHINE', 'SOIL_REVIEW', 'SEED_VERIFY', 'WAREHOUSE', 'FINANCE')),
  service_status text NOT NULL CHECK (service_status IN ('DRAFT', 'VERIFIED', 'SUSPENDED', 'EXPIRED')),
  verification_expires_at timestamptz,
  approved_by uuid REFERENCES accounts(id),
  created_by uuid NOT NULL REFERENCES accounts(id),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by <> created_by)
);

-- =============================================================================
-- Family 3: consent_events, delegations, data_rights
-- =============================================================================

CREATE TABLE consent_events (
  id uuid PRIMARY KEY,
  subject_account_id uuid NOT NULL REFERENCES accounts(id),
  actor_account_id uuid NOT NULL REFERENCES accounts(id),
  purpose text NOT NULL,
  recipient_ref text NOT NULL,
  field_list text[] NOT NULL CHECK (cardinality(field_list) > 0),
  scope_hash text NOT NULL,
  policy_version text NOT NULL,
  locale text NOT NULL,
  event_kind text NOT NULL CHECK (event_kind IN ('GRANTED', 'WITHDRAWN', 'EXPIRED')),
  supersedes_consent_id uuid REFERENCES consent_events(id),
  expires_at timestamptz,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX consent_events_subject_purpose_idx
  ON consent_events (subject_account_id, purpose, occurred_at DESC);

CREATE TABLE delegations (
  id uuid PRIMARY KEY,
  grantor_account_id uuid NOT NULL REFERENCES accounts(id),
  delegate_account_id uuid NOT NULL REFERENCES accounts(id),
  organisation_id uuid REFERENCES organisations(id),
  allowed_actions text[] NOT NULL CHECK (cardinality(allowed_actions) > 0),
  task_scope jsonb NOT NULL DEFAULT '{}'::jsonb,
  consent_event_id uuid NOT NULL REFERENCES consent_events(id),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (grantor_account_id <> delegate_account_id)
);

CREATE TABLE data_rights (
  id uuid PRIMARY KEY,
  subject_account_id uuid NOT NULL REFERENCES accounts(id),
  request_type text NOT NULL CHECK (request_type IN ('EXPORT', 'CORRECTION', 'ERASURE', 'GRIEVANCE')),
  status text NOT NULL CHECK (status IN ('OPEN', 'IN_REVIEW', 'LEGAL_HOLD', 'FULFILLED', 'DENIED')),
  legal_hold_reason text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

-- =============================================================================
-- Family 4: villages, service_zones, farms, plots, seasons
-- =============================================================================

CREATE TABLE villages (
  id uuid PRIMARY KEY,
  canonical_code text NOT NULL,
  dataset_version text NOT NULL,
  name text NOT NULL,
  taluka text NOT NULL,
  district text NOT NULL,
  state text NOT NULL,
  centroid geography(Point, 4326),
  boundary geometry(MultiPolygon, 4326),
  UNIQUE (canonical_code, dataset_version)
);

CREATE TABLE service_zones (
  id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  name text NOT NULL,
  boundary geometry(MultiPolygon, 4326),
  radius_km numeric(8,2) CHECK (radius_km IS NULL OR radius_km > 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE farms (
  id uuid PRIMARY KEY,
  operator_account_id uuid NOT NULL REFERENCES accounts(id),
  owner_account_id uuid REFERENCES accounts(id),
  relation_role text NOT NULL CHECK (relation_role IN ('OWNER_OPERATOR', 'TENANT_OPERATOR', 'SHARE_CROPPER')),
  village_id uuid NOT NULL REFERENCES villages(id),
  label text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE plots (
  id uuid PRIMARY KEY,
  farm_id uuid NOT NULL REFERENCES farms(id),
  label text NOT NULL,
  declared_area numeric(18,6) NOT NULL CHECK (declared_area > 0),
  declared_unit text NOT NULL CHECK (declared_unit IN ('acre', 'ha', 'guntha', 'bigha')),
  normalized_area_ha numeric(18,6) NOT NULL CHECK (normalized_area_ha > 0),
  conversion_version text NOT NULL DEFAULT 'conv-v1',
  location_precision text NOT NULL CHECK (location_precision IN ('VILLAGE_ONLY', 'PRECISE_CONSENTED')),
  precise_geom geography(Point, 4326),
  precise_location_consent_id uuid REFERENCES consent_events(id),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (location_precision = 'VILLAGE_ONLY' AND precise_geom IS NULL)
    OR (location_precision = 'PRECISE_CONSENTED' AND precise_location_consent_id IS NOT NULL)
  )
);

CREATE TABLE seasons (
  id uuid PRIMARY KEY,
  plot_id uuid NOT NULL REFERENCES plots(id),
  season_kind text NOT NULL CHECK (season_kind IN ('KHARIF', 'RABI', 'ZAID', 'PERENNIAL')),
  crop_year integer NOT NULL CHECK (crop_year BETWEEN 2020 AND 2100),
  crop_declared text,
  crop_stage text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plot_id, season_kind, crop_year)
);

-- =============================================================================
-- Family 5: work_plans, plan_revisions, tasks, task_dependencies, decision_gates
-- =============================================================================

CREATE TABLE work_plans (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  plot_id uuid NOT NULL REFERENCES plots(id),
  season_id uuid NOT NULL REFERENCES seasons(id),
  status text NOT NULL CHECK (status IN ('DRAFT', 'PARTIALLY_COMMITTED', 'COMMITTED', 'COMPLETED', 'CANCELLED')),
  current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision >= 1),
  budget_paise bigint CHECK (budget_paise IS NULL OR budget_paise >= 0),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE plan_revisions (
  id uuid PRIMARY KEY,
  work_plan_id uuid NOT NULL REFERENCES work_plans(id),
  revision_number integer NOT NULL CHECK (revision_number >= 1),
  revision_hash text NOT NULL,
  forecast_paise bigint NOT NULL DEFAULT 0 CHECK (forecast_paise >= 0),
  committed_paise bigint NOT NULL DEFAULT 0 CHECK (committed_paise >= 0),
  actual_paid_paise bigint NOT NULL DEFAULT 0 CHECK (actual_paid_paise >= 0),
  forecast_is_estimate boolean NOT NULL DEFAULT true,
  snapshot jsonb NOT NULL,
  created_by uuid NOT NULL REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_plan_id, revision_number)
);

CREATE TABLE tasks (
  id uuid PRIMARY KEY,
  work_plan_id uuid NOT NULL REFERENCES work_plans(id),
  skill text NOT NULL CHECK (skill IN ('MACHINE', 'LABOUR', 'SOIL', 'SEED', 'STORAGE', 'FINANCE')),
  operation text NOT NULL,
  desired_start timestamptz,
  desired_end timestamptz,
  latest_finish timestamptz,
  duration_minutes integer CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  quantity numeric(18,6) CHECK (quantity IS NULL OR quantity > 0),
  quantity_unit text,
  state text NOT NULL CHECK (state IN (
    'DRAFT', 'NEEDS_DETAIL', 'READY_TO_SEARCH', 'AWAITING_FARMER',
    'AWAITING_PROVIDER', 'CONFIRMED', 'IN_SERVICE', 'COMPLETION_PENDING',
    'COMPLETED', 'CANCELLED', 'NOT_AVAILABLE', 'DISPUTED', 'NEEDS_CORRECTION',
    'REVIEW_PENDING', 'APPROVED', 'REJECTED'
  )),
  risk risk_overlay NOT NULL DEFAULT 'NONE',
  current_booking_id uuid,
  current_evidence_id uuid,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (desired_start IS NULL OR desired_end IS NULL OR desired_start < desired_end)
);

CREATE TABLE task_dependencies (
  id uuid PRIMARY KEY,
  work_plan_id uuid NOT NULL REFERENCES work_plans(id),
  predecessor_task_id uuid NOT NULL REFERENCES tasks(id),
  successor_task_id uuid NOT NULL REFERENCES tasks(id),
  kind text NOT NULL CHECK (kind IN ('REQUIRED', 'OPTIONAL', 'SYSTEM_GATE')),
  source text NOT NULL CHECK (source IN ('FARMER_CONFIRMED', 'APPROVED_SOURCE', 'QUALIFIED_REVIEWER', 'SYSTEM_POLICY')),
  waivable boolean NOT NULL DEFAULT false,
  waive_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (predecessor_task_id <> successor_task_id),
  CHECK (kind <> 'SYSTEM_GATE' OR waivable = false),
  UNIQUE (predecessor_task_id, successor_task_id)
);

CREATE TABLE decision_gates (
  id uuid PRIMARY KEY,
  work_plan_id uuid NOT NULL REFERENCES work_plans(id),
  required_evidence_task_id uuid NOT NULL REFERENCES tasks(id),
  blocks_decision text NOT NULL CHECK (blocks_decision IN (
    'INPUT_PURCHASE_DECISION', 'SEED_SOWING_DECISION',
    'FINANCE_REFERRAL_DECISION', 'STORAGE_RELEASE_DECISION'
  )),
  source text NOT NULL CHECK (source IN ('FARMER_CONFIRMED', 'APPROVED_SOURCE', 'QUALIFIED_REVIEWER', 'SYSTEM_POLICY')),
  scope text NOT NULL CHECK (scope IN ('OUTSIDE_WORK_TASK_DAG', 'WITHIN_WORK_TASK_DAG')),
  waivable boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_plan_id, required_evidence_task_id, blocks_decision)
);

-- =============================================================================
-- Family 6: conversations, messages, inbound_events, jobs, request_idempotency
-- =============================================================================

CREATE TABLE conversations (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  work_plan_id uuid REFERENCES work_plans(id),
  channel text NOT NULL CHECK (channel IN ('PWA', 'TELEGRAM', 'WHATSAPP', 'ARATTAI')),
  locale text NOT NULL DEFAULT 'mr-IN',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE messages (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  direction text NOT NULL CHECK (direction IN ('INBOUND', 'OUTBOUND')),
  kind text NOT NULL CHECK (kind IN ('text', 'voice', 'media', 'button', 'system')),
  client_event_id text,
  sanitized_payload_ref jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, client_event_id)
);

CREATE TABLE inbound_events (
  id uuid PRIMARY KEY,
  provider text NOT NULL,
  external_id text NOT NULL,
  payload_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('ACCEPTED', 'PROCESSED', 'QUARANTINED', 'FAILED')),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_id)
);

CREATE TABLE jobs (
  id uuid PRIMARY KEY,
  job_type text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'DLQ')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  lease_owner text,
  lease_expires_at timestamptz,
  run_after timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX jobs_poll_idx ON jobs (status, run_after) WHERE status IN ('QUEUED', 'RUNNING');

CREATE TABLE request_idempotency (
  actor_id uuid NOT NULL REFERENCES accounts(id),
  operation text NOT NULL,
  idem_key text NOT NULL,
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[0-9a-f]{64}$'),
  response_code integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, operation, idem_key)
);

-- =============================================================================
-- Family 7: media, extracted_fields, assertions
-- =============================================================================

CREATE TABLE media (
  id uuid PRIMARY KEY,
  owner_account_id uuid NOT NULL REFERENCES accounts(id),
  object_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  purpose text NOT NULL CHECK (purpose IN ('VOICE_NOTE', 'SOIL_CARD', 'SEED_LABEL', 'COMPLETION_PROOF', 'SUPPORT_EVIDENCE')),
  scan_state text NOT NULL CHECK (scan_state IN ('PENDING_UPLOAD', 'QUARANTINED', 'SCANNING', 'CLEAN', 'REJECTED', 'DELETED')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE extracted_fields (
  id uuid PRIMARY KEY,
  media_id uuid NOT NULL REFERENCES media(id),
  field_key text NOT NULL,
  literal text,
  normalized_value text,
  unit text,
  bounding_region jsonb,
  confidence numeric(5,4) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  provenance text NOT NULL CHECK (provenance IN ('OCR', 'ASR', 'USER_CORRECTION', 'REVIEWER_CORRECTION')),
  supersedes_field_id uuid REFERENCES extracted_fields(id),
  created_by uuid NOT NULL REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assertions (
  id uuid PRIMARY KEY,
  subject_ref uuid NOT NULL,
  source_ref text NOT NULL,
  source_version text NOT NULL,
  scope jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload jsonb NOT NULL,
  observed_at timestamptz NOT NULL,
  expires_at timestamptz,
  verifier_account_id uuid REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 8: providers, provider_verifications, rate_cards
-- =============================================================================

CREATE TABLE providers (
  id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  category text NOT NULL CHECK (category IN ('LABOUR', 'MACHINE', 'WAREHOUSE', 'SOIL_LAB', 'SEED_OFFICER', 'LENDER')),
  service_zone_id uuid REFERENCES service_zones(id),
  status text NOT NULL CHECK (status IN ('PENDING', 'VERIFIED', 'SUSPENDED', 'EXPIRED')),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE provider_verifications (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL REFERENCES providers(id),
  evidence_media_id uuid REFERENCES media(id),
  status text NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')),
  verified_by uuid REFERENCES accounts(id),
  expires_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rate_cards (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL REFERENCES providers(id),
  operation text NOT NULL,
  basis text NOT NULL CHECK (basis IN ('worker_day', 'hour', 'acre', 'job', 'fixed')),
  rate_paise bigint NOT NULL CHECK (rate_paise >= 0),
  minimum_paise bigint CHECK (minimum_paise IS NULL OR minimum_paise >= 0),
  transport_fee_paise bigint NOT NULL DEFAULT 0 CHECK (transport_fee_paise >= 0),
  inclusions jsonb NOT NULL DEFAULT '{}'::jsonb,
  cancellation_policy text NOT NULL,
  effective_from timestamptz NOT NULL,
  effective_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_until IS NULL OR effective_from < effective_until)
);

-- =============================================================================
-- Family 9: crews, crew_capacity_slots, labour_allocations
-- =============================================================================

CREATE TABLE crews (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL REFERENCES providers(id),
  lead_account_id uuid NOT NULL REFERENCES accounts(id),
  name text NOT NULL,
  skills text[] NOT NULL CHECK (cardinality(skills) > 0),
  max_capacity integer NOT NULL CHECK (max_capacity >= 0),
  adult_safety_verified boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crew_capacity_slots (
  slot_id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id),
  shift_start timestamptz NOT NULL,
  shift_end timestamptz NOT NULL,
  capacity integer NOT NULL CHECK (capacity >= 0),
  reserved integer NOT NULL DEFAULT 0,
  version bigint NOT NULL DEFAULT 1,
  CHECK (shift_start < shift_end),
  CHECK (reserved BETWEEN 0 AND capacity),
  UNIQUE (crew_id, shift_start, shift_end)
);

ALTER TABLE crew_capacity_slots ADD CONSTRAINT crew_shift_no_overlap
  EXCLUDE USING gist (
    crew_id WITH =,
    tstzrange(shift_start, shift_end, '[)') WITH &&
  );

CREATE TABLE labour_allocations (
  id uuid PRIMARY KEY,
  slot_id uuid NOT NULL REFERENCES crew_capacity_slots(slot_id),
  booking_id uuid,
  worker_count integer NOT NULL CHECK (worker_count > 0),
  state text NOT NULL CHECK (state IN ('ACTIVE', 'RELEASED', 'EXPIRED')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz
);

-- =============================================================================
-- Family 10: equipment, machine_claims, maintenance
-- =============================================================================

CREATE TABLE equipment (
  id uuid PRIMARY KEY,
  provider_id uuid NOT NULL REFERENCES providers(id),
  operator_account_id uuid REFERENCES accounts(id),
  service_zone_id uuid REFERENCES service_zones(id),
  asset_code text NOT NULL,
  supported_operations text[] NOT NULL CHECK (cardinality(supported_operations) > 0),
  implements text[] NOT NULL DEFAULT '{}',
  status text NOT NULL CHECK (status IN ('ACTIVE', 'MAINTENANCE', 'SUSPENDED', 'RETIRED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, asset_code)
);

CREATE TABLE machine_claims (
  id uuid PRIMARY KEY,
  machine_id uuid NOT NULL REFERENCES equipment(id),
  booking_id uuid,
  occupied tstzrange NOT NULL,
  state text NOT NULL CHECK (state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE', 'RELEASED', 'EXPIRED')),
  expires_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT isempty(occupied) AND lower_inc(occupied) AND NOT upper_inc(occupied)),
  CHECK (state <> 'HELD' OR expires_at IS NOT NULL)
);

ALTER TABLE machine_claims ADD CONSTRAINT machine_no_overlap
  EXCLUDE USING gist (
    machine_id WITH =,
    occupied WITH &&
  )
  WHERE (state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE'));

CREATE TABLE maintenance (
  id uuid PRIMARY KEY,
  machine_id uuid NOT NULL REFERENCES equipment(id),
  claim_id uuid NOT NULL REFERENCES machine_claims(id),
  reason text NOT NULL,
  scheduled_by uuid NOT NULL REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 11: route_batches, batch_members, dispatch_allocations
-- =============================================================================

CREATE TABLE route_batches (
  id uuid PRIMARY KEY,
  machine_id uuid NOT NULL REFERENCES equipment(id),
  provider_id uuid NOT NULL REFERENCES providers(id),
  allocation_mode text NOT NULL CHECK (allocation_mode IN ('EQUAL', 'DISTANCE_WEIGHTED', 'QUANTITY_WEIGHTED')),
  total_dispatch_paise bigint NOT NULL CHECK (total_dispatch_paise >= 0),
  route_evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL CHECK (status IN ('PROPOSED', 'ACTIVE', 'COMPLETED', 'CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE batch_members (
  id uuid PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES route_batches(id),
  task_id uuid NOT NULL REFERENCES tasks(id),
  sequence_order integer NOT NULL CHECK (sequence_order >= 1),
  opted_in boolean NOT NULL DEFAULT false,
  consent_event_id uuid REFERENCES consent_events(id),
  UNIQUE (batch_id, task_id),
  UNIQUE (batch_id, sequence_order)
);

CREATE TABLE dispatch_allocations (
  id uuid PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES route_batches(id),
  batch_member_id uuid NOT NULL REFERENCES batch_members(id),
  weight numeric(18,6) NOT NULL CHECK (weight > 0),
  allocated_paise bigint NOT NULL CHECK (allocated_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, batch_member_id)
);

-- =============================================================================
-- Family 12: quotes, quote_lines, holds, bookings
-- =============================================================================

CREATE TABLE quotes (
  id uuid PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES tasks(id),
  provider_id uuid NOT NULL REFERENCES providers(id),
  revision integer NOT NULL CHECK (revision >= 1),
  state text NOT NULL CHECK (state IN ('OFFERED', 'CONFIRMED', 'EXPIRED', 'SUPERSEDED')),
  price_type text NOT NULL CHECK (price_type IN ('ESTIMATE', 'FIXED', 'CAPPED')),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  scope_hash text NOT NULL,
  terms_version text NOT NULL,
  terms_hash text NOT NULL,
  window_start timestamptz NOT NULL,
  window_end timestamptz NOT NULL,
  availability_source text NOT NULL,
  availability_observed_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (window_start < window_end),
  UNIQUE (task_id, provider_id, revision)
);

CREATE TABLE quote_lines (
  id uuid PRIMARY KEY,
  quote_id uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  line_order integer NOT NULL CHECK (line_order >= 1),
  kind quote_line_kind NOT NULL,
  label text NOT NULL CHECK (length(trim(label)) > 0),
  rate_paise bigint CHECK (rate_paise IS NULL OR rate_paise >= 0),
  quantity numeric(18,6) CHECK (quantity IS NULL OR quantity >= 0),
  basis text CHECK (basis IS NULL OR basis IN ('worker_day', 'hour', 'acre', 'job', 'fixed')),
  minimum_paise bigint CHECK (minimum_paise IS NULL OR minimum_paise >= 0),
  cap_paise bigint CHECK (cap_paise IS NULL OR cap_paise >= 0),
  tax_rule_version text,
  recipient text,
  included boolean NOT NULL DEFAULT true,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  UNIQUE (quote_id, line_order)
);

CREATE TABLE holds (
  id uuid PRIMARY KEY,
  quote_id uuid NOT NULL REFERENCES quotes(id),
  machine_claim_id uuid REFERENCES machine_claims(id),
  labour_allocation_id uuid REFERENCES labour_allocations(id),
  state text NOT NULL CHECK (state IN ('ACTIVE', 'CONVERTED', 'RELEASED', 'EXPIRED')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (machine_claim_id IS NOT NULL OR labour_allocation_id IS NOT NULL)
);

CREATE TABLE bookings (
  id uuid PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES tasks(id),
  quote_id uuid NOT NULL REFERENCES quotes(id),
  farmer_account_id uuid NOT NULL REFERENCES accounts(id),
  provider_id uuid NOT NULL REFERENCES providers(id),
  consent_event_id uuid NOT NULL REFERENCES consent_events(id),
  hold_id uuid REFERENCES holds(id),
  state booking_state NOT NULL DEFAULT 'AWAITING_PROVIDER',
  confirmed_total_paise bigint NOT NULL CHECK (confirmed_total_paise >= 0),
  provider_confirmed_at timestamptz,
  hold_expires_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Link forward booking references now that bookings exists
ALTER TABLE tasks ADD CONSTRAINT tasks_current_booking_fk
  FOREIGN KEY (current_booking_id) REFERENCES bookings(id);
ALTER TABLE machine_claims ADD CONSTRAINT machine_claims_booking_fk
  FOREIGN KEY (booking_id) REFERENCES bookings(id);
ALTER TABLE labour_allocations ADD CONSTRAINT labour_allocations_booking_fk
  FOREIGN KEY (booking_id) REFERENCES bookings(id);

-- =============================================================================
-- Family 13: job_events, attendance, meter, completion_reviews
-- =============================================================================

CREATE TABLE job_events (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id),
  event_kind text NOT NULL CHECK (event_kind IN ('ARRIVED', 'STARTED', 'BREAKDOWN', 'PAUSED', 'RESUMED', 'COMPLETED_SUBMITTED')),
  actor_account_id uuid NOT NULL REFERENCES accounts(id),
  job_code_verified boolean NOT NULL DEFAULT false,
  evidence_media_id uuid REFERENCES media(id),
  notes text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE attendance (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id),
  agreed_worker_count integer NOT NULL CHECK (agreed_worker_count > 0),
  actual_worker_count integer NOT NULL CHECK (actual_worker_count >= 0),
  shift_units numeric(18,6) NOT NULL CHECK (shift_units >= 0),
  farmer_confirmed_at timestamptz,
  provider_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE meter (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id),
  agreed_quantity numeric(18,6) NOT NULL CHECK (agreed_quantity > 0),
  actual_quantity numeric(18,6) NOT NULL CHECK (actual_quantity >= 0),
  unit text NOT NULL CHECK (unit IN ('hour', 'acre', 'job')),
  cap_exceeded boolean NOT NULL DEFAULT false,
  evidence_media_id uuid REFERENCES media(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE completion_reviews (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id),
  farmer_acknowledged_at timestamptz,
  provider_acknowledged_at timestamptz,
  variance_paise bigint NOT NULL DEFAULT 0,
  variance_confirmed boolean NOT NULL DEFAULT false,
  dispute_state text NOT NULL DEFAULT 'NONE' CHECK (dispute_state IN ('NONE', 'OPEN', 'RESOLVED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id)
);

-- =============================================================================
-- Family 14: invoices, payment_intents, payment_events, journal_entries,
--            journal_lines, settlements + Double-Entry Balance Trigger
-- =============================================================================

CREATE TABLE invoices (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id),
  quote_id uuid NOT NULL REFERENCES quotes(id),
  subtotal_paise bigint NOT NULL CHECK (subtotal_paise >= 0),
  variance_paise bigint NOT NULL DEFAULT 0,
  tax_paise bigint NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status text NOT NULL CHECK (status IN ('DRAFT', 'ISSUED', 'PAID', 'CASH_ACKNOWLEDGED', 'REFUNDED', 'VOID')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_intents (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  psp_name text NOT NULL,
  merchant_ref text NOT NULL UNIQUE,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL CHECK (status IN ('CREATED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUND_PENDING', 'REFUNDED', 'REFUND_FAILED')),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_events (
  id uuid PRIMARY KEY,
  payment_intent_id uuid NOT NULL REFERENCES payment_intents(id),
  psp_name text NOT NULL,
  psp_event_id text NOT NULL,
  event_type text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  signature_verified boolean NOT NULL CHECK (signature_verified = true),
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (psp_name, psp_event_id)
);

CREATE TABLE journal_entries (
  id uuid PRIMARY KEY,
  source_event_type text NOT NULL,
  source_event_id uuid NOT NULL,
  reverses_entry_id uuid REFERENCES journal_entries(id),
  posted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_event_type, source_event_id)
);

CREATE TABLE journal_lines (
  id uuid PRIMARY KEY,
  journal_entry_id uuid NOT NULL REFERENCES journal_entries(id),
  ledger_account text NOT NULL CHECK (ledger_account IN (
    'PSP_CLEARING', 'FARMER_RECEIVABLE', 'PROVIDER_PAYABLE',
    'PLATFORM_FEE_REVENUE', 'TAX_PAYABLE', 'CASH_CLEARING', 'REFUND_CLEARING'
  )),
  debit_paise bigint NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise bigint NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  CHECK ((debit_paise > 0 AND credit_paise = 0) OR (credit_paise > 0 AND debit_paise = 0))
);

CREATE OR REPLACE FUNCTION enforce_journal_entry_balanced()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_entry_id uuid;
  v_line_count integer;
  v_debit_sum bigint;
  v_credit_sum bigint;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    v_entry_id := NEW.id;
  ELSE
    v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  END IF;

  SELECT COUNT(*), COALESCE(SUM(debit_paise), 0), COALESCE(SUM(credit_paise), 0)
    INTO v_line_count, v_debit_sum, v_credit_sum
    FROM journal_lines
   WHERE journal_entry_id = v_entry_id;

  IF v_line_count < 2 THEN
    RAISE EXCEPTION 'Journal entry % must have at least 2 lines (found %)', v_entry_id, v_line_count
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_debit_sum <> v_credit_sum THEN
    RAISE EXCEPTION 'Unbalanced journal entry %: debit_paise=% <> credit_paise=%', v_entry_id, v_debit_sum, v_credit_sum
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_journal_lines_balanced
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION enforce_journal_entry_balanced();

CREATE CONSTRAINT TRIGGER trg_journal_entries_balanced
  AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION enforce_journal_entry_balanced();

CREATE TABLE settlements (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  mode text NOT NULL CHECK (mode IN ('PSP', 'CASH')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  farmer_ack_at timestamptz,
  provider_ack_at timestamptz,
  journal_entry_id uuid REFERENCES journal_entries(id),
  status text NOT NULL CHECK (status IN ('PENDING', 'SETTLED', 'DISPUTED', 'REVERSED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 15: soil_reports, soil_measurements, soil_reviews
-- =============================================================================

CREATE TABLE soil_reports (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  plot_id uuid NOT NULL REFERENCES plots(id),
  media_id uuid NOT NULL REFERENCES media(id),
  crop_declared text NOT NULL,
  lab_name text,
  sample_date date,
  state soil_review_state NOT NULL DEFAULT 'UPLOADED',
  recommendation_dose text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (state = 'APPROVED' OR recommendation_dose IS NULL)
);

CREATE TABLE soil_measurements (
  id uuid PRIMARY KEY,
  soil_report_id uuid NOT NULL REFERENCES soil_reports(id),
  parameter text NOT NULL,
  literal_value text,
  numeric_value numeric(18,6),
  unit text,
  qualifier text,
  bounding_region jsonb,
  provenance text NOT NULL CHECK (provenance IN ('OCR', 'USER_CORRECTION', 'REVIEWER_CORRECTION')),
  supersedes_measurement_id uuid REFERENCES soil_measurements(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (unit IS NOT NULL OR numeric_value IS NULL)
);

CREATE TABLE soil_reviews (
  id uuid PRIMARY KEY,
  soil_report_id uuid NOT NULL REFERENCES soil_reports(id),
  reviewer_account_id uuid NOT NULL REFERENCES accounts(id),
  decision text NOT NULL CHECK (decision IN ('APPROVED', 'INCOMPLETE', 'REJECTED')),
  source_ref text,
  reason text NOT NULL,
  reviewer_credential_expires_at timestamptz NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 16: seed_checks, seed_fields, seed_evidence
-- =============================================================================

CREATE TABLE seed_checks (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  media_id uuid REFERENCES media(id),
  status seed_lookup_state NOT NULL DEFAULT 'EXTRACTED',
  authoritative_match boolean NOT NULL DEFAULT false,
  physical_authenticity text NOT NULL DEFAULT 'NOT_ESTABLISHED' CHECK (physical_authenticity = 'NOT_ESTABLISHED'),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seed_fields (
  id uuid PRIMARY KEY,
  seed_check_id uuid NOT NULL REFERENCES seed_checks(id),
  field_key text NOT NULL,
  literal text NOT NULL,
  normalized text,
  confidence numeric(5,4),
  bounding_region jsonb,
  confirmed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seed_evidence (
  id uuid PRIMARY KEY,
  seed_check_id uuid NOT NULL REFERENCES seed_checks(id),
  source_kind text NOT NULL,
  query_ref text,
  result_status seed_lookup_state NOT NULL,
  observed_at timestamptz NOT NULL,
  expires_at timestamptz,
  reviewer_account_id uuid REFERENCES accounts(id),
  raw_scope jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 17: warehouses, registrations, capacity_snapshots, intake_orders
-- =============================================================================

CREATE TABLE warehouses (
  id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  village_id uuid REFERENCES villages(id),
  name text NOT NULL,
  supported_commodities text[] NOT NULL CHECK (cardinality(supported_commodities) > 0),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE registrations (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  authority text NOT NULL,
  registration_number text NOT NULL,
  enwr_eligible boolean NOT NULL DEFAULT false,
  valid_until timestamptz NOT NULL,
  verified_at timestamptz,
  UNIQUE (authority, registration_number)
);

CREATE TABLE capacity_snapshots (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  commodity text NOT NULL,
  available_kg numeric(18,6) NOT NULL CHECK (available_kg >= 0),
  observed_at timestamptz NOT NULL,
  stale_after timestamptz NOT NULL,
  source_ref text NOT NULL,
  CHECK (observed_at < stale_after)
);

CREATE TABLE intake_orders (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  commodity text NOT NULL,
  declared_quantity numeric(18,6) NOT NULL CHECK (declared_quantity > 0),
  declared_unit text NOT NULL CHECK (declared_unit IN ('kg', 'quintal')),
  normalized_declared_kg numeric(18,6) NOT NULL CHECK (normalized_declared_kg > 0),
  measured_kg numeric(18,6) CHECK (measured_kg IS NULL OR measured_kg >= 0),
  grade text,
  fee_paise bigint CHECK (fee_paise IS NULL OR fee_paise >= 0),
  state text NOT NULL CHECK (state IN (
    'REQUESTED', 'APPOINTMENT_CONFIRMED', 'ARRIVED', 'ASSAYED',
    'DEPOSIT_ACCEPTED', 'REJECTED', 'STORED', 'RELEASED'
  )),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 18: deposits, official_receipts, official_receipt_keys, receipt_events
-- =============================================================================

CREATE TABLE deposits (
  id uuid PRIMARY KEY,
  intake_order_id uuid NOT NULL REFERENCES intake_orders(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  measured_kg numeric(18,6) NOT NULL CHECK (measured_kg > 0),
  grade text NOT NULL,
  stored_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE official_receipts (
  id uuid PRIMARY KEY,
  deposit_id uuid NOT NULL REFERENCES deposits(id),
  repository_id text NOT NULL,
  receipt_ref text NOT NULL,
  issuer_ref text NOT NULL,
  status text NOT NULL CHECK (status IN ('RECEIPT_PENDING', 'SOURCE_ISSUED', 'VERIFIED', 'PLEDGED', 'UNPLEDGED', 'INVALID')),
  lien_status text NOT NULL DEFAULT 'NONE' CHECK (lien_status IN ('NONE', 'PLEDGED', 'RELEASED')),
  verified_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (repository_id, receipt_ref)
);

CREATE TABLE official_receipt_keys (
  repository_id text NOT NULL,
  receipt_ref text NOT NULL,
  deposit_id uuid NOT NULL REFERENCES deposits(id),
  evidence_id uuid NOT NULL REFERENCES assertions(id),
  PRIMARY KEY (repository_id, receipt_ref)
);

CREATE TABLE receipt_events (
  id uuid PRIMARY KEY,
  official_receipt_id uuid NOT NULL REFERENCES official_receipts(id),
  event_type text NOT NULL,
  source_assertion_id uuid NOT NULL REFERENCES assertions(id),
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 19: lender_connections, lender_offers, referrals, referral_events
-- =============================================================================

CREATE TABLE lender_connections (
  id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  regulated_entity_code text NOT NULL UNIQUE,
  capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved boolean NOT NULL DEFAULT false,
  approved_by uuid REFERENCES accounts(id),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE lender_offers (
  id uuid PRIMARY KEY,
  lender_connection_id uuid NOT NULL REFERENCES lender_connections(id),
  official_receipt_id uuid NOT NULL REFERENCES official_receipts(id),
  offer_version integer NOT NULL CHECK (offer_version >= 1),
  principal_paise bigint NOT NULL CHECK (principal_paise > 0),
  tenor_days integer NOT NULL CHECK (tenor_days > 0),
  apr_bps integer NOT NULL CHECK (apr_bps >= 0),
  fees_paise bigint NOT NULL DEFAULT 0 CHECK (fees_paise >= 0),
  kfs_url text NOT NULL,
  kfs_terms_hash text NOT NULL,
  valid_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE referrals (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  official_receipt_id uuid NOT NULL REFERENCES official_receipts(id),
  lender_offer_id uuid NOT NULL REFERENCES lender_offers(id),
  consent_event_id uuid NOT NULL REFERENCES consent_events(id),
  external_ref text,
  status text NOT NULL CHECK (status IN (
    'DRAFT', 'CONSENTED', 'SUBMISSION_PENDING', 'SUBMITTED',
    'DELIVERY_UNKNOWN', 'PARTNER_REVIEW', 'MORE_INFO',
    'SANCTIONED', 'DECLINED', 'WITHDRAWAL_REQUESTED', 'DISBURSED', 'CLOSED'
  )),
  funds_handled_by_platform boolean NOT NULL DEFAULT false CHECK (funds_handled_by_platform = false),
  partner_sequence bigint NOT NULL DEFAULT 0,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE referral_events (
  id uuid PRIMARY KEY,
  referral_id uuid NOT NULL REFERENCES referrals(id),
  partner_event_id text NOT NULL,
  partner_sequence bigint,
  status text NOT NULL,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (referral_id, partner_event_id)
);

-- =============================================================================
-- Family 20: cases, assignments, disputes, notes
-- =============================================================================

CREATE TABLE cases (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  task_id uuid REFERENCES tasks(id),
  category text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status text NOT NULL CHECK (status IN ('OPEN', 'ASSIGNED', 'REVIEW', 'WAITING_PARTY', 'RESOLVED', 'APPEALED', 'CLOSED')),
  sla_due_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assignments (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  assignee_account_id uuid NOT NULL REFERENCES accounts(id),
  assigned_by uuid NOT NULL REFERENCES accounts(id),
  reason text NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE disputes (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  booking_id uuid REFERENCES bookings(id),
  reason text NOT NULL,
  evidence_refs uuid[] NOT NULL DEFAULT '{}',
  decision text,
  decided_by uuid REFERENCES accounts(id),
  appealed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notes (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases(id),
  author_account_id uuid NOT NULL REFERENCES accounts(id),
  visibility text NOT NULL CHECK (visibility IN ('PARTIES', 'INTERNAL_OPS', 'COMPLIANCE')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Family 21: sources, knowledge_documents, chunks (pgvector)
-- =============================================================================

CREATE TABLE sources (
  id uuid PRIMARY KEY,
  publisher text NOT NULL,
  source_url text NOT NULL,
  license text NOT NULL,
  allowed_purposes text[] NOT NULL CHECK (cardinality(allowed_purposes) > 0),
  region_scope text NOT NULL,
  crop_scope text[],
  language text NOT NULL,
  status text NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REVOKED', 'EXPIRED')),
  approved_by uuid REFERENCES accounts(id),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE knowledge_documents (
  id uuid PRIMARY KEY,
  source_id uuid NOT NULL REFERENCES sources(id),
  document_version text NOT NULL,
  title text NOT NULL,
  checksum_sha256 text NOT NULL CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'HISTORICAL', 'REVOKED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, document_version)
);

CREATE TABLE chunks (
  id uuid PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  content text NOT NULL,
  section_ref text,
  embedding_model text NOT NULL,
  embedding vector(1024),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, chunk_index)
);

CREATE INDEX chunks_embedding_hnsw_idx
  ON chunks USING hnsw (embedding vector_cosine_ops);

-- =============================================================================
-- Family 22: outbox, notifications, deliveries, audit_events
-- =============================================================================

CREATE TABLE outbox (
  event_id uuid PRIMARY KEY,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  aggregate_version bigint NOT NULL CHECK (aggregate_version >= 1),
  event_type text NOT NULL,
  trace_id text NOT NULL,
  correlation_id text,
  causation_id text,
  schema_version integer NOT NULL DEFAULT 1,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE INDEX outbox_unpublished_idx ON outbox (occurred_at) WHERE published_at IS NULL;

CREATE TABLE notifications (
  id uuid PRIMARY KEY,
  recipient_account_id uuid NOT NULL REFERENCES accounts(id),
  channel text NOT NULL CHECK (channel IN ('PWA', 'SMS', 'TELEGRAM', 'WHATSAPP', 'ARATTAI')),
  purpose text NOT NULL,
  template_key text NOT NULL,
  locale text NOT NULL,
  consent_event_id uuid REFERENCES consent_events(id),
  status text NOT NULL CHECK (status IN ('QUEUED', 'SENT', 'SUPPRESSED_QUIET_HOURS', 'SUPPRESSED_NO_CONSENT', 'FAILED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE deliveries (
  id uuid PRIMARY KEY,
  notification_id uuid NOT NULL REFERENCES notifications(id),
  provider_message_id text,
  delivery_state text NOT NULL CHECK (delivery_state IN ('ACCEPTED', 'DELIVERED', 'READ', 'FAILED')),
  observed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY,
  actor_account_id uuid REFERENCES accounts(id),
  actor_kind text NOT NULL CHECK (actor_kind IN ('FARMER', 'DELEGATE', 'PROVIDER', 'REVIEWER', 'OPS', 'SYSTEM')),
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  reason text,
  trace_id text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_events_target_idx ON audit_events (target_type, target_id, occurred_at DESC);

-- =============================================================================
-- Row-Level Security (RLS) Helpers and Tenant/Account Policies
-- =============================================================================

CREATE OR REPLACE FUNCTION app_current_account_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_account_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION app_current_org_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_org_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION app_current_role() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(current_setting('app.current_role', true), '');
$$;

ALTER TABLE farms ENABLE ROW LEVEL SECURITY;
CREATE POLICY farms_account_isolation ON farms
  USING (
    operator_account_id = app_current_account_id()
    OR owner_account_id = app_current_account_id()
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );

ALTER TABLE plots ENABLE ROW LEVEL SECURITY;
CREATE POLICY plots_farm_isolation ON plots
  USING (
    EXISTS (
      SELECT 1 FROM farms f
      WHERE f.id = plots.farm_id
        AND (f.operator_account_id = app_current_account_id() OR f.owner_account_id = app_current_account_id())
    )
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );

ALTER TABLE work_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY work_plans_account_isolation ON work_plans
  USING (
    account_id = app_current_account_id()
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );

ALTER TABLE consent_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY consent_events_subject_isolation ON consent_events
  USING (
    subject_account_id = app_current_account_id()
    OR actor_account_id = app_current_account_id()
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );

ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY conversations_account_isolation ON conversations
  USING (
    account_id = app_current_account_id()
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );

ALTER TABLE media ENABLE ROW LEVEL SECURITY;
CREATE POLICY media_owner_isolation ON media
  USING (
    owner_account_id = app_current_account_id()
    OR app_current_role() IN ('REVIEWER', 'OPS', 'COMPLIANCE')
  );

ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
CREATE POLICY bookings_party_isolation ON bookings
  USING (
    farmer_account_id = app_current_account_id()
    OR EXISTS (
      SELECT 1 FROM providers p
      WHERE p.id = bookings.provider_id
        AND p.organisation_id = app_current_org_id()
    )
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );

ALTER TABLE soil_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY soil_reports_scope_isolation ON soil_reports
  USING (
    account_id = app_current_account_id()
    OR app_current_role() IN ('REVIEWER', 'OPS', 'COMPLIANCE')
  );

ALTER TABLE seed_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY seed_checks_scope_isolation ON seed_checks
  USING (
    account_id = app_current_account_id()
    OR app_current_role() IN ('REVIEWER', 'OPS', 'COMPLIANCE')
  );

ALTER TABLE intake_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY intake_orders_party_isolation ON intake_orders
  USING (
    account_id = app_current_account_id()
    OR EXISTS (
      SELECT 1 FROM warehouses w
      WHERE w.id = intake_orders.warehouse_id
        AND w.organisation_id = app_current_org_id()
    )
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );

ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;
CREATE POLICY referrals_subject_isolation ON referrals
  USING (
    account_id = app_current_account_id()
    OR app_current_role() IN ('COMPLIANCE')
  );

ALTER TABLE cases ENABLE ROW LEVEL SECURITY;
CREATE POLICY cases_scope_isolation ON cases
  USING (
    account_id = app_current_account_id()
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_events_compliance_read ON audit_events
  USING (
    actor_account_id = app_current_account_id()
    OR app_current_role() IN ('OPS', 'COMPLIANCE')
  );
