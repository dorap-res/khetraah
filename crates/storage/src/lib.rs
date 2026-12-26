//! KhetRaah v2.0 PostgreSQL/SQLx storage layer, migration runner, and constraint error mapping.

use khetraah_contracts::{golden::FixtureError, GoldenScenarioFixture};
use khetraah_domain::RuntimeEnvironment;
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::path::Path;
use thiserror::Error;

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("../../db/migrations");

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("slot exclusion conflict (SQLSTATE 23P01): {0}")]
    SlotConflict(String),
    #[error("unique constraint violation (SQLSTATE 23505): {0}")]
    UniqueViolation(String),
    #[error("check constraint violation (SQLSTATE 23514): {0}")]
    CheckViolation(String),
    #[error("database error: {0}")]
    Database(#[from] sqlx::Error),
    #[error("migration error: {0}")]
    Migration(#[from] sqlx::migrate::MigrateError),
    #[error("fixture error: {0}")]
    Fixture(#[from] FixtureError),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

impl StorageError {
    #[must_use]
    pub fn from_sqlx(err: sqlx::Error) -> Self {
        if let sqlx::Error::Database(ref db_err) = err {
            match db_err.code().as_deref() {
                Some("23P01") => return Self::SlotConflict(db_err.message().to_string()),
                Some("23505") => return Self::UniqueViolation(db_err.message().to_string()),
                Some("23514") => return Self::CheckViolation(db_err.message().to_string()),
                _ => {}
            }
        }
        Self::Database(err)
    }
}

pub async fn connect_pool(database_url: &str) -> Result<PgPool, StorageError> {
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(database_url)
        .await?;
    Ok(pool)
}

pub async fn run_migrations(pool: &PgPool) -> Result<(), StorageError> {
    MIGRATOR.run(pool).await?;
    Ok(())
}

/// Compile-time verified SQLx query checking required extensions (`btree_gist`, `postgis`, `vector`).
pub async fn count_required_extensions(pool: &PgPool) -> Result<i64, StorageError> {
    let count: i64 = sqlx::query_scalar!(
        r#"
        SELECT COUNT(*)::bigint AS "count!"
        FROM pg_extension
        WHERE extname IN ('btree_gist', 'postgis', 'vector')
        "#
    )
    .fetch_one(pool)
    .await?;
    Ok(count)
}

/// Loads and validates a golden fixture file, refusing `sandbox_only` fixtures in Production.
pub fn load_golden_fixture_for_env(
    path: &Path,
    env: RuntimeEnvironment,
) -> Result<GoldenScenarioFixture, StorageError> {
    let raw = std::fs::read_to_string(path)?;
    let fixture: GoldenScenarioFixture = serde_json::from_str(&raw)?;
    fixture.validate_for_environment(env)?;
    Ok(fixture)
}
