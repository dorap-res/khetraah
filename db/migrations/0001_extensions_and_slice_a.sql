-- 0001_extensions_and_slice_a.sql
-- Core PostgreSQL extensions and Vertical Slice A aggregates:
-- identity, consent, farms, plots, seasons, work plans, plan revisions, tasks, and task dependencies.

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE accounts (
    id uuid PRIMARY KEY,
    external_key text UNIQUE,
    status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
    locale text NOT NULL DEFAULT 'mr-IN',
    display_name text NOT NULL,
    row_version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE identities (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts(id),
    channel text NOT NULL CHECK (channel IN ('PWA', 'TELEGRAM', 'WHATSAPP', 'ARATTAI', 'PHONE_OTP')),
    external_subject_hash text NOT NULL,
    status text NOT NULL CHECK (status IN ('PENDING', 'VERIFIED', 'REVOKED')),
    verified_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX identities_active_channel_subject_uidx
    ON identities (channel, external_subject_hash)
    WHERE status = 'VERIFIED';

CREATE TABLE otp_challenges (
    id uuid PRIMARY KEY,
    account_id uuid REFERENCES accounts(id),
    channel text NOT NULL,
    contact_hash text NOT NULL,
    purpose text NOT NULL,
    code_hash text NOT NULL,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts(id),
    token_hash text NOT NULL UNIQUE,
    step_up_verified_at timestamptz,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organisations (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    org_type text NOT NULL CHECK (org_type IN ('PROVIDER', 'FPO', 'WAREHOUSE', 'LENDER', 'OPS')),
    territory_code text NOT NULL,
    status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'EXPIRED')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
    id uuid PRIMARY KEY,
    organisation_id uuid NOT NULL REFERENCES organisations(id),
    account_id uuid NOT NULL REFERENCES accounts(id),
    role text NOT NULL,
    scope text NOT NULL,
    expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organisation_id, account_id, role)
);

CREATE TABLE consent_events (
    id uuid PRIMARY KEY,
    subject_account_id uuid NOT NULL REFERENCES accounts(id),
    actor_account_id uuid NOT NULL REFERENCES accounts(id),
    purpose text NOT NULL,
    recipient_ref text NOT NULL,
    field_scope text[] NOT NULL,
    scope_hash text NOT NULL,
    policy_version text NOT NULL,
    locale text NOT NULL DEFAULT 'mr-IN',
    event_kind text NOT NULL CHECK (event_kind IN ('GRANTED', 'WITHDRAWN')),
    issued_at timestamptz NOT NULL,
    expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX consent_events_subject_purpose_idx
    ON consent_events (subject_account_id, purpose, created_at DESC);

CREATE TABLE delegations (
    id uuid PRIMARY KEY,
    grantor_account_id uuid NOT NULL REFERENCES accounts(id),
    delegate_account_id uuid NOT NULL REFERENCES accounts(id),
    organisation_id uuid REFERENCES organisations(id),
    allowed_actions text[] NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE villages (
    id uuid PRIMARY KEY,
    canonical_code text NOT NULL UNIQUE,
    dataset_version text NOT NULL,
    name text NOT NULL,
    district text NOT NULL,
    state text NOT NULL,
    centroid geometry(Point, 4326)
);

CREATE TABLE farms (
    id uuid PRIMARY KEY,
    external_key text UNIQUE,
    owner_account_id uuid REFERENCES accounts(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    village_id uuid REFERENCES villages(id),
    location_precision text NOT NULL CHECK (location_precision IN ('VILLAGE_ONLY', 'PRECISE_CONSENTED')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE plots (
    id uuid PRIMARY KEY,
    external_key text UNIQUE,
    farm_id uuid NOT NULL REFERENCES farms(id),
    label text NOT NULL,
    area_original_value numeric(18, 6) NOT NULL CHECK (area_original_value > 0),
    area_original_unit text NOT NULL CHECK (area_original_unit IN ('acre', 'ha', 'guntha', 'bigha')),
    area_ha numeric(18, 6) NOT NULL CHECK (area_ha > 0),
    area_ha_exact text NOT NULL,
    conversion_version text NOT NULL DEFAULT 'v1',
    location_precision text NOT NULL CHECK (location_precision IN ('VILLAGE_ONLY', 'PRECISE_CONSENTED')),
    location_geom geometry(Point, 4326),
    row_version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seasons (
    id uuid PRIMARY KEY,
    farm_id uuid NOT NULL REFERENCES farms(id),
    plot_id uuid NOT NULL REFERENCES plots(id),
    season_code text NOT NULL CHECK (season_code IN ('KHARIF', 'RABI', 'ZAID')),
    crop_declared text,
    budget_paise bigint NOT NULL CHECK (budget_paise >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE work_plans (
    id uuid PRIMARY KEY,
    external_key text UNIQUE,
    farm_id uuid NOT NULL REFERENCES farms(id),
    plot_id uuid NOT NULL REFERENCES plots(id),
    season_id uuid NOT NULL REFERENCES seasons(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    status text NOT NULL CHECK (status IN (
        'DRAFT', 'VALIDATED', 'PARTIALLY_COMMITTED', 'COMMITTED', 'COMPLETED', 'CANCELLED'
    )),
    current_revision_number integer NOT NULL DEFAULT 1 CHECK (current_revision_number >= 1),
    budget_paise bigint NOT NULL CHECK (budget_paise >= 0),
    row_version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE plan_revisions (
    id uuid PRIMARY KEY,
    work_plan_id uuid NOT NULL REFERENCES work_plans(id),
    revision_number integer NOT NULL CHECK (revision_number >= 1),
    status text NOT NULL CHECK (status IN ('DRAFT', 'PROPOSED', 'ACCEPTED', 'SUPERSEDED')),
    forecast_paise bigint NOT NULL CHECK (forecast_paise >= 0),
    committed_paise bigint NOT NULL CHECK (committed_paise >= 0),
    actual_paid_paise bigint NOT NULL DEFAULT 0 CHECK (actual_paid_paise >= 0),
    requires_explicit_confirmation boolean NOT NULL DEFAULT false,
    reason text NOT NULL,
    snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (work_plan_id, revision_number)
);

CREATE TABLE tasks (
    id uuid PRIMARY KEY,
    work_plan_id uuid NOT NULL REFERENCES work_plans(id),
    external_key text NOT NULL,
    skill text NOT NULL CHECK (skill IN ('MACHINE', 'LABOUR', 'SOIL', 'SEED', 'STORAGE', 'FINANCE')),
    operation text NOT NULL,
    state text NOT NULL CHECK (state IN (
        'DRAFT',
        'NEEDS_DETAIL',
        'READY_TO_SEARCH',
        'AWAITING_FARMER',
        'AWAITING_PROVIDER',
        'CONFIRMED',
        'IN_SERVICE',
        'COMPLETION_PENDING',
        'COMPLETED',
        'CANCELLED',
        'NOT_AVAILABLE',
        'REVIEW_PENDING',
        'NEEDS_CORRECTION'
    )),
    risk_overlay text NOT NULL DEFAULT 'NONE' CHECK (risk_overlay IN (
        'NONE',
        'SUPPLY_RISK',
        'PREDECESSOR_RISK',
        'SOURCE_STALE',
        'SOURCE_UNCERTAIN',
        'DEADLINE_RISK',
        'BUDGET_RISK',
        'SAFETY_REVIEW'
    )),
    desired_start timestamptz,
    desired_end timestamptz,
    latest_finish timestamptz,
    duration_minutes integer CHECK (duration_minutes IS NULL OR duration_minutes > 0),
    worker_count integer CHECK (worker_count IS NULL OR worker_count > 0),
    must_precede text,
    current_booking_id uuid,
    row_version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (work_plan_id, external_key)
);

CREATE TABLE task_dependencies (
    id uuid PRIMARY KEY,
    work_plan_id uuid NOT NULL REFERENCES work_plans(id),
    predecessor_task_id uuid NOT NULL REFERENCES tasks(id),
    successor_task_id uuid NOT NULL REFERENCES tasks(id),
    kind text NOT NULL CHECK (kind IN ('REQUIRED', 'OPTIONAL', 'SYSTEM_GATE')),
    source text NOT NULL CHECK (source IN ('FARMER_CONFIRMED', 'EXPERT', 'SYSTEM', 'USER_CONFIRMATION_REQUIRED')),
    waive_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (predecessor_task_id <> successor_task_id),
    UNIQUE (work_plan_id, predecessor_task_id, successor_task_id)
);
