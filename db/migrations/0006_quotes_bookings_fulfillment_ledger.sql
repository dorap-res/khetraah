-- Migration 0006: Aggregates 12, 13, 14
-- 12. quotes; quote_lines; holds; bookings
-- 13. job_events; attendance; meter; completion_reviews
-- 14. invoices; payment_intents; payment_events; journal_entries; journal_lines; settlements

-- ============================================================================
-- Aggregate 12: Quotes, Quote Lines, Holds & Bookings
-- ============================================================================
CREATE TABLE quotes (
    id uuid PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES tasks(id),
    provider_id uuid NOT NULL REFERENCES providers(id),
    rate_card_id uuid REFERENCES rate_cards(id),
    revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
    state text NOT NULL CHECK (state IN ('OFFERED', 'HELD', 'ACCEPTED', 'EXPIRED', 'SUPERSEDED', 'DECLINED')),
    price_type text NOT NULL CHECK (price_type IN ('FIXED', 'ESTIMATE')),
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
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (window_start < window_end),
    CHECK (expires_at > created_at),
    UNIQUE (id, revision)
);

CREATE TABLE quote_lines (
    id uuid PRIMARY KEY,
    quote_id uuid NOT NULL REFERENCES quotes(id),
    line_index integer NOT NULL CHECK (line_index >= 0),
    kind text NOT NULL,
    label text NOT NULL,
    rate_paise bigint CHECK (rate_paise IS NULL OR rate_paise >= 0),
    quantity numeric(18, 6) CHECK (quantity IS NULL OR quantity >= 0),
    basis text CHECK (basis IS NULL OR basis IN ('worker_day', 'hour', 'acre', 'job', 'fixed')),
    amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
    tax_rule_version text,
    included boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (quote_id, line_index)
);

CREATE TABLE holds (
    id uuid PRIMARY KEY,
    quote_id uuid NOT NULL REFERENCES quotes(id),
    machine_claim_id uuid REFERENCES machine_claims(id),
    labour_allocation_id uuid REFERENCES labour_allocations(id),
    state text NOT NULL CHECK (state IN ('ACTIVE', 'CONVERTED', 'RELEASED', 'EXPIRED')),
    expires_at timestamptz NOT NULL,
    released_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (expires_at > created_at)
);

CREATE TABLE bookings (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    task_id uuid NOT NULL REFERENCES tasks(id),
    quote_id uuid NOT NULL REFERENCES quotes(id),
    quote_revision integer NOT NULL CHECK (quote_revision >= 1),
    hold_id uuid REFERENCES holds(id),
    farmer_account_id uuid NOT NULL REFERENCES accounts(id),
    provider_id uuid NOT NULL REFERENCES providers(id),
    consent_event_id uuid NOT NULL REFERENCES consent_events(id),
    state text NOT NULL CHECK (state IN (
        'QUOTED', 'HELD', 'AWAIT_PROVIDER', 'CONFIRMED', 'EXPIRED', 'DECLINED',
        'REVISION_PENDING', 'IN_SERVICE', 'COMPLETION_PENDING', 'COMPLETED',
        'CANCELLED', 'DISPUTED'
    )),
    scheduled_start timestamptz NOT NULL,
    scheduled_end timestamptz NOT NULL,
    accepted_total_paise bigint NOT NULL CHECK (accepted_total_paise >= 0),
    provider_responded_at timestamptz,
    hold_expires_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (scheduled_start < scheduled_end)
);

