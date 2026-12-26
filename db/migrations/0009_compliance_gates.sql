-- Migration 0009: Staged compliance gates, DPDP data rights, Mazdoor labour guardrails,
-- partner/vendor DPA register, and immutable audit trail.

CREATE TABLE IF NOT EXISTS compliance_approvals (
    approval_id UUID PRIMARY KEY,
    gate_key TEXT NOT NULL CHECK (gate_key IN (
        'PILOT_DPDP_NOTICES',
        'LOCAL_LABOUR_TERMS',
        'RBI_LENDING_COUNSEL',
        'RBI_REGULATED_ENTITY_CONTRACT',
        'TRADEMARK_AND_DOMAIN_CLEARANCE'
    )),
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'EXPIRED', 'REVOKED')),
    approver_name TEXT NOT NULL,
    approver_role TEXT NOT NULL,
    document_ref TEXT NOT NULL,
    signed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS partner_approval_register (
    partner_id TEXT PRIMARY KEY,
    partner_name TEXT NOT NULL,
    partner_kind TEXT NOT NULL CHECK (partner_kind IN (
        'AI_PROCESSOR',
        'CLOUD_HOSTING',
        'REGULATED_LENDER',
        'DATA_SOURCE'
    )),
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'EXPIRED', 'REVOKED')),
    dpa_document_ref TEXT,
    hosting_region TEXT NOT NULL,
    dpdp_controls_validated BOOLEAN NOT NULL DEFAULT false,
    no_training_on_farmer_data BOOLEAN NOT NULL DEFAULT true,
    zero_retention_inference BOOLEAN NOT NULL DEFAULT false,
    signed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    revoked_reason TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS feature_flags (
    region TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('LABOUR', 'MACHINERY', 'SOIL', 'SEED', 'WAREHOUSE', 'FINANCE')),
    channel TEXT NOT NULL CHECK (channel IN ('PWA', 'TELEGRAM', 'WHATSAPP', 'ARATTAI', 'FPO_ASSISTED')),
    enabled BOOLEAN NOT NULL DEFAULT false,
    updated_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (region, category, channel)
);

CREATE TABLE IF NOT EXISTS dpdp_retention_policy (
    policy_version BIGINT PRIMARY KEY,
    raw_media_days INTEGER NOT NULL CHECK (raw_media_days > 0),
    unverified_drafts_days INTEGER NOT NULL CHECK (unverified_drafts_days > 0),
    transcripts_days INTEGER NOT NULL CHECK (transcripts_days > 0),
    ai_checkpoint_ttl_hours INTEGER NOT NULL CHECK (ai_checkpoint_ttl_hours > 0),
    audit_and_financial_days INTEGER NOT NULL CHECK (audit_and_financial_days > 0),
    updated_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS consent_events (
    consent_id UUID PRIMARY KEY,
    subject_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    purpose TEXT NOT NULL,
    recipient TEXT NOT NULL,
    field_scope JSONB NOT NULL,
    scope_hash TEXT NOT NULL,
    policy_version TEXT NOT NULL,
    locale TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'WITHDRAWN', 'EXPIRED')),
    granted_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    withdrawn_at TIMESTAMPTZ,
    withdrawal_reason TEXT
);

CREATE TABLE IF NOT EXISTS legal_holds (
    hold_id UUID PRIMARY KEY,
    subject_id TEXT NOT NULL,
    resource_scope TEXT NOT NULL,
    legal_basis TEXT NOT NULL,
    plain_language_explanation TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    placed_by TEXT NOT NULL,
    placed_at TIMESTAMPTZ NOT NULL,
    released_by TEXT,
    released_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS data_rights_cases (
    case_id UUID PRIMARY KEY,
    subject_id TEXT NOT NULL,
    request_kind TEXT NOT NULL CHECK (request_kind IN ('WITHDRAW_CONSENT', 'EXPORT', 'DELETE')),
    status TEXT NOT NULL,
    purged_object_storage INTEGER NOT NULL DEFAULT 0,
    purged_search_index INTEGER NOT NULL DEFAULT 0,
    purged_cache INTEGER NOT NULL DEFAULT 0,
    preserved_under_legal_hold INTEGER NOT NULL DEFAULT 0,
    external_erasure_promised BOOLEAN NOT NULL DEFAULT false,
    explanation TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS labour_crews (
    crew_id UUID PRIMARY KEY,
    crew_name TEXT NOT NULL,
    region TEXT NOT NULL,
    capacity INTEGER NOT NULL CHECK (capacity > 0),
    wage_paise BIGINT NOT NULL CHECK (wage_paise > 0),
    statutory_min_wage_paise BIGINT NOT NULL CHECK (statutory_min_wage_paise > 0),
    all_workers_adult_verified BOOLEAN NOT NULL,
    continuous_location_surveillance BOOLEAN NOT NULL CHECK (continuous_location_surveillance = false),
    labour_terms_version TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS labour_grievances (
    grievance_id UUID PRIMARY KEY,
    reporter_id TEXT NOT NULL,
    reporter_role TEXT NOT NULL CHECK (reporter_role IN ('WORKER', 'FARMER', 'FPO_ASSISTED')),
    crew_id UUID REFERENCES labour_crews(crew_id),
    summary TEXT NOT NULL,
    anti_retaliation_protected BOOLEAN NOT NULL DEFAULT true,
    status TEXT NOT NULL DEFAULT 'OPEN',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_events (
    event_id UUID PRIMARY KEY,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    outcome TEXT NOT NULL,
    reason TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);
