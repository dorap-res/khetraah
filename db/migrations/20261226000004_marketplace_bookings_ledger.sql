-- KhetRaah Baseline Migration 04: Families 8-14 (Providers, Crews, Machines, Batches, Bookings, Ledger)

-- Family 8: providers, provider_verifications, rate_cards
CREATE TABLE providers (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  organisation_id uuid NOT NULL REFERENCES organisations (id),
  category text NOT NULL CHECK (category IN ('LABOUR', 'MACHINE', 'WAREHOUSE')),
  service_zone_id uuid REFERENCES service_zones (id),
  status text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'EXPIRED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE provider_verifications (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  provider_id uuid NOT NULL REFERENCES providers (id) ON DELETE CASCADE,
  verifier_account_id uuid REFERENCES accounts (id),
  evidence_media_id uuid REFERENCES media (id),
  status text NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')),
  verified_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rate_cards (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  provider_id uuid NOT NULL REFERENCES providers (id) ON DELETE CASCADE,
  operation text NOT NULL,
  basis text NOT NULL CHECK (basis IN ('acre', 'ha', 'kg', 'quintal', 'worker_day', 'hour', 'job', 'fixed')),
  rate_paise bigint NOT NULL CHECK (rate_paise >= 0),
  minimum_paise bigint CHECK (minimum_paise IS NULL OR minimum_paise >= 0),
  inclusions_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  policy_version text NOT NULL,
  effective_from timestamptz NOT NULL,
  effective_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 9: crews, crew_capacity_slots, labour_allocations
CREATE TABLE crews (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  provider_id uuid NOT NULL REFERENCES providers (id) ON DELETE CASCADE,
  name text NOT NULL,
  max_capacity integer NOT NULL CHECK (max_capacity >= 0),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'EXPIRED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crew_capacity_slots (
  slot_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  crew_id uuid NOT NULL REFERENCES crews (id) ON DELETE CASCADE,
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

-- Family 10: equipment, machine_claims, maintenance
CREATE TABLE equipment (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  provider_id uuid NOT NULL REFERENCES providers (id) ON DELETE CASCADE,
  asset_code text NOT NULL,
  operation text NOT NULL,
  implement text,
  operator_account_id uuid REFERENCES accounts (id),
  service_zone_id uuid REFERENCES service_zones (id),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'MAINTENANCE', 'SUSPENDED', 'RETIRED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 11: route_batches, batch_members, dispatch_allocations
CREATE TABLE route_batches (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  equipment_id uuid NOT NULL REFERENCES equipment (id),
  total_dispatch_fee_paise bigint NOT NULL CHECK (total_dispatch_fee_paise >= 0),
  allocation_mode text NOT NULL DEFAULT 'EQUAL_LARGEST_REMAINDER',
  route_evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL CHECK (status IN ('PROPOSED', 'ACTIVE', 'COMPLETED', 'CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 12: quotes, quote_lines, holds, bookings
CREATE TABLE quotes (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  task_id uuid NOT NULL REFERENCES tasks (id),
  provider_id uuid NOT NULL REFERENCES providers (id),
  revision integer NOT NULL CHECK (revision >= 1),
  state text NOT NULL CHECK (state IN ('DRAFT', 'OFFERED', 'ACCEPTED', 'EXPIRED', 'SUPERSEDED', 'CANCELLED')),
  price_type text NOT NULL CHECK (price_type IN ('FIXED', 'ESTIMATE', 'CAPPED', 'METERED')),
  scope_hash text NOT NULL,
  terms_version text NOT NULL,
  terms_hash text NOT NULL,
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  window_start timestamptz NOT NULL,
  window_end timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (window_start < window_end),
  UNIQUE (task_id, provider_id, revision)
);

CREATE TABLE quote_lines (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  quote_id uuid NOT NULL REFERENCES quotes (id) ON DELETE CASCADE,
  line_order integer NOT NULL CHECK (line_order >= 0),
  kind text NOT NULL CHECK (kind IN ('EQUIPMENT', 'WAGE', 'TRANSPORT', 'SERVICE_FEE', 'TAX', 'EXTRA')),
  label text NOT NULL,
  rate_paise bigint CHECK (rate_paise IS NULL OR rate_paise >= 0),
  quantity numeric(18, 6) CHECK (quantity IS NULL OR quantity >= 0),
  basis text CHECK (basis IS NULL OR basis IN ('acre', 'ha', 'kg', 'quintal', 'worker_day', 'hour', 'job', 'fixed')),
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0)
);

CREATE TABLE bookings (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  task_id uuid NOT NULL REFERENCES tasks (id),
  quote_id uuid NOT NULL REFERENCES quotes (id),
  provider_id uuid NOT NULL REFERENCES providers (id),
  farmer_account_id uuid NOT NULL REFERENCES accounts (id),
  consent_event_id uuid NOT NULL REFERENCES consent_events (id),
  status text NOT NULL CHECK (status IN (
    'QUOTED', 'HELD', 'AWAITING_PROVIDER', 'CONFIRMED', 'EXPIRED', 'DECLINED',
    'REVISION_PENDING', 'IN_SERVICE', 'COMPLETION_PENDING', 'COMPLETED', 'CANCELLED', 'DISPUTED'
  )),
  provider_confirmed boolean NOT NULL DEFAULT false,
  provider_responded_at timestamptz,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE holds (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  booking_id uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  resource_kind text NOT NULL CHECK (resource_kind IN ('MACHINE', 'CREW')),
  state text NOT NULL CHECK (state IN ('HELD', 'CONVERTED', 'RELEASED', 'EXPIRED')),
  expires_at timestamptz NOT NULL,
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Complete Family 9 (labour_allocations references bookings & holds)
CREATE TABLE labour_allocations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  slot_id uuid NOT NULL REFERENCES crew_capacity_slots (slot_id),
  booking_id uuid NOT NULL REFERENCES bookings (id),
  hold_id uuid REFERENCES holds (id),
  worker_count integer NOT NULL CHECK (worker_count > 0),
  state text NOT NULL CHECK (state IN ('HELD', 'ACTIVE', 'RELEASED', 'EXPIRED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz
);

-- Complete Family 10 (machine_claims & maintenance)
CREATE TABLE machine_claims (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  machine_id uuid NOT NULL REFERENCES equipment (id),
  booking_id uuid REFERENCES bookings (id),
  occupied tstzrange NOT NULL,
  state text NOT NULL CHECK (state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE', 'RELEASED', 'EXPIRED')),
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

CREATE TABLE maintenance (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  equipment_id uuid NOT NULL REFERENCES equipment (id),
  claim_id uuid NOT NULL REFERENCES machine_claims (id),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Complete Family 11 (batch_members & dispatch_allocations)
CREATE TABLE batch_members (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  batch_id uuid NOT NULL REFERENCES route_batches (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES tasks (id),
  quote_id uuid REFERENCES quotes (id),
  sequence_order integer NOT NULL CHECK (sequence_order >= 0),
  farmer_opted_in boolean NOT NULL DEFAULT false,
  UNIQUE (batch_id, task_id)
);

CREATE TABLE dispatch_allocations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  batch_id uuid NOT NULL REFERENCES route_batches (id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES batch_members (id) ON DELETE CASCADE,
  allocated_paise bigint NOT NULL CHECK (allocated_paise >= 0),
  weight numeric(18, 6) NOT NULL DEFAULT 1 CHECK (weight > 0)
);

-- Family 13: job_events, attendance, meter_readings, completion_reviews
CREATE TABLE job_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  booking_id uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  event_type text NOT NULL,
  actor_account_id uuid NOT NULL REFERENCES accounts (id),
  job_code text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE attendance (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  booking_id uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  agreed_worker_count integer NOT NULL CHECK (agreed_worker_count > 0),
  actual_worker_count integer NOT NULL CHECK (actual_worker_count >= 0),
  farmer_confirmed boolean NOT NULL DEFAULT false,
  provider_confirmed boolean NOT NULL DEFAULT false,
  evidence_media_id uuid REFERENCES media (id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE meter_readings (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  booking_id uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  actual_quantity numeric(18, 6) NOT NULL CHECK (actual_quantity >= 0),
  unit text NOT NULL,
  evidence_media_id uuid REFERENCES media (id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE completion_reviews (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  booking_id uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  farmer_acknowledged boolean NOT NULL DEFAULT false,
  provider_acknowledged boolean NOT NULL DEFAULT false,
  variance_paise bigint NOT NULL DEFAULT 0,
  dispute_state text NOT NULL DEFAULT 'NONE' CHECK (dispute_state IN ('NONE', 'PENDING_REVIEW', 'DISPUTED', 'RESOLVED')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Family 14: invoices, payment_intents, payment_events, journal_entries, journal_lines, settlements
CREATE TABLE invoices (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  booking_id uuid NOT NULL REFERENCES bookings (id),
  quote_id uuid NOT NULL REFERENCES quotes (id),
  subtotal_paise bigint NOT NULL CHECK (subtotal_paise >= 0),
  variance_paise bigint NOT NULL DEFAULT 0,
  tax_paise bigint NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status text NOT NULL CHECK (status IN ('DRAFT', 'ISSUED', 'PAID', 'VOID', 'DISPUTED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_intents (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  invoice_id uuid NOT NULL REFERENCES invoices (id),
  psp_provider text NOT NULL,
  external_ref text UNIQUE,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status text NOT NULL CHECK (status IN ('CREATED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUND_PENDING', 'REFUNDED', 'REFUND_FAILED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  payment_intent_id uuid NOT NULL REFERENCES payment_intents (id),
  psp_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  raw_payload_hash text NOT NULL,
  occurred_at timestamptz NOT NULL
);

CREATE TABLE journal_entries (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  reference_type text NOT NULL,
  reference_id uuid NOT NULL,
  reverses_entry_id uuid REFERENCES journal_entries (id),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  posted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE journal_lines (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  journal_entry_id uuid NOT NULL REFERENCES journal_entries (id) ON DELETE CASCADE,
  account_code text NOT NULL,
  debit_paise bigint NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise bigint NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  CHECK ((debit_paise > 0 AND credit_paise = 0) OR (credit_paise > 0 AND debit_paise = 0))
);
CREATE INDEX idx_journal_lines_entry ON journal_lines (journal_entry_id);

-- Deferred double-entry balance trigger: every journal entry must balance (sum(debit) = sum(credit)) with >= 2 lines.
CREATE OR REPLACE FUNCTION enforce_double_entry_balance() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_entry_id uuid;
  v_debit bigint;
  v_credit bigint;
  v_count bigint;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    v_entry_id := NEW.id;
  ELSE
    v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  END IF;

  -- If parent entry was deleted, skip check.
  IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE id = v_entry_id) THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(debit_paise), 0), COALESCE(SUM(credit_paise), 0), COUNT(*)
    INTO v_debit, v_credit, v_count
    FROM journal_lines
   WHERE journal_entry_id = v_entry_id;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'double-entry violation for journal_entry %: requires at least 2 lines, found %', v_entry_id, v_count
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_debit <> v_credit THEN
    RAISE EXCEPTION 'double-entry balance violation for journal_entry %: debit_paise (%) <> credit_paise (%)', v_entry_id, v_debit, v_credit
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_journal_entries_balanced
  AFTER INSERT OR UPDATE ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION enforce_double_entry_balance();

CREATE CONSTRAINT TRIGGER trg_journal_lines_balanced
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION enforce_double_entry_balance();

CREATE TABLE settlements (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  invoice_id uuid NOT NULL REFERENCES invoices (id),
  journal_entry_id uuid NOT NULL REFERENCES journal_entries (id),
  method text NOT NULL CHECK (method IN ('PSP', 'CASH')),
  farmer_confirmed boolean NOT NULL DEFAULT false,
  provider_confirmed boolean NOT NULL DEFAULT false,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  settled_at timestamptz
);
