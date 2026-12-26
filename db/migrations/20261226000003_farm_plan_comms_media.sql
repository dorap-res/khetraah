-- KhetRaah Baseline Migration 03: Families 4-7 (Farms, Plans, Comms/Idempotency, Media)

-- Family 4: villages, service_zones, farms, plots, seasons
CREATE TABLE villages (
  code text PRIMARY KEY,
  dataset_version text NOT NULL,
  name text NOT NULL,
  district text NOT NULL,
  state text NOT NULL,
  centroid geography(Point, 4326)
);
CREATE INDEX idx_villages_centroid ON villages USING gist (centroid);

CREATE TABLE service_zones (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  boundary geometry(MultiPolygon, 4326),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_service_zones_boundary ON service_zones USING gist (boundary);

CREATE TABLE farms (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  operator_account_id uuid NOT NULL REFERENCES accounts (id),
  owner_account_id uuid REFERENCES accounts (id),
  village_code text NOT NULL REFERENCES villages (code),
  location_precision text NOT NULL CHECK (location_precision IN ('VILLAGE_ONLY', 'COARSE_ZONE', 'PRECISE_CONSENTED')),
  precise_point geography(Point, 4326),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (location_precision = 'PRECISE_CONSENTED' OR precise_point IS NULL)
);

CREATE TABLE plots (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  farm_id uuid NOT NULL REFERENCES farms (id) ON DELETE CASCADE,
  label text NOT NULL,
  area_original_value numeric(18, 6) NOT NULL CHECK (area_original_value > 0),
  area_original_unit text NOT NULL CHECK (area_original_unit IN ('acre', 'ha')),
  area_ha numeric(18, 6) NOT NULL CHECK (area_ha > 0),
  conversion_version text NOT NULL DEFAULT 'v1',
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seasons (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  plot_id uuid NOT NULL REFERENCES plots (id) ON DELETE CASCADE,
  season text NOT NULL CHECK (season IN ('KHARIF', 'RABI', 'ZAID', 'PERENNIAL')),
  crop_declared text,
  budget_paise bigint CHECK (budget_paise IS NULL OR budget_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 5: work_plans, plan_revisions, tasks, task_dependencies, decision_gates
CREATE TABLE work_plans (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id),
  plot_id uuid NOT NULL REFERENCES plots (id),
  season_id uuid NOT NULL REFERENCES seasons (id),
  status text NOT NULL CHECK (status IN ('DRAFT', 'PROPOSED', 'PARTIALLY_COMMITTED', 'COMMITTED', 'COMPLETED', 'CANCELLED')),
  current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision >= 1),
  budget_paise bigint CHECK (budget_paise IS NULL OR budget_paise >= 0),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE plan_revisions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  plan_id uuid NOT NULL REFERENCES work_plans (id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  revision_hash text NOT NULL,
  forecast_paise bigint NOT NULL DEFAULT 0 CHECK (forecast_paise >= 0),
  committed_paise bigint NOT NULL DEFAULT 0 CHECK (committed_paise >= 0),
  actual_paid_paise bigint NOT NULL DEFAULT 0 CHECK (actual_paid_paise >= 0),
  snapshot_json jsonb NOT NULL,
  requires_explicit_confirmation boolean NOT NULL DEFAULT true,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, revision)
);

CREATE TABLE tasks (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  plan_id uuid NOT NULL REFERENCES work_plans (id) ON DELETE CASCADE,
  skill text NOT NULL CHECK (skill IN ('PLAN', 'LABOUR', 'MACHINE', 'SOIL', 'SEED', 'STORAGE', 'FINANCE', 'SUPPORT', 'UNKNOWN')),
  operation text NOT NULL,
  state text NOT NULL CHECK (state IN (
    'DRAFT', 'NEEDS_DETAIL', 'READY_TO_SEARCH', 'AWAITING_FARMER', 'NOT_AVAILABLE',
    'AWAITING_PROVIDER', 'CONFIRMED', 'IN_SERVICE', 'COMPLETION_PENDING',
    'COMPLETED', 'CANCELLED', 'DISPUTED', 'REVIEW_PENDING'
  )),
  risk_overlay text NOT NULL DEFAULT 'NONE' CHECK (risk_overlay IN (
    'NONE', 'SUPPLY_RISK', 'PREDECESSOR_RISK', 'SOURCE_STALE', 'SOURCE_UNCERTAIN',
    'UNKNOWN_END', 'DEADLINE_RISK', 'BUDGET_RISK', 'SAFETY_REVIEW'
  )),
  desired_start timestamptz,
  desired_end timestamptz,
  latest_finish timestamptz,
  quantity_value numeric(18, 6),
  quantity_unit text,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE task_dependencies (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  plan_id uuid NOT NULL REFERENCES work_plans (id) ON DELETE CASCADE,
  predecessor_task_id uuid NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  successor_task_id uuid NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('REQUIRED', 'OPTIONAL', 'SYSTEM_GATE')),
  source text NOT NULL CHECK (source IN ('FARMER_CONFIRMED', 'USER_CONFIRMATION_REQUIRED', 'EXPERT_PROVIDED', 'SYSTEM_POLICY')),
  waive_reason text,
  CHECK (predecessor_task_id <> successor_task_id),
  CHECK (kind <> 'SYSTEM_GATE' OR waive_reason IS NULL),
  UNIQUE (plan_id, predecessor_task_id, successor_task_id)
);

CREATE TABLE decision_gates (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  plan_id uuid NOT NULL REFERENCES work_plans (id) ON DELETE CASCADE,
  required_evidence_task_id uuid NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  blocks_decision text NOT NULL,
  source text NOT NULL CHECK (source IN ('FARMER_CONFIRMED', 'USER_CONFIRMATION_REQUIRED', 'EXPERT_PROVIDED', 'SYSTEM_POLICY')),
  scope text NOT NULL CHECK (scope IN ('OUTSIDE_WORK_TASK_DAG', 'INSIDE_WORK_TASK_DAG')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 6: conversations, messages, inbound_events, jobs, request_idempotency
CREATE TABLE conversations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id),
  plan_id uuid REFERENCES work_plans (id),
  channel text NOT NULL,
  locale text NOT NULL DEFAULT 'mr-IN',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE messages (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  client_event_id text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('INBOUND', 'OUTBOUND')),
  kind text NOT NULL,
  sanitized_body jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, client_event_id)
);

CREATE TABLE inbound_events (
  id uuid PRIMARY KEY,
  provider text NOT NULL,
  external_id text NOT NULL,
  payload_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('RECEIVED', 'PROCESSED', 'QUARANTINED', 'FAILED')),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_id)
);

