use chrono::{DateTime, Utc};
use khetraah_storage::{connect_pool, count_required_extensions, run_migrations, StorageError};
use sqlx::PgPool;
use std::env;
use uuid::Uuid;

async fn setup_test_db() -> PgPool {
    let url = env::var("TEST_DATABASE_URL")
        .or_else(|_| env::var("DATABASE_URL"))
        .unwrap_or_else(|_| {
            "postgres://postgres:postgres@127.0.0.1:5432/khetraah_test".to_string()
        });
    let pool = connect_pool(&url).await.expect("connect to test postgres");
    run_migrations(&pool)
        .await
        .expect("run 22-aggregate migrations");
    pool
}

fn ts(s: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(s).unwrap().to_utc()
}

#[tokio::test]
async fn migrations_install_extensions_and_all_22_aggregate_groups() {
    let pool = setup_test_db().await;
    let ext_count = count_required_extensions(&pool)
        .await
        .expect("count extensions");
    assert_eq!(
        ext_count, 3,
        "btree_gist, postgis, and vector must be installed"
    );

    // Representative table from every single one of the 22 aggregate groups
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
        // 4-5
        "villages",
        "service_zones",
        "farms",
        "plots",
        "seasons",
        "work_plans",
        "plan_revisions",
        "tasks",
        "task_dependencies",
        // 6-7
        "conversations",
        "messages",
        "inbox_events",
        "inbound_events",
        "jobs",
        "request_idempotency",
        "media",
        "extracted_fields",
        "assertions",
        // 8-11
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
        // 12-14
        "quotes",
        "quote_lines",
        "holds",
        "bookings",
        "job_events",
        "attendance",
        "meter",
        "completion_reviews",
        "invoices",
        "payment_intents",
        "payment_events",
        "journal_entries",
        "journal_lines",
        "settlements",
        // 15-19
        "soil_reports",
        "soil_measurements",
        "soil_reviews",
        "seed_checks",
        "seed_fields",
        "seed_evidence",
        "warehouses",
        "registrations",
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
        // 20-22
        "cases",
        "assignments",
        "disputes",
        "notes",
        "sources",
        "knowledge_documents",
        "chunks",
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
        assert!(exists, "expected migrated table `{table}` to exist");
    }

    // Guardrail check: zero floating-point financial columns anywhere in public schema
    let float_money_cols: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::bigint FROM information_schema.columns
         WHERE table_schema = 'public'
           AND (column_name LIKE '%paise%' OR column_name LIKE '%amount%' OR column_name LIKE '%fee%' OR column_name LIKE '%budget%')
           AND data_type IN ('real', 'double precision')",
    )
    .fetch_one(&pool)
    .await
    .expect("check no float money columns");
    assert_eq!(
        float_money_cols, 0,
        "financial columns must never use floating point"
    );
}

