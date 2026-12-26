-- KhetRaah Baseline Migration 06: Tenant Row Level Security (RLS) Policies
-- Enables tenant isolation across all tenant-scoped tables using app.current_tenant_id().

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'accounts', 'identities', 'otp_challenges', 'sessions',
    'organisations', 'memberships', 'provider_profiles',
    'consent_events', 'delegations', 'data_rights',
    'farms', 'plots', 'seasons',
    'work_plans', 'plan_revisions', 'tasks', 'task_dependencies', 'decision_gates',
    'conversations', 'messages', 'jobs',
    'media', 'extracted_fields', 'assertions',
    'providers', 'provider_verifications', 'rate_cards',
    'crews', 'crew_capacity_slots', 'labour_allocations',
    'equipment', 'machine_claims', 'maintenance',
    'route_batches', 'batch_members', 'dispatch_allocations',
    'quotes', 'quote_lines', 'holds', 'bookings',
    'job_events', 'attendance', 'meter_readings', 'completion_reviews',
    'invoices', 'payment_intents', 'payment_events', 'journal_entries', 'journal_lines', 'settlements',
    'soil_reports', 'soil_measurements', 'soil_reviews',
    'seed_checks', 'seed_fields', 'seed_evidence',
    'warehouses', 'warehouse_registrations', 'capacity_snapshots', 'intake_orders',
    'deposits', 'official_receipts', 'receipt_events',
    'lender_connections', 'lender_offers', 'referrals', 'referral_events',
    'cases', 'case_assignments', 'disputes', 'case_notes',
    'outbox', 'notifications', 'deliveries', 'audit_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())',
      tbl, tbl
    );
  END LOOP;
END
$$;
