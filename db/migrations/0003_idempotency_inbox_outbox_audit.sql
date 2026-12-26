-- 0003_idempotency_inbox_outbox_audit.sql
-- Transactional idempotency, inbound event deduplication, jobs, outbox, audit, and official receipts.

CREATE TABLE request_idempotency (
    actor_id uuid NOT NULL,
    operation text NOT NULL,
    idem_key text NOT NULL,
    request_sha256 text NOT NULL,
    response_code integer,
    response_body jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (actor_id, operation, idem_key)
);

CREATE TABLE inbound_events (
    id uuid PRIMARY KEY,
    provider text NOT NULL,
    external_id text NOT NULL,
    event_type text NOT NULL,
    payload_hash text NOT NULL,
    payload jsonb NOT NULL,
    status text NOT NULL CHECK (status IN (
        'RECEIVED', 'PROCESSING', 'PROCESSED', 'QUARANTINED', 'FAILED'
    )),
    lease_until timestamptz,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    received_at timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz,
    UNIQUE (provider, external_id)
);

CREATE INDEX inbound_events_status_lease_idx
    ON inbound_events (status, lease_until, received_at);

CREATE TABLE jobs (
    id uuid PRIMARY KEY,
    job_type text NOT NULL,
    status text NOT NULL CHECK (status IN ('QUEUED', 'LEASED', 'COMPLETED', 'FAILED', 'DLQ')),
    payload jsonb NOT NULL,
    run_after timestamptz NOT NULL DEFAULT now(),
    lease_until timestamptz,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX jobs_poll_idx ON jobs (status, run_after, lease_until);

CREATE TABLE outbox_events (
    event_id uuid PRIMARY KEY,
    event_type text NOT NULL,
    aggregate_type text NOT NULL,
    aggregate_id uuid NOT NULL,
    aggregate_version bigint NOT NULL,
    occurred_at timestamptz NOT NULL,
    producer text NOT NULL,
    actor_kind text NOT NULL,
    actor_ref text NOT NULL,
    trace_id text NOT NULL,
    correlation_id text NOT NULL,
    schema_version integer NOT NULL DEFAULT 1,
    payload jsonb NOT NULL,
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN (
        'PENDING', 'LEASED', 'DISPATCHED', 'FAILED', 'DLQ'
    )),
    lease_until timestamptz,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    dispatched_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX outbox_events_poll_idx ON outbox_events (status, lease_until, created_at);

CREATE TABLE audit_events (
    id uuid PRIMARY KEY,
    occurred_at timestamptz NOT NULL,
    actor_kind text NOT NULL,
    actor_ref text NOT NULL,
    action text NOT NULL,
    aggregate_type text NOT NULL,
    aggregate_id uuid NOT NULL,
    trace_id text NOT NULL,
    reason text,
    details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX audit_events_aggregate_idx ON audit_events (aggregate_type, aggregate_id, occurred_at DESC);

CREATE TABLE official_receipt_keys (
    repository_id text NOT NULL,
    receipt_ref text NOT NULL,
    deposit_id uuid NOT NULL,
    evidence_id uuid NOT NULL,
    PRIMARY KEY (repository_id, receipt_ref)
);
