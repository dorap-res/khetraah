-- Migration 0002: Aggregates 1, 2, 3
-- 1. accounts; identities; otp_challenges; sessions
-- 2. organisations; memberships; provider_profiles
-- 3. consent_events; delegations; data_rights

-- ============================================================================
-- Aggregate 1: Identity & Sessions
-- ============================================================================
CREATE TABLE accounts (
    id uuid PRIMARY KEY,
    status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED', 'DELETION_REQUESTED', 'CLOSED')),
    locale text NOT NULL DEFAULT 'mr-IN',
    timezone text NOT NULL DEFAULT 'Asia/Kolkata',
    display_name text,
    encrypted_contact bytea,
    contact_hash text,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid,
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE identities (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts(id),
    channel text NOT NULL CHECK (channel IN ('PWA', 'PHONE_OTP', 'TELEGRAM', 'WHATSAPP', 'ARATTAI', 'OAUTH')),
    external_subject_hash text NOT NULL,
    verified_at timestamptz,
    revoked_at timestamptz,
    verification_method text NOT NULL,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid,
    trace_id text NOT NULL DEFAULT ''
);

-- Unique active channel + external subject hash (no inferred phone merge)
CREATE UNIQUE INDEX uq_identities_active_channel_subject
    ON identities (channel, external_subject_hash)
    WHERE revoked_at IS NULL;

CREATE TABLE otp_challenges (
    id uuid PRIMARY KEY,
    account_id uuid REFERENCES accounts(id),
    channel text NOT NULL CHECK (channel IN ('SMS', 'VOICE', 'TELEGRAM', 'PWA_LINK')),
    contact_hash text NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('LOGIN', 'LINK_IDENTITY', 'STEP_UP', 'CONSENT_CONFIRM')),
    code_hash text NOT NULL,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (expires_at > created_at),
    CHECK (attempts <= max_attempts)
);

CREATE TABLE sessions (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts(id),
    token_hash text NOT NULL UNIQUE,
    auth_level text NOT NULL CHECK (auth_level IN ('STANDARD', 'STEP_UP')),
    step_up_expires_at timestamptz,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    csrf_secret_hash text NOT NULL,
    user_agent_hash text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (expires_at > created_at)
);

-- ============================================================================
-- Aggregate 2: Organisations, Memberships & Provider Profiles
-- ============================================================================
CREATE TABLE organisations (
    id uuid PRIMARY KEY,
    org_type text NOT NULL CHECK (org_type IN ('FPO', 'CHC', 'LABOUR_AGENCY', 'WAREHOUSE_OPERATOR', 'REGULATED_LENDER', 'REVIEW_BODY', 'PLATFORM_OPS')),
    legal_name text NOT NULL,
    territory_code text NOT NULL,
    status text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE memberships (
    id uuid PRIMARY KEY,
    organisation_id uuid NOT NULL REFERENCES organisations(id),
    account_id uuid NOT NULL REFERENCES accounts(id),
    role text NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'DISPATCHER', 'OPERATOR', 'REVIEWER', 'FIELD_AGENT', 'AUDITOR')),
    scope jsonb NOT NULL DEFAULT '{}'::jsonb,
    granted_by uuid NOT NULL REFERENCES accounts(id),
    approved_by uuid REFERENCES accounts(id),
    expires_at timestamptz,
    revoked_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    -- Enforce no self-approved privileged membership
    CHECK (approved_by IS NULL OR approved_by <> account_id),
    CHECK (expires_at IS NULL OR expires_at > created_at)
);

CREATE UNIQUE INDEX uq_memberships_active_org_account_role
    ON memberships (organisation_id, account_id, role)
    WHERE revoked_at IS NULL;

CREATE TABLE provider_profiles (
    id uuid PRIMARY KEY,
    organisation_id uuid NOT NULL REFERENCES organisations(id),
    service_category text NOT NULL CHECK (service_category IN ('LABOUR', 'MACHINE', 'WAREHOUSE', 'SOIL_LAB', 'SEED_REGISTRY', 'FINANCE')),
    service_status text NOT NULL CHECK (service_status IN ('DRAFT', 'PENDING_VERIFICATION', 'VERIFIED_ACTIVE', 'SUSPENDED', 'EXPIRED', 'REVOKED')),
    verified_at timestamptz,
    verification_expires_at timestamptz,
    verified_by uuid REFERENCES accounts(id),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (verification_expires_at IS NULL OR verified_at IS NULL OR verification_expires_at > verified_at)
);

-- ============================================================================
-- Aggregate 3: Consent Events, Delegations & Data Rights
-- ============================================================================
CREATE TABLE consent_events (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    subject_account_id uuid NOT NULL REFERENCES accounts(id),
    actor_account_id uuid NOT NULL REFERENCES accounts(id),
    event_kind text NOT NULL CHECK (event_kind IN ('GRANTED', 'WITHDRAWN', 'EXPIRED')),
    purpose text NOT NULL,
    recipient_ref text NOT NULL,
    field_list text[] NOT NULL DEFAULT ARRAY[]::text[],
    scope_hash text NOT NULL,
    policy_version text NOT NULL,
    locale text NOT NULL DEFAULT 'mr-IN',
    issued_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz,
    withdrawn_at timestamptz,
    prior_consent_id uuid REFERENCES consent_events(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (expires_at IS NULL OR expires_at > issued_at)
);

CREATE INDEX idx_consent_events_subject_purpose ON consent_events (subject_account_id, purpose, issued_at DESC);

CREATE TABLE delegations (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES organisations(id),
    farmer_account_id uuid NOT NULL REFERENCES accounts(id),
    delegate_account_id uuid NOT NULL REFERENCES accounts(id),
    assistance_scope text[] NOT NULL,
    consent_event_id uuid NOT NULL REFERENCES consent_events(id),
    valid_from timestamptz NOT NULL,
    valid_until timestamptz NOT NULL,
    revoked_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT '',
    CHECK (farmer_account_id <> delegate_account_id),
    CHECK (valid_from < valid_until)
);

CREATE TABLE data_rights (
    id uuid PRIMARY KEY,
    subject_account_id uuid NOT NULL REFERENCES accounts(id),
    request_type text NOT NULL CHECK (request_type IN ('ACCESS_EXPORT', 'CORRECTION', 'ERASURE', 'CONSENT_AUDIT', 'GRIEVANCE')),
    status text NOT NULL CHECK (status IN ('OPEN', 'IN_REVIEW', 'LEGAL_HOLD', 'FULFILLED', 'DENIED', 'CLOSED')),
    legal_hold_reason text,
    resolution_summary text,
    assigned_to uuid REFERENCES accounts(id),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);
