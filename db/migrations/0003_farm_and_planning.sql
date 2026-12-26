-- Migration 0003: Aggregates 4 & 5
-- 4. villages; service_zones; farms; plots; seasons (PostGIS enabled)
-- 5. work_plans; plan_revisions; tasks; task_dependencies

-- ============================================================================
-- Aggregate 4: Villages, Service Zones, Farms, Plots, Seasons
-- ============================================================================
CREATE TABLE villages (
    id uuid PRIMARY KEY,
    canonical_code text NOT NULL,
    dataset_version text NOT NULL,
    name_en text NOT NULL,
    name_local text,
    district text NOT NULL,
    state text NOT NULL,
    centroid geography(Point, 4326),
    boundary geometry(MultiPolygon, 4326),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (canonical_code, dataset_version)
);

CREATE INDEX idx_villages_centroid ON villages USING gist (centroid);

CREATE TABLE service_zones (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    center geography(Point, 4326),
    radius_meters integer CHECK (radius_meters IS NULL OR radius_meters >= 0),
    coverage geometry(MultiPolygon, 4326),
    active boolean NOT NULL DEFAULT true,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE INDEX idx_service_zones_center ON service_zones USING gist (center);

CREATE TABLE farms (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    owner_account_id uuid REFERENCES accounts(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    village_id uuid REFERENCES villages(id),
    label text NOT NULL,
    location_precision text NOT NULL CHECK (location_precision IN ('VILLAGE_ONLY', 'EXACT_CONSENTED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE plots (
    id uuid PRIMARY KEY,
    farm_id uuid NOT NULL REFERENCES farms(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    label text NOT NULL,
    declared_area_literal text NOT NULL,
    declared_area_unit text NOT NULL CHECK (declared_area_unit IN ('acre', 'ha', 'guntha', 'bigha')),
    normalized_area_ha numeric(18, 6) NOT NULL CHECK (normalized_area_ha > 0),
    conversion_version text NOT NULL,
    location_precision text NOT NULL CHECK (location_precision IN ('VILLAGE_ONLY', 'EXACT_CONSENTED')),
    precise_point geography(Point, 4326),
    precise_location_consent_id uuid REFERENCES consent_events(id),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (precise_point IS NULL OR (location_precision = 'EXACT_CONSENTED' AND precise_location_consent_id IS NOT NULL))
);

CREATE INDEX idx_plots_precise_point ON plots USING gist (precise_point);

CREATE TABLE seasons (
    id uuid PRIMARY KEY,
    plot_id uuid NOT NULL REFERENCES plots(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    season_code text NOT NULL CHECK (season_code IN ('KHARIF', 'RABI', 'ZAID', 'PERENNIAL')),
    crop_declared text NOT NULL,
    start_date date NOT NULL,
    end_date date,
    budget_paise bigint NOT NULL DEFAULT 0 CHECK (budget_paise >= 0),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (end_date IS NULL OR start_date < end_date)
);

-- ============================================================================
-- Aggregate 5: Work Plans, Plan Revisions, Tasks, Task Dependencies
-- ============================================================================
CREATE TABLE work_plans (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    plot_id uuid NOT NULL REFERENCES plots(id),
    season_id uuid NOT NULL REFERENCES seasons(id),
    status text NOT NULL CHECK (status IN ('DRAFT', 'PROPOSED', 'PARTIALLY_COMMITTED', 'ALL_COMMITTED', 'COMPLETED', 'CANCELLED')),
    current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision >= 1),
    budget_paise bigint NOT NULL DEFAULT 0 CHECK (budget_paise >= 0),
    forecast_paise bigint NOT NULL DEFAULT 0 CHECK (forecast_paise >= 0),
    committed_paise bigint NOT NULL DEFAULT 0 CHECK (committed_paise >= 0),
    actual_paid_paise bigint NOT NULL DEFAULT 0 CHECK (actual_paid_paise >= 0),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE plan_revisions (
    id uuid PRIMARY KEY,
    plan_id uuid NOT NULL REFERENCES work_plans(id),
    revision_number integer NOT NULL CHECK (revision_number >= 1),
    parent_revision_id uuid REFERENCES plan_revisions(id),
    status text NOT NULL CHECK (status IN ('PROPOSED', 'ACCEPTED', 'SUPERSEDED', 'REJECTED')),
    snapshot_hash text NOT NULL,
    forecast_paise bigint NOT NULL DEFAULT 0 CHECK (forecast_paise >= 0),
    committed_paise bigint NOT NULL DEFAULT 0 CHECK (committed_paise >= 0),
    delta_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    requires_explicit_confirmation boolean NOT NULL DEFAULT true,
    accepted_at timestamptz,
    accepted_by uuid REFERENCES accounts(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (plan_id, revision_number)
);

CREATE TABLE tasks (
    id uuid PRIMARY KEY,
    plan_id uuid NOT NULL REFERENCES work_plans(id),
    plan_revision_id uuid NOT NULL REFERENCES plan_revisions(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    skill text NOT NULL CHECK (skill IN ('PLAN', 'LABOUR', 'MACHINE', 'SOIL', 'SEED', 'STORAGE', 'FINANCE', 'SUPPORT')),
    operation text NOT NULL,
    window_start timestamptz,
    window_end timestamptz,
    latest_finish timestamptz,
    duration_minutes integer CHECK (duration_minutes IS NULL OR duration_minutes > 0),
    quantity numeric(18, 6) CHECK (quantity IS NULL OR quantity > 0),
    unit text,
    state text NOT NULL CHECK (state IN (
        'DRAFT', 'NEEDS_DETAIL', 'READY_TO_SEARCH', 'AWAITING_FARMER', 'NOT_AVAILABLE',
        'AWAITING_PROVIDER', 'CONFIRMED', 'IN_SERVICE', 'COMPLETION_PENDING', 'COMPLETED',
        'CANCELLED', 'REVIEW_PENDING', 'DISPUTED'
    )),
    risk_overlay text NOT NULL DEFAULT 'NONE' CHECK (risk_overlay IN (
        'NONE', 'SUPPLY_RISK', 'PREDECESSOR_RISK', 'SOURCE_STALE', 'SOURCE_UNCERTAIN',
        'DEADLINE_RISK', 'BUDGET_RISK', 'SAFETY_REVIEW', 'UNKNOWN_END'
    )),
    current_booking_id uuid,
    current_evidence_id uuid,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (window_start IS NULL OR window_end IS NULL OR window_start < window_end)
);

CREATE TABLE task_dependencies (
    id uuid PRIMARY KEY,
    plan_id uuid NOT NULL REFERENCES work_plans(id),
    predecessor_task_id uuid NOT NULL REFERENCES tasks(id),
    successor_task_id uuid NOT NULL REFERENCES tasks(id),
    dependency_kind text NOT NULL CHECK (dependency_kind IN ('REQUIRED', 'OPTIONAL', 'SYSTEM_GATE')),
    source text NOT NULL,
    waived_at timestamptz,
    waive_reason text,
    waived_by uuid REFERENCES accounts(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (predecessor_task_id <> successor_task_id),
    -- Legal/safety SYSTEM_GATE edges cannot be waived
    CHECK (dependency_kind <> 'SYSTEM_GATE' OR waived_at IS NULL),
    UNIQUE (plan_id, predecessor_task_id, successor_task_id)
);
