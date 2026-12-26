-- KhetRaah PostgreSQL DDL for MAC-08 Shared Route Batching, Interval Exclusion, and Section 13.3 Telemetry
-- Reference: KhetRaah_Engineering_Buildbook_v2.0.md (Section 2 & Section 3.2)

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS cluster_feature_flags (
    cluster_id text PRIMARY KEY,
    yantra_enabled boolean NOT NULL DEFAULT true,
    mazdoor_enabled boolean NOT NULL DEFAULT false,
    mac08_batching_enabled boolean NOT NULL DEFAULT true,
    kill_switch_reason text,
    updated_by text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS route_batches (
    batch_id uuid PRIMARY KEY,
    cluster_id text NOT NULL,
    provider_id text NOT NULL,
    asset_id uuid NOT NULL,
    operation text NOT NULL,
    coarse_zone text NOT NULL,
    allocation_mode text NOT NULL CHECK (allocation_mode IN ('EQUAL', 'WEIGHTED')),
    total_dispatch_paise bigint NOT NULL CHECK (total_dispatch_paise >= 0),
    protected_confirmed_shortfall_paise bigint NOT NULL DEFAULT 0 CHECK (protected_confirmed_shortfall_paise >= 0),
    predicted_total_travel_minutes integer NOT NULL CHECK (predicted_total_travel_minutes >= 0),
    shift_window tstzrange NOT NULL,
    status text NOT NULL CHECK (status IN ('PROPOSED', 'PARTIALLY_CONFIRMED', 'CONFIRMED', 'CANCELLED', 'EXPIRED')),
    row_version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (NOT isempty(shift_window) AND lower_inc(shift_window) AND NOT upper_inc(shift_window))
);

CREATE TABLE IF NOT EXISTS batch_members (
    batch_id uuid NOT NULL REFERENCES route_batches(batch_id),
    task_id text NOT NULL,
    sequence_index integer NOT NULL CHECK (sequence_index >= 0 AND sequence_index < 5),
    farmer_id text NOT NULL,
    farmer_name text NOT NULL,
    farmer_phone text NOT NULL,
    plot_location_exact text NOT NULL,
    coarse_zone text NOT NULL,
    farmer_opt_in boolean NOT NULL,
    scheduled_window tstzrange NOT NULL,
    travel_minutes_from_prev integer NOT NULL CHECK (travel_minutes_from_prev >= 0),
    setup_buffer_minutes integer NOT NULL CHECK (setup_buffer_minutes >= 0),
    duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
    base_machine_amount_paise bigint NOT NULL CHECK (base_machine_amount_paise >= 0),
    operator_wage_paise bigint NOT NULL CHECK (operator_wage_paise >= 0),
    min_operator_wage_paise bigint NOT NULL CHECK (min_operator_wage_paise >= 0),
    platform_fee_paise bigint NOT NULL CHECK (platform_fee_paise >= 0),
    dispatch_share_paise bigint NOT NULL CHECK (dispatch_share_paise >= 0),
    total_quote_paise bigint NOT NULL CHECK (total_quote_paise >= 0),
    accepted_dispatch_share_paise bigint,
    accepted_total_paise bigint,
    weight bigint NOT NULL CHECK (weight > 0),
    cancellation_terms text NOT NULL,
    quote_revision bigint NOT NULL DEFAULT 1,
    terms_hash text NOT NULL,
    consent_id text,
    state text NOT NULL CHECK (state IN ('PROPOSED', 'FARMER_CONFIRMED', 'PROVIDER_ACCEPTED', 'WITHDRAWN', 'EXPIRED', 'DECLINED')),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (batch_id, task_id),
    CHECK (NOT isempty(scheduled_window) AND lower_inc(scheduled_window) AND NOT upper_inc(scheduled_window)),
    CHECK (operator_wage_paise >= min_operator_wage_paise)
);

CREATE TABLE IF NOT EXISTS dispatch_allocations (
    allocation_id uuid PRIMARY KEY,
    batch_id uuid NOT NULL,
    task_id text NOT NULL,
    allocation_revision bigint NOT NULL DEFAULT 1,
    allocation_mode text NOT NULL CHECK (allocation_mode IN ('EQUAL', 'WEIGHTED')),
    weight bigint NOT NULL CHECK (weight > 0),
    allocated_paise bigint NOT NULL CHECK (allocated_paise >= 0),
    price_protected boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (batch_id, task_id) REFERENCES batch_members(batch_id, task_id)
);

CREATE TABLE IF NOT EXISTS machine_claims (
    claim_id uuid PRIMARY KEY,
    machine_id uuid NOT NULL,
    batch_id uuid REFERENCES route_batches(batch_id),
    task_id text,
    occupied tstzrange NOT NULL,
    state text NOT NULL CHECK (state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE', 'RELEASED', 'EXPIRED')),
    expires_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (NOT isempty(occupied) AND lower_inc(occupied) AND NOT upper_inc(occupied)),
    CHECK (state <> 'HELD' OR expires_at IS NOT NULL)
);

ALTER TABLE machine_claims
    ADD CONSTRAINT machine_no_overlap
    EXCLUDE USING gist (machine_id WITH =, occupied WITH &&)
    WHERE (state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE'));

CREATE TABLE IF NOT EXISTS unit_economics_events (
    event_id uuid PRIMARY KEY,
    cluster_id text NOT NULL,
    category text NOT NULL CHECK (category IN ('YANTRA', 'MAZDOOR')),
    is_batched boolean NOT NULL,
    outcome text NOT NULL CHECK (outcome IN (
        'COMPLETED',
        'FAILED_REQUEST',
        'EXPIRED_REQUEST',
        'FAILED_BATCH_PROPOSAL',
        'EXPIRED_BATCH_PROPOSAL',
        'CANCELLED'
    )),
    on_time_verified boolean,
    ticket_paise bigint NOT NULL DEFAULT 0 CHECK (ticket_paise >= 0),
    revenue_paise bigint NOT NULL DEFAULT 0 CHECK (revenue_paise >= 0),
    ai_messaging_cost_paise bigint NOT NULL DEFAULT 0 CHECK (ai_messaging_cost_paise >= 0),
    field_support_cost_paise bigint NOT NULL DEFAULT 0 CHECK (field_support_cost_paise >= 0),
    payment_cost_paise bigint NOT NULL DEFAULT 0 CHECK (payment_cost_paise >= 0),
    cancellation_reserve_paise bigint NOT NULL DEFAULT 0 CHECK (cancellation_reserve_paise >= 0),
    operator_wage_paise bigint NOT NULL DEFAULT 0 CHECK (operator_wage_paise >= 0),
    provider_net_earnings_paise bigint NOT NULL DEFAULT 0 CHECK (provider_net_earnings_paise >= 0),
    machine_minutes integer NOT NULL DEFAULT 0 CHECK (machine_minutes >= 0),
    predicted_travel_minutes integer NOT NULL DEFAULT 0 CHECK (predicted_travel_minutes >= 0),
    actual_travel_minutes integer NOT NULL DEFAULT 0 CHECK (actual_travel_minutes >= 0),
    travel_idle_minutes integer NOT NULL DEFAULT 0 CHECK (travel_idle_minutes >= 0),
    occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_events (
    audit_id uuid PRIMARY KEY,
    aggregate_type text NOT NULL,
    aggregate_id text NOT NULL,
    actor_role text NOT NULL,
    actor_id text NOT NULL,
    action text NOT NULL,
    details_json jsonb NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now()
);
