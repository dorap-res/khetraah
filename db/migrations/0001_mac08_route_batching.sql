-- KhetRaah MAC-08 Shared Route Batching, Cluster Feature Flags, and Section 13.3 Telemetry
-- Runtime SQLite migration for crates/storage (see db/migrations/postgres/ for PostgreSQL btree_gist DDL).

CREATE TABLE IF NOT EXISTS cluster_feature_flags (
    cluster_id TEXT PRIMARY KEY,
    yantra_enabled INTEGER NOT NULL DEFAULT 1,
    mazdoor_enabled INTEGER NOT NULL DEFAULT 0,
    mac08_batching_enabled INTEGER NOT NULL DEFAULT 1,
    kill_switch_reason TEXT,
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS route_batches (
    batch_id TEXT PRIMARY KEY,
    cluster_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    coarse_zone TEXT NOT NULL,
    allocation_mode TEXT NOT NULL CHECK (allocation_mode IN ('EQUAL', 'WEIGHTED')),
    total_dispatch_paise INTEGER NOT NULL CHECK (total_dispatch_paise >= 0),
    protected_confirmed_shortfall_paise INTEGER NOT NULL DEFAULT 0 CHECK (protected_confirmed_shortfall_paise >= 0),
    predicted_total_travel_minutes INTEGER NOT NULL CHECK (predicted_total_travel_minutes >= 0),
    shift_start TEXT NOT NULL,
    shift_end TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PROPOSED', 'PARTIALLY_CONFIRMED', 'CONFIRMED', 'CANCELLED', 'EXPIRED')),
    row_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batch_members (
    batch_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    sequence_index INTEGER NOT NULL CHECK (sequence_index >= 0),
    farmer_id TEXT NOT NULL,
    farmer_name TEXT NOT NULL,
    farmer_phone TEXT NOT NULL,
    plot_location_exact TEXT NOT NULL,
    coarse_zone TEXT NOT NULL,
    farmer_opt_in INTEGER NOT NULL CHECK (farmer_opt_in IN (0, 1)),
    scheduled_start TEXT NOT NULL,
    scheduled_end TEXT NOT NULL,
    travel_minutes_from_prev INTEGER NOT NULL CHECK (travel_minutes_from_prev >= 0),
    setup_buffer_minutes INTEGER NOT NULL CHECK (setup_buffer_minutes >= 0),
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    base_machine_amount_paise INTEGER NOT NULL CHECK (base_machine_amount_paise >= 0),
    operator_wage_paise INTEGER NOT NULL CHECK (operator_wage_paise >= 0),
    min_operator_wage_paise INTEGER NOT NULL CHECK (min_operator_wage_paise >= 0),
    platform_fee_paise INTEGER NOT NULL CHECK (platform_fee_paise >= 0),
    dispatch_share_paise INTEGER NOT NULL CHECK (dispatch_share_paise >= 0),
    total_quote_paise INTEGER NOT NULL CHECK (total_quote_paise >= 0),
    accepted_dispatch_share_paise INTEGER,
    accepted_total_paise INTEGER,
    weight INTEGER NOT NULL CHECK (weight > 0),
    cancellation_terms TEXT NOT NULL,
    quote_revision INTEGER NOT NULL DEFAULT 1,
    terms_hash TEXT NOT NULL,
    consent_id TEXT,
    state TEXT NOT NULL CHECK (state IN ('PROPOSED', 'FARMER_CONFIRMED', 'PROVIDER_ACCEPTED', 'WITHDRAWN', 'EXPIRED', 'DECLINED')),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (batch_id, task_id),
    FOREIGN KEY (batch_id) REFERENCES route_batches(batch_id)
);

CREATE TABLE IF NOT EXISTS dispatch_allocations (
    allocation_id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    allocation_revision INTEGER NOT NULL DEFAULT 1,
    allocation_mode TEXT NOT NULL CHECK (allocation_mode IN ('EQUAL', 'WEIGHTED')),
    weight INTEGER NOT NULL CHECK (weight > 0),
    allocated_paise INTEGER NOT NULL CHECK (allocated_paise >= 0),
    price_protected INTEGER NOT NULL DEFAULT 0 CHECK (price_protected IN (0, 1)),
    created_at TEXT NOT NULL,
    FOREIGN KEY (batch_id, task_id) REFERENCES batch_members(batch_id, task_id)
);

CREATE INDEX IF NOT EXISTS idx_dispatch_allocations_batch
    ON dispatch_allocations (batch_id, allocation_revision);

CREATE TABLE IF NOT EXISTS machine_claims (
    claim_id TEXT PRIMARY KEY,
    machine_id TEXT NOT NULL,
    batch_id TEXT,
    task_id TEXT,
    start_ts TEXT NOT NULL,
    end_ts TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE', 'RELEASED', 'EXPIRED')),
    expires_at TEXT,
    row_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    CHECK (start_ts < end_ts),
    CHECK (state <> 'HELD' OR expires_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_machine_claims_active
    ON machine_claims (machine_id, state, start_ts, end_ts);

CREATE TABLE IF NOT EXISTS unit_economics_events (
    event_id TEXT PRIMARY KEY,
    cluster_id TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('YANTRA', 'MAZDOOR')),
    is_batched INTEGER NOT NULL CHECK (is_batched IN (0, 1)),
    outcome TEXT NOT NULL CHECK (outcome IN (
        'COMPLETED',
        'FAILED_REQUEST',
        'EXPIRED_REQUEST',
        'FAILED_BATCH_PROPOSAL',
        'EXPIRED_BATCH_PROPOSAL',
        'CANCELLED'
    )),
    on_time_verified INTEGER,
    ticket_paise INTEGER NOT NULL DEFAULT 0 CHECK (ticket_paise >= 0),
    revenue_paise INTEGER NOT NULL DEFAULT 0 CHECK (revenue_paise >= 0),
    ai_messaging_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (ai_messaging_cost_paise >= 0),
    field_support_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (field_support_cost_paise >= 0),
    payment_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (payment_cost_paise >= 0),
    cancellation_reserve_paise INTEGER NOT NULL DEFAULT 0 CHECK (cancellation_reserve_paise >= 0),
    operator_wage_paise INTEGER NOT NULL DEFAULT 0 CHECK (operator_wage_paise >= 0),
    provider_net_earnings_paise INTEGER NOT NULL DEFAULT 0 CHECK (provider_net_earnings_paise >= 0),
    machine_minutes INTEGER NOT NULL DEFAULT 0 CHECK (machine_minutes >= 0),
    predicted_travel_minutes INTEGER NOT NULL DEFAULT 0 CHECK (predicted_travel_minutes >= 0),
    actual_travel_minutes INTEGER NOT NULL DEFAULT 0 CHECK (actual_travel_minutes >= 0),
    travel_idle_minutes INTEGER NOT NULL DEFAULT 0 CHECK (travel_idle_minutes >= 0),
    occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_unit_economics_cluster
    ON unit_economics_events (cluster_id, category, outcome);

CREATE TABLE IF NOT EXISTS audit_events (
    audit_id TEXT PRIMARY KEY,
    aggregate_type TEXT NOT NULL,
    aggregate_id TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    details_json TEXT NOT NULL,
    occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_events_aggregate
    ON audit_events (aggregate_type, aggregate_id, occurred_at);
