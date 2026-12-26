-- KhetRaah v2.0: High-Density FPO Anchor Clusters, B2B Subscriptions,
-- Pre-Qualification Supply Index, and PRD Section 13.3 Unit-Economics Telemetry.
-- All monetary amounts are strictly integer paise (BIGINT); no floating-point columns.

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS postgis;

-- Canonical villages dataset with optional PostGIS polygon geometry
CREATE TABLE villages (
    village_id UUID PRIMARY KEY,
    canonical_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    taluka TEXT NOT NULL,
    district TEXT NOT NULL,
    state TEXT NOT NULL,
    dataset_version TEXT NOT NULL,
    geom geometry(MultiPolygon, 4326),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Undirected contiguity graph for deterministic polygon adjacency validation
CREATE TABLE village_adjacencies (
    village_a UUID NOT NULL REFERENCES villages(village_id) ON DELETE CASCADE,
    village_b UUID NOT NULL REFERENCES villages(village_id) ON DELETE CASCADE,
    PRIMARY KEY (village_a, village_b),
    CHECK (village_a <> village_b)
);

-- Shared FPO operations roster per anchor cluster
CREATE TABLE fpo_rosters (
    roster_id UUID PRIMARY KEY,
    fpo_org_id UUID NOT NULL,
    fpo_name TEXT NOT NULL,
    lead_coordinator_id UUID NOT NULL,
    operating_hours_tz TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cluster service zones supporting >= 6 contiguous villages under one shared FPO roster
CREATE TABLE service_zones (
    zone_id UUID PRIMARY KEY,
    cluster_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    roster_id UUID NOT NULL REFERENCES fpo_rosters(roster_id),
    min_contiguous_villages INTEGER NOT NULL DEFAULT 6 CHECK (min_contiguous_villages >= 1),
    active_categories TEXT[] NOT NULL DEFAULT ARRAY['MACHINERY', 'LABOUR'],
    fixed_seasonal_overhead_paise BIGINT NOT NULL CHECK (fixed_seasonal_overhead_paise >= 0),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE service_zone_villages (
    zone_id UUID NOT NULL REFERENCES service_zones(zone_id) ON DELETE CASCADE,
    village_id UUID NOT NULL REFERENCES villages(village_id) ON DELETE RESTRICT,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (zone_id, village_id)
);

-- Verified provider supply windows for deterministic pre-qualification
-- Providers retain freedom to operate outside KhetRaah (exclusivity_lock_in MUST be FALSE)
CREATE TABLE provider_supply_windows (
    supply_window_id UUID PRIMARY KEY,
    provider_id UUID NOT NULL,
    zone_id UUID NOT NULL REFERENCES service_zones(zone_id),
    service_category TEXT NOT NULL CHECK (service_category IN ('MACHINERY', 'LABOUR', 'STORAGE', 'FINANCE_REFERRAL')),
    available_range TSTZRANGE NOT NULL,
    verified BOOLEAN NOT NULL,
    verification_expires_at TIMESTAMPTZ NOT NULL,
    exclusivity_lock_in BOOLEAN NOT NULL DEFAULT FALSE CHECK (exclusivity_lock_in = FALSE),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK (NOT isempty(available_range) AND lower_inc(available_range) AND NOT upper_inc(available_range))
);

CREATE INDEX idx_provider_supply_zone_cat ON provider_supply_windows (zone_id, service_category)
    WHERE active = TRUE AND verified = TRUE;

-- OPS-07 FPO B2B operational tooling subscriptions (tracked separately from GMV & provider fees)
-- Written contract required before counting toward G5 break-even
CREATE TABLE fpo_subscriptions (
    subscription_id UUID PRIMARY KEY,
    zone_id UUID NOT NULL REFERENCES service_zones(zone_id),
    fpo_org_id UUID NOT NULL,
    season_code TEXT NOT NULL,
    plan_tier TEXT NOT NULL,
    contracted_seasonal_fee_paise BIGINT NOT NULL CHECK (contracted_seasonal_fee_paise >= 0),
    contract_status TEXT NOT NULL CHECK (contract_status IN ('PILOT', 'SIGNED', 'ACTIVE', 'SUSPENDED', 'CANCELLED')),
    billing_status TEXT NOT NULL CHECK (billing_status IN ('PILOT_UNBILLED', 'INVOICED', 'PAID', 'OVERDUE', 'CANCELLED')),
    written_contract_signed BOOLEAN NOT NULL DEFAULT FALSE,
    signed_contract_ref TEXT,
    signed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        (written_contract_signed = FALSE)
        OR (signed_contract_ref IS NOT NULL AND signed_at IS NOT NULL AND contract_status IN ('SIGNED', 'ACTIVE'))
    )
);

-- ID-02 scoped delegation grants for FPO coordinators (no unauthorized farmer PII export)
CREATE TABLE delegation_grants (
    grant_id UUID PRIMARY KEY,
    coordinator_id UUID NOT NULL,
    zone_id UUID NOT NULL REFERENCES service_zones(zone_id),
    allowed_task_ids UUID[] NOT NULL DEFAULT '{}',
    allow_aggregated_metrics BOOLEAN NOT NULL DEFAULT TRUE,
    allow_farmer_pii_export BOOLEAN NOT NULL DEFAULT FALSE CHECK (allow_farmer_pii_export = FALSE),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- PRD Section 13.3 unit-economics telemetry ledger (strictly integer paise)
CREATE TABLE unit_economics_events (
    event_id UUID PRIMARY KEY,
    zone_id UUID NOT NULL REFERENCES service_zones(zone_id),
    season_code TEXT NOT NULL,
    service_category TEXT NOT NULL,
    request_id UUID NOT NULL,
    outcome_kind TEXT NOT NULL CHECK (outcome_kind IN (
        'COMPLETED_ORDER',
        'FAILED_ELIGIBLE_REQUEST',
        'INELIGIBLE_PREQUALIFIED_OUT',
        'EXCLUDED_REQUEST',
        'LENDER_REFERRAL_DISBURSED'
    )),
    ineligible_or_excluded_reason TEXT,
    -- GMV and disbursed lender credit are NEVER counted as platform revenue
    completed_gmv_paise BIGINT NOT NULL DEFAULT 0 CHECK (completed_gmv_paise >= 0),
    disbursed_lender_credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (disbursed_lender_credit_paise >= 0),
    -- Transparent contractual provider-paid fee (never hidden in wages or farmer price)
    provider_fee_revenue_paise BIGINT NOT NULL DEFAULT 0 CHECK (provider_fee_revenue_paise >= 0),
    provider_contract_ref TEXT,
    fee_transparent_and_unhidden BOOLEAN NOT NULL DEFAULT TRUE CHECK (fee_transparent_and_unhidden = TRUE),
    -- Variable & direct costs in integer paise
    ai_spend_paise BIGINT NOT NULL DEFAULT 0 CHECK (ai_spend_paise >= 0),
    stt_spend_paise BIGINT NOT NULL DEFAULT 0 CHECK (stt_spend_paise >= 0),
    tts_spend_paise BIGINT NOT NULL DEFAULT 0 CHECK (tts_spend_paise >= 0),
    ocr_spend_paise BIGINT NOT NULL DEFAULT 0 CHECK (ocr_spend_paise >= 0),
    messaging_spend_paise BIGINT NOT NULL DEFAULT 0 CHECK (messaging_spend_paise >= 0),
    support_minutes INTEGER NOT NULL DEFAULT 0 CHECK (support_minutes >= 0),
    support_cost_paise BIGINT NOT NULL DEFAULT 0 CHECK (support_cost_paise >= 0),
    psp_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (psp_fee_paise >= 0),
    loss_reserve_paise BIGINT NOT NULL DEFAULT 0 CHECK (loss_reserve_paise >= 0),
    failed_request_direct_cost_paise BIGINT NOT NULL DEFAULT 0 CHECK (failed_request_direct_cost_paise >= 0),
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_unit_econ_zone_season ON unit_economics_events (zone_id, season_code, service_category);

-- Published G5 cohort expansion gate readiness snapshots
CREATE TABLE g5_gate_reports (
    report_id UUID PRIMARY KEY,
    zone_id UUID NOT NULL REFERENCES service_zones(zone_id),
    season_code TEXT NOT NULL,
    total_requests BIGINT NOT NULL CHECK (total_requests >= 0),
    eligible_requests BIGINT NOT NULL CHECK (eligible_requests >= 0),
    completed_jobs BIGINT NOT NULL CHECK (completed_jobs >= 0),
    failed_eligible_requests BIGINT NOT NULL CHECK (failed_eligible_requests >= 0),
    ineligible_prequalified_out_requests BIGINT NOT NULL CHECK (ineligible_prequalified_out_requests >= 0),
    excluded_requests BIGINT NOT NULL CHECK (excluded_requests >= 0),
    gross_fee_revenue_paise BIGINT NOT NULL CHECK (gross_fee_revenue_paise >= 0),
    signed_fpo_subscription_revenue_paise BIGINT NOT NULL CHECK (signed_fpo_subscription_revenue_paise >= 0),
    total_variable_cost_paise BIGINT NOT NULL CHECK (total_variable_cost_paise >= 0),
    failed_request_direct_cost_paise BIGINT NOT NULL CHECK (failed_request_direct_cost_paise >= 0),
    fixed_cluster_overhead_paise BIGINT NOT NULL CHECK (fixed_cluster_overhead_paise >= 0),
    net_seasonal_margin_paise BIGINT NOT NULL,
    g5_expansion_allowed BOOLEAN NOT NULL,
    blocking_reasons TEXT[] NOT NULL DEFAULT '{}',
    generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Policy invariant: G5 expansion can NEVER be allowed when net seasonal margin <= 0
    CHECK (NOT g5_expansion_allowed OR net_seasonal_margin_paise > 0)
);