-- ============================================================================
-- Aggregate 13: Job Events, Attendance, Meter & Completion Reviews
-- ============================================================================
CREATE TABLE job_events (
    id uuid PRIMARY KEY,
    booking_id uuid NOT NULL REFERENCES bookings(id),
    actor_account_id uuid NOT NULL REFERENCES accounts(id),
    party_role text NOT NULL CHECK (party_role IN ('FARMER', 'PROVIDER', 'OPERATOR', 'OPS')),
    event_code text NOT NULL,
    job_verification_code text,
    evidence_media_id uuid REFERENCES media(id),
    notes text,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE attendance (
    id uuid PRIMARY KEY,
    booking_id uuid NOT NULL REFERENCES bookings(id),
    expected_workers integer NOT NULL CHECK (expected_workers >= 0),
    arrived_workers integer NOT NULL CHECK (arrived_workers >= 0),
    shift_start timestamptz NOT NULL,
    shift_end timestamptz,
    recorded_by uuid NOT NULL REFERENCES accounts(id),
    farmer_acknowledged boolean NOT NULL DEFAULT false,
    provider_acknowledged boolean NOT NULL DEFAULT false,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (shift_end IS NULL OR shift_start < shift_end)
);

CREATE TABLE meter (
    id uuid PRIMARY KEY,
    booking_id uuid NOT NULL REFERENCES bookings(id),
    actual_quantity numeric(18, 6) NOT NULL CHECK (actual_quantity >= 0),
    unit text NOT NULL CHECK (unit IN ('hour', 'acre', 'job')),
    started_at timestamptz NOT NULL,
    ended_at timestamptz NOT NULL,
    evidence_media_id uuid REFERENCES media(id),
    recorded_by uuid NOT NULL REFERENCES accounts(id),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (started_at < ended_at)
);

CREATE TABLE completion_reviews (
    id uuid PRIMARY KEY,
    booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id),
    quoted_total_paise bigint NOT NULL CHECK (quoted_total_paise >= 0),
    proposed_actual_paise bigint NOT NULL CHECK (proposed_actual_paise >= 0),
    variance_paise bigint NOT NULL,
    farmer_decision text NOT NULL DEFAULT 'PENDING' CHECK (farmer_decision IN ('PENDING', 'ACKNOWLEDGED', 'DISPUTED')),
    provider_decision text NOT NULL DEFAULT 'PENDING' CHECK (provider_decision IN ('PENDING', 'ACKNOWLEDGED', 'DISPUTED')),
    dispute_id uuid,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

-- ============================================================================
-- Aggregate 14: Invoices, Payment Intents, Payment Events, Journal & Settlements
-- ============================================================================
CREATE TABLE invoices (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    booking_id uuid NOT NULL REFERENCES bookings(id),
    farmer_account_id uuid NOT NULL REFERENCES accounts(id),
    provider_id uuid NOT NULL REFERENCES providers(id),
    currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
    subtotal_paise bigint NOT NULL CHECK (subtotal_paise >= 0),
    variance_paise bigint NOT NULL DEFAULT 0,
    tax_paise bigint NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    total_paise bigint NOT NULL CHECK (total_paise >= 0),
    status text NOT NULL CHECK (status IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'REFUNDED', 'VOID')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE payment_intents (
    id uuid PRIMARY KEY,
    invoice_id uuid NOT NULL REFERENCES invoices(id),
    method text NOT NULL CHECK (method IN ('PSP_CHECKOUT', 'CASH_ACK')),
    psp_provider text,
    merchant_ref text,
    amount_paise bigint NOT NULL CHECK (amount_paise > 0),
    currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
    state text NOT NULL CHECK (state IN ('CREATED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUND_PENDING', 'REFUNDED', 'REFUND_FAILED')),
    farmer_cash_ack boolean NOT NULL DEFAULT false,
    provider_cash_ack boolean NOT NULL DEFAULT false,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE payment_events (
    id uuid PRIMARY KEY,
    payment_intent_id uuid NOT NULL REFERENCES payment_intents(id),
    psp_provider text NOT NULL,
    psp_event_id text NOT NULL,
    event_type text NOT NULL,
    amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
    signature_verified boolean NOT NULL DEFAULT false,
    raw_payload_hash text NOT NULL,
    occurred_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (psp_provider, psp_event_id)
);

CREATE TABLE journal_entries (
    id uuid PRIMARY KEY,
    payment_event_id uuid UNIQUE REFERENCES payment_events(id),
    invoice_id uuid REFERENCES invoices(id),
    reversal_of_entry_id uuid REFERENCES journal_entries(id),
    description text NOT NULL,
    posted_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE journal_lines (
    id uuid PRIMARY KEY,
    journal_entry_id uuid NOT NULL REFERENCES journal_entries(id),
    account_code text NOT NULL,
    debit_paise bigint NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
    credit_paise bigint NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((debit_paise > 0 AND credit_paise = 0) OR (credit_paise > 0 AND debit_paise = 0))
);

-- Enforce balanced double-entry journal at commit time (sum(debit_paise) = sum(credit_paise))
CREATE OR REPLACE FUNCTION verify_balanced_journal_entry()
RETURNS trigger AS $$
DECLARE
    total_debit bigint;
    total_credit bigint;
BEGIN
    SELECT COALESCE(SUM(debit_paise), 0), COALESCE(SUM(credit_paise), 0)
    INTO total_debit, total_credit
    FROM journal_lines
    WHERE journal_entry_id = COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);

    IF total_debit <> total_credit THEN
        RAISE EXCEPTION 'Unbalanced journal entry %: debit=% credit=%',
            COALESCE(NEW.journal_entry_id, OLD.journal_entry_id), total_debit, total_credit
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_journal_lines_balanced
    AFTER INSERT OR UPDATE OR DELETE ON journal_lines
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    EXECUTE FUNCTION verify_balanced_journal_entry();

CREATE TABLE settlements (
    id uuid PRIMARY KEY,
    provider_id uuid NOT NULL REFERENCES providers(id),
    invoice_id uuid NOT NULL REFERENCES invoices(id),
    journal_entry_id uuid REFERENCES journal_entries(id),
    amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
    mode text NOT NULL CHECK (mode IN ('PSP_SETTLEMENT', 'CASH_DIRECT')),
    status text NOT NULL CHECK (status IN ('PENDING', 'SETTLED', 'FAILED', 'REVERSED')),
    settled_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);
