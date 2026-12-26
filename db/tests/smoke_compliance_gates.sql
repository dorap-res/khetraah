-- Smoke assertions for db/migrations/0001_compliance_gates.sql
-- Verifies that all 10 compliance tables exist and enforce key CHECK and foreign-key constraints.
-- Executed inside a rolled-back transaction so no test records persist.

BEGIN;

-- 1. Verify all 10 expected tables exist in the public schema.
DO $$
DECLARE
    expected_tables TEXT[] := ARRAY[
        'compliance_approvals',
        'partner_approval_register',
        'feature_flags',
        'dpdp_retention_policy',
        'consent_events',
        'legal_holds',
        'data_rights_cases',
        'labour_crews',
        'labour_grievances',
        'audit_events'
    ];
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY expected_tables LOOP
        IF to_regclass(format('public.%I', tbl)) IS NULL THEN
            RAISE EXCEPTION 'Expected table public.% does not exist', tbl;
        END IF;
    END LOOP;
END $$;

-- 2. Verify compliance_approvals rejects invalid gate_key and status values.
DO $$
BEGIN
    BEGIN
        INSERT INTO compliance_approvals (
            approval_id, gate_key, status, approver_name, approver_role, document_ref
        ) VALUES (
            '00000000-0000-0000-0000-000000000001',
            'INVALID_GATE',
            'APPROVED',
            'Smoke Tester',
            'Counsel',
            'DOC-SMOKE-1'
        );
        RAISE EXCEPTION 'Expected CHECK violation for invalid compliance_approvals.gate_key';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;

    BEGIN
        INSERT INTO compliance_approvals (
            approval_id, gate_key, status, approver_name, approver_role, document_ref
        ) VALUES (
            '00000000-0000-0000-0000-000000000002',
            'PILOT_DPDP_NOTICES',
            'UNKNOWN',
            'Smoke Tester',
            'Counsel',
            'DOC-SMOKE-2'
        );
        RAISE EXCEPTION 'Expected CHECK violation for invalid compliance_approvals.status';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;
END $$;

-- 3. Verify partner_approval_register rejects invalid partner_kind values.
DO $$
BEGIN
    BEGIN
        INSERT INTO partner_approval_register (
            partner_id, partner_name, partner_kind, status, hosting_region
        ) VALUES (
            'partner-smoke-1',
            'Invalid Partner',
            'UNREGULATED_BROKER',
            'PENDING',
            'ap-south-1'
        );
        RAISE EXCEPTION 'Expected CHECK violation for invalid partner_approval_register.partner_kind';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;
END $$;

-- 4. Verify feature_flags rejects invalid category and channel values.
DO $$
BEGIN
    BEGIN
        INSERT INTO feature_flags (
            region, category, channel, updated_by, reason
        ) VALUES (
            'MH-KHED',
            'CRYPTO',
            'PWA',
            'smoke-test',
            'invalid category check'
        );
        RAISE EXCEPTION 'Expected CHECK violation for invalid feature_flags.category';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;

    BEGIN
        INSERT INTO feature_flags (
            region, category, channel, updated_by, reason
        ) VALUES (
            'MH-KHED',
            'LABOUR',
            'SMS',
            'smoke-test',
            'invalid channel check'
        );
        RAISE EXCEPTION 'Expected CHECK violation for invalid feature_flags.channel';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;
END $$;

-- 5. Verify dpdp_retention_policy rejects non-positive raw_media_days values.
DO $$
BEGIN
    BEGIN
        INSERT INTO dpdp_retention_policy (
            policy_version,
            raw_media_days,
            unverified_drafts_days,
            transcripts_days,
            ai_checkpoint_ttl_hours,
            audit_and_financial_days,
            updated_by,
            reason
        ) VALUES (
            1, 0, 30, 180, 24, 2555, 'smoke-test', 'zero raw_media_days check'
        );
        RAISE EXCEPTION 'Expected CHECK violation for dpdp_retention_policy.raw_media_days = 0';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;

    BEGIN
        INSERT INTO dpdp_retention_policy (
            policy_version,
            raw_media_days,
            unverified_drafts_days,
            transcripts_days,
            ai_checkpoint_ttl_hours,
            audit_and_financial_days,
            updated_by,
            reason
        ) VALUES (
            2, -1, 30, 180, 24, 2555, 'smoke-test', 'negative raw_media_days check'
        );
        RAISE EXCEPTION 'Expected CHECK violation for dpdp_retention_policy.raw_media_days = -1';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;
