-- KhetRaah Baseline Migration 02: Families 1-3 (Identity, Organisations, Consent)

-- Family 1: accounts, identities, otp_challenges, sessions
CREATE TABLE accounts (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  locale text NOT NULL DEFAULT 'mr-IN',
  voice_enabled boolean NOT NULL DEFAULT true,
  encrypted_contact bytea,
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_accounts_tenant ON accounts (tenant_id);

CREATE TABLE identities (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('PWA', 'TELEGRAM', 'WHATSAPP', 'ARATTAI', 'PHONE_OTP')),
  external_subject_hash text NOT NULL,
  verified_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_identities_active_channel_subject
  ON identities (channel, external_subject_hash)
  WHERE revoked_at IS NULL;

CREATE TABLE otp_challenges (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid REFERENCES accounts (id) ON DELETE CASCADE,
  contact_hash text NOT NULL,
  purpose text NOT NULL,
  otp_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  step_up_verified_at timestamptz,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 2: organisations, memberships, provider_profiles
CREATE TABLE organisations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  org_type text NOT NULL CHECK (org_type IN ('FPO', 'CHC', 'FLEET_OWNER', 'LABOUR_CREW', 'WAREHOUSE', 'LENDER', 'OPS')),
  territory_code text NOT NULL,
  status text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'EXPIRED')),
  row_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  organisation_id uuid NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  role text NOT NULL,
  scope_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, account_id, role)
);

CREATE TABLE provider_profiles (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  organisation_id uuid NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  service_category text NOT NULL CHECK (service_category IN ('LABOUR', 'MACHINE', 'WAREHOUSE', 'SOIL_LAB')),
  verification_status text NOT NULL CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'SUSPENDED', 'EXPIRED')),
  verified_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Family 3: consent_events, delegations, data_rights
CREATE TABLE consent_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  subject_account_id uuid NOT NULL REFERENCES accounts (id),
  actor_account_id uuid NOT NULL REFERENCES accounts (id),
  purpose text NOT NULL,
  recipient_ref text NOT NULL,
  field_scope text[] NOT NULL,
  scope_hash text NOT NULL,
  policy_version text NOT NULL,
  locale text NOT NULL,
  event_kind text NOT NULL CHECK (event_kind IN ('GRANTED', 'WITHDRAWN')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  trace_id text NOT NULL
);
CREATE INDEX idx_consent_events_subject ON consent_events (tenant_id, subject_account_id, purpose);

CREATE TABLE delegations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  farmer_account_id uuid NOT NULL REFERENCES accounts (id),
  delegate_account_id uuid NOT NULL REFERENCES accounts (id),
  organisation_id uuid REFERENCES organisations (id),
  allowed_actions text[] NOT NULL,
  task_scope uuid,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (farmer_account_id <> delegate_account_id)
);

CREATE TABLE data_rights (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts (id),
  request_type text NOT NULL CHECK (request_type IN ('EXPORT', 'CORRECTION', 'DELETION', 'WITHDRAWAL', 'GRIEVANCE')),
  status text NOT NULL CHECK (status IN ('OPEN', 'IN_REVIEW', 'LEGAL_HOLD', 'FULFILLED', 'REJECTED')),
  legal_hold_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
