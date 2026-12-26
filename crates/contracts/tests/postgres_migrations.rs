use sqlx::postgres::PgPoolOptions;
use sqlx::{Executor, Row};
use uuid::Uuid;

#[tokio::test]
async fn sqlx_migrations_and_invariants_pass_on_postgres_16() {
    let Ok(database_url) = std::env::var("DATABASE_URL") else {
        eprintln!("Skipping postgres_migrations test: DATABASE_URL not set");
        return;
    };

    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&database_url)
        .await
        .expect("connect to PostgreSQL 16");

    // 1. Apply all baseline SQLx migrations cleanly
    sqlx::migrate!("../../db/migrations")
        .run(&pool)
        .await
        .expect("sqlx migrations must apply cleanly");

    // 2. Verify representative tables from all 22 aggregate table families exist
    let expected_tables = [
        // 1-3
        "accounts",
        "identities",
        "otp_challenges",
        "sessions",
        "organisations",
        "memberships",
        "provider_profiles",
        "consent_events",
        "delegations",
        "data_rights",
        // 4-7
        "villages",
        "service_zones",
        "farms",
        "plots",
        "seasons",
        "work_plans",
        "plan_revisions",
        "tasks",
        "task_dependencies",
        "decision_gates",
        "conversations",
        "messages",
        "inbound_events",
        "jobs",
        "request_idempotency",
        "media",
        "extracted_fields",
        "assertions",
        // 8-14
        "providers",
        "provider_verifications",
        "rate_cards",
        "crews",
        "crew_capacity_slots",
        "labour_allocations",
        "equipment",
        "machine_claims",
        "maintenance",
        "route_batches",
        "batch_members",
        "dispatch_allocations",
        "quotes",
        "quote_lines",
        "holds",
        "bookings",
        "job_events",
        "attendance",
        "meter_readings",
        "completion_reviews",
        "invoices",
        "payment_intents",
        "payment_events",
        "journal_entries",
        "journal_lines",
        "settlements",
        // 15-22
        "soil_reports",
        "soil_measurements",
        "soil_reviews",
        "seed_checks",
        "seed_fields",
        "seed_evidence",
        "warehouses",
        "warehouse_registrations",
        "capacity_snapshots",
        "intake_orders",
        "deposits",
        "official_receipts",
        "official_receipt_keys",
        "receipt_events",
        "lender_connections",
        "lender_offers",
        "referrals",
        "referral_events",
        "cases",
        "case_assignments",
        "disputes",
        "case_notes",
        "sources",
        "knowledge_documents",
        "knowledge_chunks",
        "outbox",
        "notifications",
        "deliveries",
        "audit_events",
    ];

    for table in expected_tables {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1)",
        )
        .bind(table)
        .fetch_one(&pool)
        .await
        .expect("check table existence");
        assert!(
            exists,
            "expected table `{}` to exist after migrations",
            table
        );
    }

    let tenant_id = Uuid::now_v7();

    // 3. Test deferred double-entry balance trigger: UNBALANCED must fail at commit
    {
        let mut tx = pool.begin().await.unwrap();
        sqlx::query("SELECT set_config('app.current_tenant_id', $1, true)")
            .bind(tenant_id.to_string())
            .execute(&mut *tx)
            .await
            .unwrap();

        let entry_id = Uuid::now_v7();
        sqlx::query(
            "INSERT INTO journal_entries (id, tenant_id, reference_type, reference_id) VALUES ($1, $2, 'INVOICE', $3)",
        )
        .bind(entry_id)
        .bind(tenant_id)
        .bind(Uuid::now_v7())
        .execute(&mut *tx)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO journal_lines (id, tenant_id, journal_entry_id, account_code, debit_paise, credit_paise)
             VALUES ($1, $2, $3, 'AR_FARMER', 240000, 0),
                    ($4, $2, $3, 'PROVIDER_PAYABLE', 0, 200000)",
        )
        .bind(Uuid::now_v7())
        .bind(tenant_id)
        .bind(entry_id)
        .bind(Uuid::now_v7())
        .execute(&mut *tx)
        .await
        .unwrap();

        let commit_err = tx
            .commit()
            .await
            .expect_err("unbalanced journal must fail on commit");
        let db_err = commit_err.as_database_error().expect("database error");
        assert_eq!(db_err.code().as_deref(), Some("23514"));
    }

    // 4. Test deferred double-entry balance trigger: BALANCED must succeed
    {
        let mut tx = pool.begin().await.unwrap();
        sqlx::query("SELECT set_config('app.current_tenant_id', $1, true)")
            .bind(tenant_id.to_string())
            .execute(&mut *tx)
            .await
            .unwrap();

        let entry_id = Uuid::now_v7();
        sqlx::query(
            "INSERT INTO journal_entries (id, tenant_id, reference_type, reference_id) VALUES ($1, $2, 'INVOICE', $3)",
        )
        .bind(entry_id)
        .bind(tenant_id)
        .bind(Uuid::now_v7())
        .execute(&mut *tx)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO journal_lines (id, tenant_id, journal_entry_id, account_code, debit_paise, credit_paise)
             VALUES ($1, $2, $3, 'AR_FARMER', 240000, 0),
                    ($4, $2, $3, 'PROVIDER_PAYABLE', 0, 235000),
                    ($5, $2, $3, 'PLATFORM_FEE', 0, 5000)",
        )
        .bind(Uuid::now_v7())
        .bind(tenant_id)
        .bind(entry_id)
        .bind(Uuid::now_v7())
        .bind(Uuid::now_v7())
        .execute(&mut *tx)
        .await
        .unwrap();

        tx.commit()
            .await
            .expect("balanced journal must commit cleanly");
    }

    // 5. Test btree_gist exclusion constraints on machine_claims and crew_capacity_slots
    {
        let mut tx = pool.begin().await.unwrap();
        sqlx::query("SELECT set_config('app.current_tenant_id', $1, true)")
            .bind(tenant_id.to_string())
            .execute(&mut *tx)
            .await
            .unwrap();

        let org_id = Uuid::now_v7();
        let prov_id = Uuid::now_v7();
        let machine_id = Uuid::now_v7();
        let crew_id = Uuid::now_v7();

        sqlx::query(
            "INSERT INTO organisations (id, tenant_id, name, org_type, territory_code, status)
             VALUES ($1, $2, 'Demo CHC', 'CHC', 'MH-PUNE', 'ACTIVE')",
        )
        .bind(org_id)
        .bind(tenant_id)
        .execute(&mut *tx)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO providers (id, tenant_id, organisation_id, category, status)
             VALUES ($1, $2, $3, 'MACHINE', 'ACTIVE')",
        )
        .bind(prov_id)
        .bind(tenant_id)
        .bind(org_id)
        .execute(&mut *tx)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO equipment (id, tenant_id, provider_id, asset_code, operation, status)
             VALUES ($1, $2, $3, 'ROT-01', 'ROTAVATOR', 'ACTIVE')",
        )
        .bind(machine_id)
        .bind(tenant_id)
        .bind(prov_id)
        .execute(&mut *tx)
        .await
        .unwrap();

        // First active claim: [03:30, 05:30)
        sqlx::query(
            "INSERT INTO machine_claims (id, tenant_id, machine_id, occupied, state, expires_at)
             VALUES ($1, $2, $3, tstzrange('2027-01-01T03:30:00Z', '2027-01-01T05:30:00Z', '[)'), 'CONFIRMED', NULL)",
        )
        .bind(Uuid::now_v7())
        .bind(tenant_id)
        .bind(machine_id)
        .execute(&mut *tx)
        .await
        .unwrap();

        // Overlapping claim [04:30, 06:30) must fail with 23P01 (exclusion_violation)
        tx.execute("SAVEPOINT sp_overlap").await.unwrap();
        let overlap_err = sqlx::query(
            "INSERT INTO machine_claims (id, tenant_id, machine_id, occupied, state, expires_at)
             VALUES ($1, $2, $3, tstzrange('2027-01-01T04:30:00Z', '2027-01-01T06:30:00Z', '[)'), 'HELD', '2027-01-01T04:00:00Z')",
        )
        .bind(Uuid::now_v7())
        .bind(tenant_id)
        .bind(machine_id)
        .execute(&mut *tx)
        .await
        .expect_err("overlapping active machine claim must violate exclusion constraint");
        let db_err = overlap_err.as_database_error().unwrap();
        assert_eq!(db_err.code().as_deref(), Some("23P01"));
        tx.execute("ROLLBACK TO SAVEPOINT sp_overlap")
            .await
            .unwrap();

        // Touching interval [05:30, 07:30) must succeed
        sqlx::query(
            "INSERT INTO machine_claims (id, tenant_id, machine_id, occupied, state, expires_at)
             VALUES ($1, $2, $3, tstzrange('2027-01-01T05:30:00Z', '2027-01-01T07:30:00Z', '[)'), 'CONFIRMED', NULL)",
        )
        .bind(Uuid::now_v7())
        .bind(tenant_id)
        .bind(machine_id)
        .execute(&mut *tx)
        .await
        .expect("touching [start, end) interval must succeed");

        // Crew capacity slot test: capacity 6, reserve 4 then reject +4 (total 8 > 6)
        sqlx::query(
            "INSERT INTO crews (id, tenant_id, provider_id, name, max_capacity, status)
             VALUES ($1, $2, $3, 'Crew A', 6, 'ACTIVE')",
        )
        .bind(crew_id)
        .bind(tenant_id)
        .bind(prov_id)
        .execute(&mut *tx)
        .await
        .unwrap();

        let slot_id = Uuid::now_v7();
        sqlx::query(
            "INSERT INTO crew_capacity_slots (slot_id, tenant_id, crew_id, shift_start, shift_end, capacity, reserved)
             VALUES ($1, $2, $3, '2027-01-02T02:30:00Z', '2027-01-02T10:30:00Z', 6, 4)",
        )
        .bind(slot_id)
        .bind(tenant_id)
        .bind(crew_id)
        .execute(&mut *tx)
        .await
        .unwrap();

        tx.execute("SAVEPOINT sp_crew_cap").await.unwrap();
        let cap_err = sqlx::query(
            "UPDATE crew_capacity_slots SET reserved = reserved + 4 WHERE slot_id = $1",
        )
        .bind(slot_id)
        .execute(&mut *tx)
        .await
        .expect_err("exceeding crew capacity 6 with 4+4 must fail check constraint");
        assert_eq!(
            cap_err.as_database_error().unwrap().code().as_deref(),
            Some("23514")
        );
        tx.execute("ROLLBACK TO SAVEPOINT sp_crew_cap")
            .await
            .unwrap();

        // Overlapping crew shift must fail with 23P01
        tx.execute("SAVEPOINT sp_crew_overlap").await.unwrap();
        let shift_err = sqlx::query(
            "INSERT INTO crew_capacity_slots (slot_id, tenant_id, crew_id, shift_start, shift_end, capacity, reserved)
             VALUES ($1, $2, $3, '2027-01-02T08:00:00Z', '2027-01-02T12:00:00Z', 6, 0)",
        )
        .bind(Uuid::now_v7())
        .bind(tenant_id)
        .bind(crew_id)
        .execute(&mut *tx)
        .await
        .expect_err("overlapping crew shift must fail with 23P01");
        assert_eq!(
            shift_err.as_database_error().unwrap().code().as_deref(),
            Some("23P01")
        );
        tx.execute("ROLLBACK TO SAVEPOINT sp_crew_overlap")
            .await
            .unwrap();

        tx.commit().await.unwrap();
    }

    // 6. Verify RLS policy definitions exist on tenant-scoped tables
    let rls_count: i64 =
        sqlx::query("SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public'")
            .fetch_one(&pool)
            .await
            .unwrap()
            .get(0);
    assert!(
        rls_count >= 70,
        "expected >= 70 tenant RLS policies, found {}",
        rls_count
    );
}
