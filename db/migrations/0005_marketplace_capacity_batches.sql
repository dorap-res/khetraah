-- Migration 0005: Aggregates 8, 9, 10, 11
-- 8. providers; provider_verifications; rate_cards
-- 9. crews; crew_capacity_slots; labour_allocations
-- 10. equipment; machine_claims; maintenance
-- 11. route_batches; batch_members; dispatch_allocations

-- ============================================================================
-- Aggregate 8: Providers, Provider Verifications & Rate Cards
-- ============================================================================
CREATE TABLE providers (
    id uuid PRIMARY KEY,
    organisation_id uuid NOT NULL REFERENCES organisations(id),
    service_zone_id uuid REFERENCES service_zones(id),
    category text NOT NULL CHECK (category IN ('LABOUR', 'MACHINE', 'WAREHOUSE')),
    display_name text NOT NULL,
    status text NOT NULL CHECK (status IN ('PENDING', 'VERIFIED_ACTIVE', 'SUSPENDED', 'EXPIRED', 'REVOKED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE provider_verifications (
    id uuid PRIMARY KEY,
    provider_id uuid NOT NULL REFERENCES providers(id),
    evidence_media_id uuid REFERENCES media(id),
    verified_by uuid NOT NULL REFERENCES accounts(id),
    decision text NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED', 'REVOKED')),
    reason text NOT NULL,
    valid_from timestamptz NOT NULL,
    valid_until timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (valid_from < valid_until)
);

CREATE TABLE rate_cards (
    id uuid PRIMARY KEY,
    provider_id uuid NOT NULL REFERENCES providers(id),
    operation text NOT NULL,
    basis text NOT NULL CHECK (basis IN ('worker_day', 'hour', 'acre', 'job', 'fixed')),
    rate_paise bigint NOT NULL CHECK (rate_paise >= 0),
    minimum_charge_paise bigint NOT NULL DEFAULT 0 CHECK (minimum_charge_paise >= 0),
    transport_fee_paise bigint NOT NULL DEFAULT 0 CHECK (transport_fee_paise >= 0),
    service_fee_paise bigint NOT NULL DEFAULT 0 CHECK (service_fee_paise >= 0),
    inclusions jsonb NOT NULL DEFAULT '[]'::jsonb,
    policy_version text NOT NULL,
    effective_from timestamptz NOT NULL,
    effective_until timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (effective_until IS NULL OR effective_from < effective_until)
);

-- ============================================================================
-- Aggregate 9: Crews, Crew Capacity Slots & Labour Allocations
-- ============================================================================
CREATE TABLE crews (
    id uuid PRIMARY KEY,
    provider_id uuid NOT NULL REFERENCES providers(id),
    organisation_id uuid NOT NULL REFERENCES organisations(id),
    name text NOT NULL,
    skills text[] NOT NULL DEFAULT ARRAY[]::text[],
    default_capacity integer NOT NULL CHECK (default_capacity >= 0),
    active boolean NOT NULL DEFAULT true,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

-- Buildbook Section 2.1 canonical crew_capacity_slots table + exclusion constraint
CREATE TABLE crew_capacity_slots (
    slot_id uuid PRIMARY KEY,
    crew_id uuid NOT NULL REFERENCES crews(id),
    shift_start timestamptz NOT NULL,
    shift_end timestamptz NOT NULL,
    capacity integer NOT NULL CHECK (capacity >= 0),
    reserved integer NOT NULL DEFAULT 0,
    version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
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
    crew_id uuid NOT NULL REFERENCES crews(id),
    booking_id uuid,
    worker_count integer NOT NULL CHECK (worker_count > 0),
    state text NOT NULL CHECK (state IN ('HELD', 'ACTIVE', 'RELEASED', 'EXPIRED')),
    expires_at timestamptz,
    released_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (state <> 'HELD' OR expires_at IS NOT NULL)
);

-- ============================================================================
-- Aggregate 10: Equipment, Machine Claims & Maintenance
-- ============================================================================
CREATE TABLE equipment (
    id uuid PRIMARY KEY,
    provider_id uuid NOT NULL REFERENCES providers(id),
    organisation_id uuid NOT NULL REFERENCES organisations(id),
    service_zone_id uuid REFERENCES service_zones(id),
    asset_code text NOT NULL,
    operation_kind text NOT NULL,
    implement_details text,
    operator_account_id uuid REFERENCES accounts(id),
    active boolean NOT NULL DEFAULT true,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (provider_id, asset_code)
);

-- Buildbook Section 2.1 canonical machine_claims table + exclusion constraint
CREATE TABLE machine_claims (
    id uuid PRIMARY KEY,
    machine_id uuid NOT NULL REFERENCES equipment(id),
    booking_id uuid,
    occupied tstzrange NOT NULL,
    state text NOT NULL CHECK (state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE', 'RELEASED', 'EXPIRED')),
    expires_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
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
    window_start timestamptz NOT NULL,
    window_end timestamptz NOT NULL,
    reason text NOT NULL,
    status text NOT NULL CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (window_start < window_end)
);

-- ============================================================================
-- Aggregate 11: Route Batches, Batch Members & Dispatch Allocations
-- ============================================================================
CREATE TABLE route_batches (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES organisations(id),
    equipment_id uuid NOT NULL REFERENCES equipment(id),
    service_zone_id uuid REFERENCES service_zones(id),
    operation text NOT NULL,
    allocation_mode text NOT NULL CHECK (allocation_mode IN ('EQUAL', 'PROPORTIONAL_WEIGHT')),
    total_dispatch_fee_paise bigint NOT NULL CHECK (total_dispatch_fee_paise >= 0),
    route_evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL CHECK (status IN ('PROPOSED', 'PARTIALLY_CONFIRMED', 'CONFIRMED', 'COMPLETED', 'CANCELLED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE batch_members (
    id uuid PRIMARY KEY,
    batch_id uuid NOT NULL REFERENCES route_batches(id),
    task_id uuid NOT NULL REFERENCES tasks(id),
    farmer_account_id uuid NOT NULL REFERENCES accounts(id),
    sequence_order integer NOT NULL CHECK (sequence_order >= 1 AND sequence_order <= 5),
    weight numeric(18, 6) NOT NULL DEFAULT 1 CHECK (weight > 0),
    farmer_opted_in boolean NOT NULL DEFAULT false,
    consent_event_id uuid REFERENCES consent_events(id),
    status text NOT NULL CHECK (status IN ('PROPOSED', 'CONFIRMED', 'WITHDRAWN', 'REJECTED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (batch_id, task_id),
    UNIQUE (batch_id, sequence_order)
);

CREATE TABLE dispatch_allocations (
    id uuid PRIMARY KEY,
    batch_id uuid NOT NULL REFERENCES route_batches(id),
    batch_member_id uuid NOT NULL REFERENCES batch_members(id),
    allocated_fee_paise bigint NOT NULL CHECK (allocated_fee_paise >= 0),
    confirmed_price_locked boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (batch_id, batch_member_id)
);
