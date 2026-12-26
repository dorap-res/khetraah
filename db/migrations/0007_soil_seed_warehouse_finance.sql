-- Migration 0007: Aggregates 15, 16, 17, 18, 19
-- 15. soil_reports; soil_measurements; soil_reviews
-- 16. seed_checks; seed_fields; seed_evidence
-- 17. warehouses; registrations; capacity_snapshots; intake_orders
-- 18. deposits; official_receipts; official_receipt_keys; receipt_events
-- 19. lender_connections; lender_offers; referrals; referral_events

-- ============================================================================
-- Aggregate 15: Soil Reports, Measurements & Reviews
-- ============================================================================
CREATE TABLE soil_reports (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    plot_id uuid NOT NULL REFERENCES plots(id),
    season_id uuid REFERENCES seasons(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    media_id uuid NOT NULL REFERENCES media(id),
    lab_name text,
    card_reference text,
    sample_date date,
    crop_declared text NOT NULL,
    state text NOT NULL CHECK (state IN (
        'UPLOADED', 'SCANNED', 'EXTRACTED', 'NEEDS_CORRECTION',
        'REVIEW_PENDING', 'APPROVED', 'INCOMPLETE', 'REJECTED', 'FAILED'
    )),
    recommendation_released boolean NOT NULL DEFAULT false,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE soil_measurements (
    id uuid PRIMARY KEY,
    soil_report_id uuid NOT NULL REFERENCES soil_reports(id),
    parameter_code text NOT NULL,
    literal_value text NOT NULL,
    numeric_value numeric(18, 6),
    unit text,
    qualifier text,
    unit_ambiguous boolean NOT NULL DEFAULT false,
    region_bbox jsonb,
    extracted_field_id uuid REFERENCES extracted_fields(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    -- Ambiguous unit must never be silently normalized into numeric_value
    CHECK (NOT unit_ambiguous OR numeric_value IS NULL)
);

CREATE TABLE soil_reviews (
    id uuid PRIMARY KEY,
    soil_report_id uuid NOT NULL REFERENCES soil_reports(id),
    reviewer_account_id uuid NOT NULL REFERENCES accounts(id),
    decision text NOT NULL CHECK (decision IN ('APPROVED', 'INCOMPLETE', 'REJECTED')),
    source_reference text NOT NULL,
    reason text NOT NULL,
    valid_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (valid_until IS NULL OR valid_until > created_at)
);

-- ============================================================================
-- Aggregate 16: Seed Checks, Fields & Evidence
-- ============================================================================
CREATE TABLE seed_checks (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    plot_id uuid REFERENCES plots(id),
    operator_account_id uuid NOT NULL REFERENCES accounts(id),
    media_id uuid REFERENCES media(id),
    lot_number text,
    tag_identifier text,
    state text NOT NULL CHECK (state IN (
        'EXTRACTED', 'LOOKUP_PENDING', 'MATCH_FOUND', 'MISMATCH',
        'NO_RECORD', 'SOURCE_UNAVAILABLE', 'UNREADABLE', 'REVIEW_PENDING'
    )),
    -- Physical genuineness is never claimed by software lookup
    physical_authenticity text NOT NULL DEFAULT 'NOT_ESTABLISHED'
        CHECK (physical_authenticity IN ('NOT_ESTABLISHED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE seed_fields (
    id uuid PRIMARY KEY,
    seed_check_id uuid NOT NULL REFERENCES seed_checks(id),
    field_key text NOT NULL,
    literal_value text NOT NULL,
    confidence numeric(5, 4) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    region_bbox jsonb,
    user_confirmed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE seed_evidence (
    id uuid PRIMARY KEY,
    seed_check_id uuid NOT NULL REFERENCES seed_checks(id),
    source_kind text NOT NULL,
    source_query jsonb NOT NULL DEFAULT '{}'::jsonb,
    result_status text NOT NULL,
    observed_at timestamptz NOT NULL,
    expires_at timestamptz,
    reviewer_account_id uuid REFERENCES accounts(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (expires_at IS NULL OR expires_at > observed_at)
);

-- ============================================================================
-- Aggregate 17: Warehouses, Registrations, Capacity Snapshots & Intake Orders
-- ============================================================================
CREATE TABLE warehouses (
    id uuid PRIMARY KEY,
    organisation_id uuid NOT NULL REFERENCES organisations(id),
    service_zone_id uuid REFERENCES service_zones(id),
    name text NOT NULL,
    supported_commodities text[] NOT NULL DEFAULT ARRAY[]::text[],
    status text NOT NULL CHECK (status IN ('PENDING', 'VERIFIED_ACTIVE', 'SUSPENDED', 'EXPIRED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE registrations (
    id uuid PRIMARY KEY,
    warehouse_id uuid NOT NULL REFERENCES warehouses(id),
    authority text NOT NULL,
    registration_number text NOT NULL,
    scope text NOT NULL,
    valid_from timestamptz NOT NULL,
    valid_until timestamptz NOT NULL,
    evidence_assertion_id uuid REFERENCES assertions(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (valid_from < valid_until),
    UNIQUE (authority, registration_number)
);

CREATE TABLE capacity_snapshots (
    id uuid PRIMARY KEY,
    warehouse_id uuid NOT NULL REFERENCES warehouses(id),
    commodity text NOT NULL,
    available_kg numeric(18, 6) NOT NULL CHECK (available_kg >= 0),
    observed_at timestamptz NOT NULL,
    fresh_until timestamptz NOT NULL,
    source_reference text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (fresh_until > observed_at)
);

CREATE TABLE intake_orders (
    id uuid PRIMARY KEY,
    warehouse_id uuid NOT NULL REFERENCES warehouses(id),
    farmer_account_id uuid NOT NULL REFERENCES accounts(id),
    commodity text NOT NULL,
    declared_quantity_literal text NOT NULL,
    declared_quantity_unit text NOT NULL CHECK (declared_quantity_unit IN ('kg', 'quintal')),
    normalized_declared_kg numeric(18, 6) NOT NULL CHECK (normalized_declared_kg > 0),
    slot_start timestamptz,
    slot_end timestamptz,
    accepted_weight_kg numeric(18, 6) CHECK (accepted_weight_kg IS NULL OR accepted_weight_kg >= 0),
    assay_grade text,
    storage_fee_paise bigint NOT NULL DEFAULT 0 CHECK (storage_fee_paise >= 0),
    state text NOT NULL CHECK (state IN (
        'REQUESTED', 'APPOINTMENT_CONFIRMED', 'ARRIVED', 'ASSAYED',
        'DEPOSIT_ACCEPTED', 'DEPOSIT_REJECTED', 'STORED', 'RELEASED'
    )),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (slot_start IS NULL OR slot_end IS NULL OR slot_start < slot_end)
);

-- ============================================================================
-- Aggregate 18: Deposits, Official Receipts, Official Receipt Keys & Events
-- ============================================================================
CREATE TABLE deposits (
    id uuid PRIMARY KEY,
    intake_order_id uuid NOT NULL UNIQUE REFERENCES intake_orders(id),
    warehouse_id uuid NOT NULL REFERENCES warehouses(id),
    farmer_account_id uuid NOT NULL REFERENCES accounts(id),
    commodity text NOT NULL,
    measured_weight_kg numeric(18, 6) NOT NULL CHECK (measured_weight_kg > 0),
    grade text NOT NULL,
    assay_evidence_id uuid REFERENCES assertions(id),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE official_receipts (
    id uuid PRIMARY KEY,
    deposit_id uuid NOT NULL REFERENCES deposits(id),
    repository_id text NOT NULL,
    receipt_ref text NOT NULL,
    issuer_name text NOT NULL,
    state text NOT NULL CHECK (state IN (
        'RECEIPT_PENDING', 'SOURCE_ISSUED', 'VERIFIED', 'PLEDGED', 'UNPLEDGED', 'INVALID'
    )),
    lien_status text NOT NULL DEFAULT 'NONE',
    verified_source_assertion_id uuid REFERENCES assertions(id),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (repository_id, receipt_ref)
);

-- Buildbook Section 2.1 canonical official_receipt_keys table
CREATE TABLE official_receipt_keys (
    repository_id text NOT NULL,
    receipt_ref text NOT NULL,
    deposit_id uuid NOT NULL REFERENCES deposits(id),
    evidence_id uuid NOT NULL REFERENCES assertions(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (repository_id, receipt_ref)
);

CREATE TABLE receipt_events (
    id uuid PRIMARY KEY,
    official_receipt_id uuid NOT NULL REFERENCES official_receipts(id),
    event_type text NOT NULL,
    from_state text NOT NULL,
    to_state text NOT NULL,
    source_assertion_id uuid NOT NULL REFERENCES assertions(id),
    occurred_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

-- ============================================================================
-- Aggregate 19: Lender Connections, Offers, Referrals & Referral Events
-- ============================================================================
CREATE TABLE lender_connections (
    id uuid PRIMARY KEY,
    organisation_id uuid NOT NULL REFERENCES organisations(id),
    regulated_entity_name text NOT NULL,
    capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
    approval_status text NOT NULL CHECK (approval_status IN ('UNAPPROVED', 'SANDBOX_ONLY', 'APPROVED_LIVE', 'SUSPENDED')),
    approved_by uuid REFERENCES accounts(id),
    approved_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE lender_offers (
    id uuid PRIMARY KEY,
    lender_connection_id uuid NOT NULL REFERENCES lender_connections(id),
    offer_version integer NOT NULL DEFAULT 1 CHECK (offer_version >= 1),
    kfs_hash text NOT NULL,
    apr_bps integer NOT NULL CHECK (apr_bps >= 0),
    max_amount_paise bigint NOT NULL CHECK (max_amount_paise >= 0),
    terms_payload jsonb NOT NULL,
    valid_from timestamptz NOT NULL,
    valid_until timestamptz NOT NULL,
    source_assertion_id uuid REFERENCES assertions(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (valid_from < valid_until),
    UNIQUE (id, offer_version)
);

CREATE TABLE referrals (
    id uuid PRIMARY KEY,
    farmer_account_id uuid NOT NULL REFERENCES accounts(id),
    official_receipt_id uuid NOT NULL REFERENCES official_receipts(id),
    lender_offer_id uuid NOT NULL REFERENCES lender_offers(id),
    offer_version integer NOT NULL CHECK (offer_version >= 1),
    consent_event_id uuid NOT NULL REFERENCES consent_events(id),
    acknowledged_kfs_hash text NOT NULL,
    external_referral_ref text,
    state text NOT NULL CHECK (state IN (
        'DRAFT', 'CONSENTED', 'SUBMISSION_PENDING', 'SUBMITTED', 'DELIVERY_UNKNOWN',
        'PARTNER_REVIEW', 'MORE_INFO', 'SANCTIONED', 'DECLINED', 'WITHDRAWAL_REQUESTED',
        'DISBURSED', 'CLOSED'
    )),
    funds_handled_by_platform boolean NOT NULL DEFAULT false CHECK (funds_handled_by_platform = false),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE referral_events (
    id uuid PRIMARY KEY,
    referral_id uuid NOT NULL REFERENCES referrals(id),
    partner_sequence bigint NOT NULL CHECK (partner_sequence >= 0),
    event_type text NOT NULL,
    partner_status text NOT NULL,
    payload_hash text NOT NULL,
    occurred_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (referral_id, partner_sequence)
);