CREATE TABLE jobs (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  job_type text NOT NULL,
  state text NOT NULL CHECK (state IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'DEAD_LETTERED')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  lease_owner text,
  lease_until timestamptz,
  run_after timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_jobs_poll ON jobs (state, run_after) WHERE state IN ('QUEUED', 'RUNNING');

CREATE TABLE request_idempotency (
  actor_id uuid NOT NULL,
  operation text NOT NULL,
  idem_key text NOT NULL,
  request_sha256 text NOT NULL,
  response_code integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, operation, idem_key)
);

-- Family 7: media, extracted_fields, assertions
CREATE TABLE media (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  owner_account_id uuid NOT NULL REFERENCES accounts (id),
  object_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL,
  purpose text NOT NULL,
  scan_status text NOT NULL CHECK (scan_status IN ('QUARANTINED', 'CLEAN', 'INFECTED', 'DELETED')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE extracted_fields (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  media_id uuid NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  field_key text NOT NULL,
  literal text,
  normalized_value text,
  unit text,
  region_json jsonb,
  confidence numeric(5, 4),
  provenance text NOT NULL CHECK (provenance IN ('USER_TEXT', 'ASR', 'OCR', 'SOURCE', 'USER_CONFIRMED')),
  supersedes_id uuid REFERENCES extracted_fields (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assertions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  subject_type text NOT NULL,
  subject_id uuid NOT NULL,
  source_ref text NOT NULL,
  source_version text NOT NULL,
  scope_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  verifier_account_id uuid REFERENCES accounts (id),
  observed_at timestamptz NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
