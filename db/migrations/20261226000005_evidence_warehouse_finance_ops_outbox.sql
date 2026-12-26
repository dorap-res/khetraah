-- KhetRaah Baseline Migration 05: Families 15-22 (Soil, Seed, Warehouse, Receipts, Finance, Cases, Knowledge, Outbox)

-- Family 15: soil_reports, soil_measurements, soil_reviews
CREATE TABLE soil_reports (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  plot_id uuid NOT NULL REFERENCES plots (id),
  media_id uuid NOT NULL REFERENCES media (id),
  crop_declared text,
  lab_name text,
  sample_date date,
  state text NOT NULL CHECK (state IN (
    'UPLOADED', 'SCANNED', 'EXTRACTED', 'FAILED',
    'NEEDS_CORRECTION', 'REVIEW_PENDING', 'APPROVED', 'INCOMPLETE', 'REJECTED'
  )),
  dose_released boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE soil_measurements (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  report_id uuid NOT NULL REFERENCES soil_reports (id) ON DELETE CASCADE,
  parameter_key text NOT NULL,
  literal text NOT NULL,
  numeric_value numeric(18, 6),
  unit text,
  qualifier text,
  region_json jsonb,
  provenance text NOT NULL CHECK (provenance IN ('USER_TEXT', 'ASR', 'OCR', 'SOURCE', 'USER_CONFIRMED')),
  supersedes_id uuid REFERENCES soil_measurements (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE soil_reviews (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  report_id uuid NOT NULL REFERENCES soil_reports (id) ON DELETE CASCADE,
  reviewer_account_id uuid NOT NULL REFERENCES accounts (id),
  decision text NOT NULL CHECK (decision IN ('APPROVED', 'INCOMPLETE', 'REJECTED', 'NEEDS_CORRECTION')),
  reason text NOT NULL,
  credential_expires_at timestamptz NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);

-- Family 16: seed_checks, seed_fields, seed_evidence
CREATE TABLE seed_checks (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id),
  media_id uuid REFERENCES media (id),
  lot_label text NOT NULL,
  declared_germination_percent smallint CHECK (declared_germination_percent BETWEEN 0 AND 100),
  status text NOT NULL CHECK (status IN (
    'EXTRACTED', 'LOOKUP_PENDING', 'MATCH_FOUND', 'MISMATCH',
    'NO_RECORD_IN_SOURCE', 'SOURCE_UNAVAILABLE', 'UNREADABLE', 'REVIEW_PENDING'
  )),
  physical_authenticity text NOT NULL DEFAULT 'NOT_ESTABLISHED' CHECK (physical_authenticity = 'NOT_ESTABLISHED'),
  source_queried_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seed_fields (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  seed_check_id uuid NOT NULL REFERENCES seed_checks (id) ON DELETE CASCADE,
  field_key text NOT NULL,
  literal text NOT NULL,
  normalized_value text,
  confidence numeric(5, 4),
  confirmed boolean NOT NULL DEFAULT false
);

CREATE TABLE seed_evidence (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  seed_check_id uuid NOT NULL REFERENCES seed_checks (id) ON DELETE CASCADE,
  assertion_id uuid REFERENCES assertions (id),
  source_name text NOT NULL,
  source_status text NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now()
);

-- Family 17: warehouses, warehouse_registrations, capacity_snapshots, intake_orders
CREATE TABLE warehouses (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  organisation_id uuid NOT NULL REFERENCES organisations (id),
  name text NOT NULL,
  village_code text REFERENCES villages (code),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'EXPIRED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE warehouse_registrations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses (id) ON DELETE CASCADE,
  authority text NOT NULL,
  registration_number text NOT NULL,
  scope_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  verified_at timestamptz,
  expires_at timestamptz,
  UNIQUE (authority, registration_number)
);

CREATE TABLE capacity_snapshots (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses (id) ON DELETE CASCADE,
  commodity text NOT NULL,
  available_kg numeric(18, 6) NOT NULL CHECK (available_kg >= 0),
  observed_at timestamptz NOT NULL,
  stale_after timestamptz NOT NULL
);

CREATE TABLE intake_orders (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses (id),
  farmer_account_id uuid NOT NULL REFERENCES accounts (id),
  commodity text NOT NULL,
  declared_value numeric(18, 6) NOT NULL CHECK (declared_value > 0),
  declared_unit text NOT NULL CHECK (declared_unit IN ('kg', 'quintal')),
  normalized_kg numeric(18, 6) NOT NULL CHECK (normalized_kg > 0),
  state text NOT NULL CHECK (state IN (
    'REQUESTED', 'APPOINTMENT_CONFIRMED', 'ARRIVED', 'ASSAYED',
    'DEPOSIT_ACCEPTED', 'DEPOSIT_REJECTED', 'STORED', 'RELEASED'
  )),
  appointment_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 18: deposits, official_receipts, official_receipt_keys, receipt_events
CREATE TABLE deposits (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  intake_order_id uuid NOT NULL REFERENCES intake_orders (id),
  measured_kg numeric(18, 6) NOT NULL CHECK (measured_kg > 0),
  grade text,
  accepted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE official_receipts (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  deposit_id uuid NOT NULL REFERENCES deposits (id),
  repository_id text NOT NULL,
  receipt_ref text NOT NULL,
  status text NOT NULL CHECK (status IN ('RECEIPT_PENDING', 'SOURCE_ISSUED', 'VERIFIED', 'PLEDGED', 'UNPLEDGED', 'INVALID')),
  verified_assertion_id uuid REFERENCES assertions (id),
  verified_at timestamptz,
  UNIQUE (repository_id, receipt_ref)
);

CREATE TABLE official_receipt_keys (
  repository_id text NOT NULL,
  receipt_ref text NOT NULL,
  deposit_id uuid NOT NULL REFERENCES deposits (id),
  evidence_id uuid NOT NULL REFERENCES assertions (id),
  PRIMARY KEY (repository_id, receipt_ref)
);

CREATE TABLE receipt_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  receipt_id uuid NOT NULL REFERENCES official_receipts (id) ON DELETE CASCADE,
  event_type text NOT NULL,
  source_assertion_id uuid REFERENCES assertions (id),
  occurred_at timestamptz NOT NULL DEFAULT now()
);

-- Family 19: lender_connections, lender_offers, referrals, referral_events
CREATE TABLE lender_connections (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  organisation_id uuid NOT NULL REFERENCES organisations (id),
  regulated_entity_ref text NOT NULL UNIQUE,
  approved boolean NOT NULL DEFAULT false,
  capabilities_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved_until timestamptz
);

CREATE TABLE lender_offers (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  lender_connection_id uuid NOT NULL REFERENCES lender_connections (id),
  receipt_id uuid NOT NULL REFERENCES official_receipts (id),
  offer_version integer NOT NULL CHECK (offer_version >= 1),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  tenor_days integer NOT NULL CHECK (tenor_days > 0),
  apr_bps integer NOT NULL CHECK (apr_bps >= 0),
  kfs_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE referrals (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id),
  offer_id uuid NOT NULL REFERENCES lender_offers (id),
  receipt_id uuid NOT NULL REFERENCES official_receipts (id),
  consent_event_id uuid NOT NULL REFERENCES consent_events (id),
  external_ref text UNIQUE,
  status text NOT NULL CHECK (status IN (
    'DRAFT', 'CONSENTED', 'SUBMISSION_PENDING', 'SUBMITTED', 'DELIVERY_UNKNOWN',
    'PARTNER_REVIEW', 'MORE_INFO', 'SANCTIONED', 'DECLINED', 'WITHDRAWAL_REQUESTED',
    'DISBURSED', 'CLOSED'
  )),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE referral_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  referral_id uuid NOT NULL REFERENCES referrals (id) ON DELETE CASCADE,
  partner_sequence bigint,
  status text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

-- Family 20: cases, case_assignments, disputes, case_notes
CREATE TABLE cases (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id),
  booking_id uuid REFERENCES bookings (id),
  severity text NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status text NOT NULL CHECK (status IN ('OPEN', 'ASSIGNED', 'REVIEW', 'WAITING_PARTY', 'RESOLVED', 'APPEALED', 'CLOSED')),
  sla_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE case_assignments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  assignee_account_id uuid NOT NULL REFERENCES accounts (id),
  reason text NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE disputes (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  booking_id uuid REFERENCES bookings (id),
  reason text NOT NULL,
  decision text,
  appeal_state text NOT NULL DEFAULT 'NONE' CHECK (appeal_state IN ('NONE', 'APPEALED', 'UPHELD', 'OVERTURNED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE case_notes (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  author_account_id uuid NOT NULL REFERENCES accounts (id),
  visibility text NOT NULL CHECK (visibility IN ('INTERNAL', 'PARTY_VISIBLE')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 21: sources, knowledge_documents, knowledge_chunks (pgvector)
CREATE TABLE sources (
  id uuid PRIMARY KEY,
  publisher text NOT NULL,
  url text NOT NULL,
  license text NOT NULL,
  scope_crop text,
  scope_region text,
  language text NOT NULL,
  status text NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REVOKED', 'EXPIRED')),
  approved_by uuid REFERENCES accounts (id),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz
);

CREATE TABLE knowledge_documents (
  id uuid PRIMARY KEY,
  source_id uuid NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
  version text NOT NULL,
  checksum text NOT NULL,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, version)
);

CREATE TABLE knowledge_chunks (
  id uuid PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES knowledge_documents (id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  content text NOT NULL,
  provenance_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  embedding vector(1024),
  UNIQUE (document_id, chunk_index)
);
CREATE INDEX idx_knowledge_chunks_embedding ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

-- Family 22: outbox, notifications, deliveries, audit_events
CREATE TABLE outbox (
  event_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  aggregate_version bigint NOT NULL,
  event_type text NOT NULL,
  trace_id text NOT NULL,
  correlation_id text NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX idx_outbox_unpublished ON outbox (occurred_at) WHERE published_at IS NULL;

CREATE TABLE notifications (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id),
  channel text NOT NULL,
  template_key text NOT NULL,
  locale text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE deliveries (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  notification_id uuid NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  provider_message_id text,
  status text NOT NULL CHECK (status IN ('QUEUED', 'SENT', 'DELIVERED', 'FAILED')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  actor_account_id uuid REFERENCES accounts (id),
  actor_kind text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  reason text,
  trace_id text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_events_tenant_time ON audit_events (tenant_id, occurred_at DESC);