#[tokio::test]
async fn machine_claims_exclusion_constraint_returns_23p01_on_overlap() {
    let pool = setup_test_db().await;
    let org_id = Uuid::now_v7();
    let provider_id = Uuid::now_v7();
    let machine_id = Uuid::now_v7();

    sqlx::query("INSERT INTO organisations (id, org_type, legal_name, territory_code, status) VALUES ($1, 'CHC', 'Test CHC', 'MH-01', 'ACTIVE')")
        .bind(org_id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO providers (id, organisation_id, category, display_name, status) VALUES ($1, $2, 'MACHINE', 'Provider A', 'VERIFIED_ACTIVE')")
        .bind(provider_id).bind(org_id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO equipment (id, provider_id, organisation_id, asset_code, operation_kind) VALUES ($1, $2, $3, $4, 'ROTAVATOR')")
        .bind(machine_id).bind(provider_id).bind(org_id).bind(format!("ASSET-{machine_id}")).execute(&pool).await.unwrap();

    // First CONFIRMED claim: [03:30, 05:30)
    sqlx::query(
        "INSERT INTO machine_claims (id, machine_id, occupied, state)
         VALUES ($1, $2, tstzrange($3, $4, '[)'), 'CONFIRMED')",
    )
    .bind(Uuid::now_v7())
    .bind(machine_id)
    .bind(ts("2027-01-01T03:30:00Z"))
    .bind(ts("2027-01-01T05:30:00Z"))
    .execute(&pool)
    .await
    .expect("first claim succeeds");

    // Overlapping MAINTENANCE claim: [05:00, 06:00) -> MUST fail with SQLSTATE 23P01
    let err = sqlx::query(
        "INSERT INTO machine_claims (id, machine_id, occupied, state)
         VALUES ($1, $2, tstzrange($3, $4, '[)'), 'MAINTENANCE')",
    )
    .bind(Uuid::now_v7())
    .bind(machine_id)
    .bind(ts("2027-01-01T05:00:00Z"))
    .bind(ts("2027-01-01T06:00:00Z"))
    .execute(&pool)
    .await
    .expect_err("overlapping active machine claim must fail with 23P01");

    assert!(
        matches!(StorageError::from_sqlx(err), StorageError::SlotConflict(_)),
        "expected SQLSTATE 23P01 mapped to StorageError::SlotConflict"
    );

    // Touching boundary [05:30, 07:30) must succeed (half-open [start, end))
    sqlx::query(
        "INSERT INTO machine_claims (id, machine_id, occupied, state)
         VALUES ($1, $2, tstzrange($3, $4, '[)'), 'CONFIRMED')",
    )
    .bind(Uuid::now_v7())
    .bind(machine_id)
    .bind(ts("2027-01-01T05:30:00Z"))
    .bind(ts("2027-01-01T07:30:00Z"))
    .execute(&pool)
    .await
    .expect("touching half-open boundary succeeds");
}

#[tokio::test]
async fn crew_capacity_slots_exclusion_constraint_returns_23p01_and_checks_non_negative() {
    let pool = setup_test_db().await;
    let org_id = Uuid::now_v7();
    let provider_id = Uuid::now_v7();
    let crew_id = Uuid::now_v7();

    sqlx::query("INSERT INTO organisations (id, org_type, legal_name, territory_code, status) VALUES ($1, 'LABOUR_AGENCY', 'Crew Org', 'MH-01', 'ACTIVE')")
        .bind(org_id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO providers (id, organisation_id, category, display_name, status) VALUES ($1, $2, 'LABOUR', 'Crew A', 'VERIFIED_ACTIVE')")
        .bind(provider_id).bind(org_id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO crews (id, provider_id, organisation_id, name, default_capacity) VALUES ($1, $2, $3, 'Crew A', 6)")
        .bind(crew_id).bind(provider_id).bind(org_id).execute(&pool).await.unwrap();

    // First shift: [02:30, 10:30)
    sqlx::query(
        "INSERT INTO crew_capacity_slots (slot_id, crew_id, shift_start, shift_end, capacity, reserved)
         VALUES ($1, $2, $3, $4, 6, 4)",
    )
    .bind(Uuid::now_v7())
    .bind(crew_id)
    .bind(ts("2027-01-02T02:30:00Z"))
    .bind(ts("2027-01-02T10:30:00Z"))
    .execute(&pool)
    .await
    .expect("first crew shift succeeds");

    // Overlapping shift: [08:00, 12:00) -> MUST fail with SQLSTATE 23P01
    let overlap_err = sqlx::query(
        "INSERT INTO crew_capacity_slots (slot_id, crew_id, shift_start, shift_end, capacity, reserved)
         VALUES ($1, $2, $3, $4, 6, 0)",
    )
    .bind(Uuid::now_v7())
    .bind(crew_id)
    .bind(ts("2027-01-02T08:00:00Z"))
    .bind(ts("2027-01-02T12:00:00Z"))
    .execute(&pool)
    .await
    .expect_err("overlapping crew shift must fail with 23P01");

    assert!(matches!(
        StorageError::from_sqlx(overlap_err),
        StorageError::SlotConflict(_)
    ));

    // Over-capacity (reserved > capacity) -> MUST fail with SQLSTATE 23514
    let cap_err = sqlx::query(
        "INSERT INTO crew_capacity_slots (slot_id, crew_id, shift_start, shift_end, capacity, reserved)
         VALUES ($1, $2, $3, $4, 6, 8)",
    )
    .bind(Uuid::now_v7())
    .bind(crew_id)
    .bind(ts("2027-01-03T02:30:00Z"))
    .bind(ts("2027-01-03T10:30:00Z"))
    .execute(&pool)
    .await
    .expect_err("reserved > capacity must fail check constraint");

    assert!(matches!(
        StorageError::from_sqlx(cap_err),
        StorageError::CheckViolation(_)
    ));
}

#[tokio::test]
async fn official_receipt_keys_idempotency_and_inbound_events_enforce_uniqueness() {
    let pool = setup_test_db().await;
    let account_id = Uuid::now_v7();
    let org_id = Uuid::now_v7();
    let warehouse_id = Uuid::now_v7();
    let intake_id = Uuid::now_v7();
    let deposit_id = Uuid::now_v7();
    let assertion_id = Uuid::now_v7();

    sqlx::query("INSERT INTO accounts (id, status) VALUES ($1, 'ACTIVE')")
        .bind(account_id)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO organisations (id, org_type, legal_name, territory_code, status) VALUES ($1, 'WAREHOUSE_OPERATOR', 'WDRA WH', 'MH-01', 'ACTIVE')")
        .bind(org_id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO warehouses (id, organisation_id, name, status) VALUES ($1, $2, 'WH-1', 'VERIFIED_ACTIVE')")
        .bind(warehouse_id).bind(org_id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO intake_orders (id, warehouse_id, farmer_account_id, commodity, declared_quantity_literal, declared_quantity_unit, normalized_declared_kg, state, created_by) VALUES ($1, $2, $3, 'WHEAT', '20', 'quintal', 2000.000000, 'STORED', $3)")
        .bind(intake_id).bind(warehouse_id).bind(account_id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO deposits (id, intake_order_id, warehouse_id, farmer_account_id, commodity, measured_weight_kg, grade) VALUES ($1, $2, $3, $4, 'WHEAT', 1995.500000, 'FAQ')")
        .bind(deposit_id).bind(intake_id).bind(warehouse_id).bind(account_id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO assertions (id, subject_type, subject_id, assertion_kind, source_reference, source_version, observed_at, trust_level) VALUES ($1, 'DEPOSIT', $2, 'RECEIPT_ISSUED', 'NERL-TEST', 'v1', now(), 'OFFICIAL_SOURCE')")
        .bind(assertion_id).bind(deposit_id).execute(&pool).await.unwrap();

    let receipt_ref = format!("ENWR-{}", Uuid::now_v7());
    sqlx::query("INSERT INTO official_receipt_keys (repository_id, receipt_ref, deposit_id, evidence_id) VALUES ('NERL', $1, $2, $3)")
        .bind(&receipt_ref).bind(deposit_id).bind(assertion_id).execute(&pool).await.unwrap();

    let dup_receipt = sqlx::query("INSERT INTO official_receipt_keys (repository_id, receipt_ref, deposit_id, evidence_id) VALUES ('NERL', $1, $2, $3)")
        .bind(&receipt_ref).bind(deposit_id).bind(assertion_id).execute(&pool).await
        .expect_err("duplicate official_receipt_keys must fail with unique violation");
    assert!(matches!(
        StorageError::from_sqlx(dup_receipt),
        StorageError::UniqueViolation(_)
    ));

    // request_idempotency unique PK
    let idem_key = format!("idem-{}", Uuid::now_v7());
    sqlx::query("INSERT INTO request_idempotency (actor_id, operation, idem_key, request_sha256) VALUES ($1, 'CONFIRM_QUOTE', $2, 'abc123')")
        .bind(account_id).bind(&idem_key).execute(&pool).await.unwrap();
    let dup_idem = sqlx::query("INSERT INTO request_idempotency (actor_id, operation, idem_key, request_sha256) VALUES ($1, 'CONFIRM_QUOTE', $2, 'def456')")
        .bind(account_id).bind(&idem_key).execute(&pool).await
        .expect_err("duplicate request_idempotency must fail");
    assert!(matches!(
        StorageError::from_sqlx(dup_idem),
        StorageError::UniqueViolation(_)
    ));

    // inbound_events unique (provider, external_id)
    let ext_id = format!("evt-{}", Uuid::now_v7());
    sqlx::query("INSERT INTO inbound_events (id, provider, external_id, payload_hash, status) VALUES ($1, 'TELEGRAM', $2, 'h1', 'RECEIVED')")
        .bind(Uuid::now_v7()).bind(&ext_id).execute(&pool).await.unwrap();
    let dup_inbound = sqlx::query("INSERT INTO inbound_events (id, provider, external_id, payload_hash, status) VALUES ($1, 'TELEGRAM', $2, 'h2', 'RECEIVED')")
        .bind(Uuid::now_v7()).bind(&ext_id).execute(&pool).await
        .expect_err("duplicate inbound_events must fail");
    assert!(matches!(
        StorageError::from_sqlx(dup_inbound),
        StorageError::UniqueViolation(_)
    ));
}

#[tokio::test]
async fn journal_entries_enforce_balanced_debit_and_credit_paise() {
    let pool = setup_test_db().await;
    let entry_id = Uuid::now_v7();

    // Unbalanced transaction must fail at COMMIT
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("INSERT INTO journal_entries (id, description) VALUES ($1, 'Unbalanced test')")
        .bind(entry_id)
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("INSERT INTO journal_lines (id, journal_entry_id, account_code, debit_paise, credit_paise) VALUES ($1, $2, 'CASH_RECEIVABLE', 240000, 0)")
        .bind(Uuid::now_v7()).bind(entry_id).execute(&mut *tx).await.unwrap();
    sqlx::query("INSERT INTO journal_lines (id, journal_entry_id, account_code, debit_paise, credit_paise) VALUES ($1, $2, 'PROVIDER_PAYABLE', 0, 235000)")
        .bind(Uuid::now_v7()).bind(entry_id).execute(&mut *tx).await.unwrap();
    let commit_err = tx
        .commit()
        .await
        .expect_err("unbalanced journal must fail commit");
    assert!(matches!(
        StorageError::from_sqlx(commit_err),
        StorageError::CheckViolation(_)
    ));

    // Balanced transaction must succeed
    let balanced_id = Uuid::now_v7();
    let mut tx2 = pool.begin().await.unwrap();
    sqlx::query("INSERT INTO journal_entries (id, description) VALUES ($1, 'Balanced test')")
        .bind(balanced_id)
        .execute(&mut *tx2)
        .await
        .unwrap();
    sqlx::query("INSERT INTO journal_lines (id, journal_entry_id, account_code, debit_paise, credit_paise) VALUES ($1, $2, 'CASH_RECEIVABLE', 240000, 0)")
        .bind(Uuid::now_v7()).bind(balanced_id).execute(&mut *tx2).await.unwrap();
    sqlx::query("INSERT INTO journal_lines (id, journal_entry_id, account_code, debit_paise, credit_paise) VALUES ($1, $2, 'PROVIDER_PAYABLE', 0, 235000)")
        .bind(Uuid::now_v7()).bind(balanced_id).execute(&mut *tx2).await.unwrap();
    sqlx::query("INSERT INTO journal_lines (id, journal_entry_id, account_code, debit_paise, credit_paise) VALUES ($1, $2, 'PLATFORM_FEE', 0, 5000)")
        .bind(Uuid::now_v7()).bind(balanced_id).execute(&mut *tx2).await.unwrap();
    tx2.commit()
        .await
        .expect("balanced journal commits cleanly");
}
