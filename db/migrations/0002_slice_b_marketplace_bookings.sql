-- 0002_slice_b_marketplace_bookings.sql
-- Vertical Slice B aggregates:
-- providers, rate cards, crews, crew_capacity_slots, labour_allocations,
-- equipment, machine_claims (with btree_gist exclusion constraints), quotes, quote_lines, bookings.

CREATE TABLE providers (
    id uuid PRIMARY KEY,
    organisation_id uuid REFERENCES organisations(id),
    external_key text UNIQUE,
    service_category text NOT NULL CHECK (service_category IN ('MACHINE', 'LABOUR', 'WAREHOUSE', 'LENDER')),
    verification_status text NOT NULL CHECK (verification_status IN (
        'PENDING', 'VERIFIED', 'VERIFIED_DEMO', 'SUSPENDED', 'EXPIRED'
    )),
    verified_until timestamptz,
    row_version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rate_cards (
    id uuid PRIMARY KEY,
    provider_id uuid NOT NULL REFERENCES providers(id),
    operation text NOT NULL,
    basis text NOT NULL CHECK (basis IN ('hour', 'acre', 'worker_day', 'job', 'fixed')),
    rate_paise bigint NOT NULL CHECK (rate_paise >= 0),
    transport_paise bigint NOT NULL DEFAULT 0 CHECK (transport_paise >= 0),
    service_fee_paise bigint NOT NULL DEFAULT 0 CHECK (service_fee_paise >= 0),
    terms_version text NOT NULL,
    effective_from timestamptz NOT NULL,
    effective_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crews (
    id uuid PRIMARY KEY,
    provider_id uuid NOT NULL REFERENCES providers(id),
    external_key text UNIQUE,
    name text NOT NULL,
    default_capacity integer NOT NULL CHECK (default_capacity >= 0),
    status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'EXPIRED')),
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

CREATE TABLE equipment (
    id uuid PRIMARY KEY,
    provider_id uuid NOT NULL REFERENCES providers(id),
    external_key text UNIQUE,
    operation text NOT NULL,
    status text NOT NULL CHECK (status IN ('ACTIVE', 'MAINTENANCE', 'SUSPENDED', 'RETIRED')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE quotes (
    id uuid PRIMARY KEY,
    external_key text UNIQUE,
    work_plan_id uuid NOT NULL REFERENCES work_plans(id),
    task_id uuid NOT NULL REFERENCES tasks(id),
    provider_id uuid NOT NULL REFERENCES providers(id),
    equipment_id uuid REFERENCES equipment(id),
    crew_id uuid REFERENCES crews(id),
    revision integer NOT NULL CHECK (revision >= 1),
    state text NOT NULL CHECK (state IN ('OFFERED', 'CONFIRMED', 'EXPIRED', 'REJECTED', 'SUPERSEDED')),
    price_type text NOT NULL CHECK (price_type IN ('ESTIMATE', 'FIXED', 'CAPPED')),
    window_start timestamptz NOT NULL,
    window_end timestamptz NOT NULL,
    worker_count integer CHECK (worker_count IS NULL OR worker_count > 0),
    total_paise bigint NOT NULL CHECK (total_paise >= 0),
    currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
    terms_version text NOT NULL,
    terms_hash text NOT NULL,
    scope_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (window_start < window_end)
);

CREATE TABLE quote_lines (
    id uuid PRIMARY KEY,
    quote_id uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
    line_order integer NOT NULL CHECK (line_order >= 0),
    kind text NOT NULL,
    rate_paise bigint CHECK (rate_paise IS NULL OR rate_paise >= 0),
    quantity numeric(18, 6) CHECK (quantity IS NULL OR quantity > 0),
    basis text,
    amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
    UNIQUE (quote_id, line_order)
);

CREATE TABLE bookings (
    id uuid PRIMARY KEY,
    work_plan_id uuid NOT NULL REFERENCES work_plans(id),
    task_id uuid NOT NULL REFERENCES tasks(id),
    quote_id uuid NOT NULL REFERENCES quotes(id),
    provider_id uuid NOT NULL REFERENCES providers(id),
    farmer_account_id uuid NOT NULL REFERENCES accounts(id),
    consent_event_id uuid NOT NULL REFERENCES consent_events(id),
    status text NOT NULL CHECK (status IN (
        'AWAITING_PROVIDER',
        'CONFIRMED',
        'DECLINED',
        'EXPIRED',
        'IN_SERVICE',
        'COMPLETION_PENDING',
        'COMPLETED',
        'CANCELLED',
        'REVISION_PENDING',
        'DISPUTED'
    )),
    committed_paise bigint NOT NULL CHECK (committed_paise >= 0),
    actual_paid_paise bigint NOT NULL DEFAULT 0 CHECK (actual_paid_paise >= 0),
    hold_expires_at timestamptz NOT NULL,
    provider_confirmed boolean NOT NULL DEFAULT false,
    cancellation_reason text,
    row_version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX bookings_task_idx ON bookings (task_id, created_at DESC);
CREATE INDEX bookings_plan_status_idx ON bookings (work_plan_id, status);

CREATE TABLE machine_claims (
    id uuid PRIMARY KEY,
    machine_id uuid NOT NULL REFERENCES equipment(id),
    booking_id uuid REFERENCES bookings(id),
    occupied tstzrange NOT NULL,
    state text NOT NULL CHECK (state IN (
        'HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE', 'RELEASED', 'EXPIRED'
    )),
    expires_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1,
    CHECK (NOT isempty(occupied) AND lower_inc(occupied) AND NOT upper_inc(occupied)),
    CHECK (state <> 'HELD' OR expires_at IS NOT NULL)
);

ALTER TABLE machine_claims ADD CONSTRAINT machine_no_overlap
    EXCLUDE USING gist (
        machine_id WITH =,
        occupied WITH &&
    )
    WHERE (state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE'));

CREATE TABLE labour_allocations (
    id uuid PRIMARY KEY,
    slot_id uuid NOT NULL REFERENCES crew_capacity_slots(slot_id),
    booking_id uuid NOT NULL REFERENCES bookings(id),
    workers_count integer NOT NULL CHECK (workers_count > 0),
    state text NOT NULL CHECK (state IN ('ACTIVE', 'RELEASED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    released_at timestamptz
);

CREATE INDEX labour_allocations_booking_idx ON labour_allocations (booking_id, state);
