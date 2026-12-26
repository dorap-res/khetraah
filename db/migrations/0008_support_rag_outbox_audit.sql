-- Migration 0008: Aggregates 20, 21, 22
-- 20. cases; assignments; disputes; notes
-- 21. sources; knowledge_documents; chunks (pgvector enabled)
-- 22. outbox; notifications; deliveries; audit_events

-- ============================================================================
-- Aggregate 20: Support Cases, Assignments, Disputes & Notes
-- ============================================================================
CREATE TABLE cases (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    task_id uuid REFERENCES tasks(id),
    owner_account_id uuid NOT NULL REFERENCES accounts(id),
    severity text NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    sla_due_at timestamptz NOT NULL,
    state text NOT NULL CHECK (state IN ('OPEN', 'ASSIGNED', 'REVIEW', 'WAITING_PARTY', 'RESOLVED', 'APPEALED', 'CLOSED')),
    summary text NOT NULL,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES accounts(id),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE assignments (
    id uuid PRIMARY KEY,
    case_id uuid NOT NULL REFERENCES cases(id),
    assignee_account_id uuid NOT NULL REFERENCES accounts(id),
    assigned_by uuid NOT NULL REFERENCES accounts(id),
    assigned_at timestamptz NOT NULL DEFAULT now(),
    unassigned_at timestamptz,
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE disputes (
    id uuid PRIMARY KEY,
    case_id uuid NOT NULL REFERENCES cases(id),
    booking_id uuid REFERENCES bookings(id),
    opened_by uuid NOT NULL REFERENCES accounts(id),
    reason text NOT NULL,
    evidence_refs uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
    decision text,
    decided_by uuid REFERENCES accounts(id),
    approved_by uuid REFERENCES accounts(id),
    appeal_reason text,
    state text NOT NULL CHECK (state IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'APPEALED', 'CLOSED')),
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    -- Dual control: approver cannot be same as decider
    CHECK (approved_by IS NULL OR decided_by IS NULL OR approved_by <> decided_by)
);

CREATE TABLE notes (
    id uuid PRIMARY KEY,
    case_id uuid NOT NULL REFERENCES cases(id),
    author_account_id uuid NOT NULL REFERENCES accounts(id),
    visibility text NOT NULL CHECK (visibility IN ('INTERNAL_OPS', 'PARTNER_SCOPED', 'FARMER_VISIBLE')),
    body text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

-- ============================================================================
-- Aggregate 21: Sources, Knowledge Documents & Chunks (pgvector)
-- ============================================================================
CREATE TABLE sources (
    id uuid PRIMARY KEY,
    publisher_name text NOT NULL,
    publisher_url text NOT NULL,
    license_permission text NOT NULL,
    allowed_purposes text[] NOT NULL,
    scope_crop text,
    scope_region text,
    scope_language text NOT NULL DEFAULT 'en-IN',
    status text NOT NULL CHECK (status IN ('PENDING_APPROVAL', 'PUBLISHED', 'REVOKED', 'EXPIRED')),
    approved_by uuid REFERENCES accounts(id),
    issued_at timestamptz NOT NULL,
    expires_at timestamptz,
    row_version bigint NOT NULL DEFAULT 1 CHECK (row_version >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    CHECK (expires_at IS NULL OR expires_at > issued_at)
);

CREATE TABLE knowledge_documents (
    id uuid PRIMARY KEY,
    source_id uuid NOT NULL REFERENCES sources(id),
    document_version text NOT NULL,
    title text NOT NULL,
    checksum_sha256 text NOT NULL,
    sanitized_content_ref text NOT NULL,
    approved_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT '',
    UNIQUE (source_id, document_version, checksum_sha256)
);

CREATE TABLE chunks (
    id uuid PRIMARY KEY,
    document_id uuid NOT NULL REFERENCES knowledge_documents(id),
    source_id uuid NOT NULL REFERENCES sources(id),
    chunk_index integer NOT NULL CHECK (chunk_index >= 0),
    section_path text NOT NULL,
    content text NOT NULL,
    embedding_model_version text NOT NULL,
    embedding vector(1536),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (document_id, chunk_index)
);

CREATE INDEX idx_chunks_embedding_hnsw ON chunks USING hnsw (embedding vector_cosine_ops);

-- ============================================================================
-- Aggregate 22: Outbox, Notifications, Deliveries & Audit Events
-- ============================================================================
CREATE TABLE outbox (
    id uuid PRIMARY KEY,
    event_id uuid NOT NULL UNIQUE,
    event_type text NOT NULL,
    aggregate_type text NOT NULL,
    aggregate_id uuid NOT NULL,
    aggregate_version bigint NOT NULL CHECK (aggregate_version >= 1),
    tenant_id uuid REFERENCES organisations(id),
    account_id uuid REFERENCES accounts(id),
    schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version >= 1),
    payload jsonb NOT NULL,
    trace_id text NOT NULL,
    correlation_id text,
    causation_id text,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_outbox_unpublished ON outbox (created_at) WHERE published_at IS NULL;

CREATE TABLE notifications (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts(id),
    channel text NOT NULL CHECK (channel IN ('PWA', 'TELEGRAM', 'WHATSAPP', 'ARATTAI', 'SMS')),
    purpose text NOT NULL,
    consent_event_id uuid REFERENCES consent_events(id),
    template_id text NOT NULL,
    locale text NOT NULL DEFAULT 'mr-IN',
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    dedup_key text NOT NULL UNIQUE,
    status text NOT NULL CHECK (status IN ('QUEUED', 'SENT', 'FAILED', 'SUPPRESSED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE deliveries (
    id uuid PRIMARY KEY,
    notification_id uuid NOT NULL REFERENCES notifications(id),
    provider_message_id text,
    delivery_status text NOT NULL CHECK (delivery_status IN ('DISPATCHED', 'DELIVERED', 'READ', 'FAILED')),
    observed_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    trace_id text NOT NULL DEFAULT ''
);

CREATE TABLE audit_events (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES organisations(id),
    actor_kind text NOT NULL CHECK (actor_kind IN ('FARMER', 'PROVIDER', 'OPS', 'REVIEWER', 'SYSTEM', 'AI_PROPOSAL')),
    actor_ref text NOT NULL,
    action text NOT NULL,
    resource_type text NOT NULL,
    resource_id text NOT NULL,
    reason text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    trace_id text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_events_resource ON audit_events (resource_type, resource_id, occurred_at DESC);
