-- Migration 0004: Aggregates 6 & 7
-- 6. conversations; messages; inbox_events; inbound_events; jobs; request_idempotency
-- 7. media; extracted_fields; assertions

-- ============================================================================
-- Aggregate 6: Conversations, Messages, Inbox/Inbound Events, Jobs, Idempotency
-- ============================================================================
CREATE TABLE conversations (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    account_id uuid NOT NULL REFERENCES accounts(id),
    plan_id uuid REFERENCES work_plans(id),
    channel text NOT NULL CHECK (channel IN ('PWA', 'TELEGRAM', 'WHATSAPP', 'ARATTAI')),
    locale text NOT NULL DEFAULT 'mr-IN',
    status text NOT NULL CHECK (status IN ('OPEN', 'ARCHIVED', 'CLOSED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE messages (
    id uuid PRIMARY KEY,
    conversation_id uuid NOT NULL REFERENCES conversations(id),
    account_id uuid NOT NULL REFERENCES accounts(id),
    direction text NOT NULL CHECK (direction IN ('INBOUND', 'OUTBOUND')),
    kind text NOT NULL CHECK (kind IN ('TEXT', 'VOICE', 'IMAGE', 'DOCUMENT', 'SYSTEM_CARD')),
    client_event_id text,
    sanitized_body text,
    attachment_media_id uuid,
    locale text NOT NULL DEFAULT 'mr-IN',
    retention_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX uq_messages_conv_client_event
    ON messages (conversation_id, client_event_id)
    WHERE client_event_id IS NOT NULL;

CREATE TABLE inbox_events (
    id uuid PRIMARY KEY,
    channel text NOT NULL,
    external_event_id text NOT NULL,
    payload_hash text NOT NULL,
    sanitized_payload_ref text,
    status text NOT NULL CHECK (status IN ('RECEIVED', 'PROCESSING', 'PROCESSED', 'QUARANTINED', 'FAILED')),
    quarantine_reason text,
    received_at timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz,
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (channel, external_event_id)
);

-- Buildbook Section 2.1 canonical inbound_events table
CREATE TABLE inbound_events (
    id uuid PRIMARY KEY,
    provider text NOT NULL,
    external_id text NOT NULL,
    payload_hash text NOT NULL,
    status text NOT NULL CHECK (status IN ('RECEIVED', 'PROCESSED', 'QUARANTINED', 'DUPLICATE', 'FAILED')),
    received_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (provider, external_id)
);

CREATE TABLE jobs (
    id uuid PRIMARY KEY,
    queue_name text NOT NULL,
    job_type text NOT NULL,
    account_id uuid REFERENCES accounts(id),
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL CHECK (status IN ('QUEUED', 'LEASED', 'COMPLETED', 'RETRY_WAIT', 'DEAD_LETTER')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
    available_at timestamptz NOT NULL DEFAULT now(),
    leased_by text,
    lease_expires_at timestamptz,
    last_error text,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (attempts <= max_attempts)
);

CREATE INDEX idx_jobs_ready_lease ON jobs (queue_name, available_at) WHERE status IN ('QUEUED', 'RETRY_WAIT');

-- Buildbook Section 2.1 canonical request_idempotency table
CREATE TABLE request_idempotency (
    actor_id uuid NOT NULL REFERENCES accounts(id),
    operation text NOT NULL,
    idem_key text NOT NULL,
    request_sha256 text NOT NULL,
    response_code integer,
    response_body jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (actor_id, operation, idem_key)
);

-- ============================================================================
-- Aggregate 7: Media, Extracted Fields & Assertions
-- ============================================================================
CREATE TABLE media (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    owner_account_id uuid NOT NULL REFERENCES accounts(id),
    object_key text NOT NULL UNIQUE,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
    sha256_hash text NOT NULL,
    purpose text NOT NULL,
    scan_status text NOT NULL CHECK (scan_status IN ('QUARANTINED', 'SCANNING', 'CLEAN', 'INFECTED', 'DELETED')),
    expires_at timestamptz,
    deleted_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE extracted_fields (
    id uuid PRIMARY KEY,
    media_id uuid NOT NULL REFERENCES media(id),
    field_key text NOT NULL,
    literal_value text,
    normalized_value text,
    unit text,
    region_bbox jsonb,
    confidence numeric(5, 4) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    provenance text NOT NULL CHECK (provenance IN ('OCR', 'ASR', 'USER_CONFIRMED', 'REVIEWER_CORRECTED')),
    corrected_by uuid REFERENCES accounts(id),
    prior_field_id uuid REFERENCES extracted_fields(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE assertions (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    subject_type text NOT NULL,
    subject_id uuid NOT NULL,
    assertion_kind text NOT NULL,
    source_reference text NOT NULL,
    source_version text NOT NULL,
    observed_at timestamptz NOT NULL,
    scope jsonb NOT NULL DEFAULT '{}'::jsonb,
    expires_at timestamptz,
    verifier_account_id uuid REFERENCES accounts(id),
    trust_level text NOT NULL CHECK (trust_level IN ('OFFICIAL_SOURCE', 'QUALIFIED_REVIEWER', 'USER_CONFIRMED', 'TENTATIVE_EXTRACTION')),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (expires_at IS NULL OR expires_at > observed_at)
);