END $$;

-- 6. Verify consent_events and data_rights_cases enforce enum CHECK constraints.
DO $$
BEGIN
    BEGIN
        INSERT INTO consent_events (
            consent_id, subject_id, actor_id, purpose, recipient,
            field_scope, scope_hash, policy_version, locale, status,
            granted_at, expires_at
        ) VALUES (
            '00000000-0000-0000-0000-000000000010',
            'subject-1',
            'actor-1',
            'harvest_coordination',
            'khed_fpo',
            '["plot_id"]'::jsonb,
            'sha256:smoke',
            'v1',
            'mr-IN',
            'INVALID_STATUS',
            now(),
            now() + interval '30 days'
        );
        RAISE EXCEPTION 'Expected CHECK violation for invalid consent_events.status';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;

    BEGIN
        INSERT INTO data_rights_cases (
            case_id, subject_id, request_kind, status, explanation
        ) VALUES (
            '00000000-0000-0000-0000-000000000011',
            'subject-1',
            'SELL_DATA',
            'OPEN',
            'invalid request kind check'
        );
        RAISE EXCEPTION 'Expected CHECK violation for invalid data_rights_cases.request_kind';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;
END $$;

-- 7. Verify labour_crews rejects continuous_location_surveillance = true and non-positive capacity.
DO $$
BEGIN
    BEGIN
        INSERT INTO labour_crews (
            crew_id, crew_name, region, capacity, wage_paise,
            statutory_min_wage_paise, all_workers_adult_verified,
            continuous_location_surveillance, labour_terms_version
        ) VALUES (
            '00000000-0000-0000-0000-000000000020',
            'Surveillance Crew',
            'MH-KHED',
            5,
            60000,
            50000,
            true,
            true,
            'v1.0'
        );
        RAISE EXCEPTION 'Expected CHECK violation for labour_crews.continuous_location_surveillance = true';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;

    BEGIN
        INSERT INTO labour_crews (
            crew_id, crew_name, region, capacity, wage_paise,
            statutory_min_wage_paise, all_workers_adult_verified,
            continuous_location_surveillance, labour_terms_version
        ) VALUES (
            '00000000-0000-0000-0000-000000000021',
            'Zero Capacity Crew',
            'MH-KHED',
            0,
            60000,
            50000,
            true,
            false,
            'v1.0'
        );
        RAISE EXCEPTION 'Expected CHECK violation for labour_crews.capacity = 0';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;
END $$;

-- 8. Verify labour_grievances rejects orphaned crew_id (FK) and invalid reporter_role (CHECK).
DO $$
BEGIN
    BEGIN
        INSERT INTO labour_grievances (
            grievance_id, reporter_id, reporter_role, crew_id, summary
        ) VALUES (
            '00000000-0000-0000-0000-000000000030',
            'worker-1',
            'WORKER',
            '99999999-9999-9999-9999-999999999999',
            'orphaned crew_id check'
        );
        RAISE EXCEPTION 'Expected FOREIGN KEY violation for orphaned labour_grievances.crew_id';
    EXCEPTION WHEN foreign_key_violation THEN
        -- Expected
    END;

    BEGIN
        INSERT INTO labour_grievances (
            grievance_id, reporter_id, reporter_role, crew_id, summary
        ) VALUES (
            '00000000-0000-0000-0000-000000000031',
            'admin-1',
            'ADMIN',
            NULL,
            'invalid reporter_role check'
        );
        RAISE EXCEPTION 'Expected CHECK violation for invalid labour_grievances.reporter_role';
    EXCEPTION WHEN check_violation THEN
        -- Expected
    END;
END $$;

-- 9. Positive sanity check: valid labour_crews and referencing labour_grievances rows succeed.
INSERT INTO labour_crews (
    crew_id, crew_name, region, capacity, wage_paise,
    statutory_min_wage_paise, all_workers_adult_verified,
    continuous_location_surveillance, labour_terms_version
) VALUES (
    '11111111-1111-1111-1111-111111111111',
    'Khed Harvest Crew',
    'MH-KHED',
    8,
    65000,
    50000,
    true,
    false,
    'v1.0'
);

INSERT INTO labour_grievances (
    grievance_id, reporter_id, reporter_role, crew_id, summary
) VALUES (
    '22222222-2222-2222-2222-222222222222',
    'worker-1',
    'WORKER',
    '11111111-1111-1111-1111-111111111111',
    'Valid grievance linked to existing crew'
);

ROLLBACK;
