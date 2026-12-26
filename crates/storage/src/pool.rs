use khetraah_contracts::DomainError;
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;

pub async fn connect_pool(database_url: &str) -> Result<PgPool, DomainError> {
    PgPoolOptions::new()
        .max_connections(16)
        .connect(database_url)
        .await
        .map_err(|e| DomainError::Internal(format!("failed to connect to postgres: {e}")))
}

pub async fn run_migrations(pool: &PgPool) -> Result<(), DomainError> {
    sqlx::migrate!("../../db/migrations")
        .run(pool)
        .await
        .map_err(|e| DomainError::Internal(format!("failed to run migrations: {e}")))
}

/// Maps PostgreSQL errors to domain errors, specifically translating
/// SQLSTATE `23P01` (btree_gist exclusion violation) to `DomainError::SlotConflict`.
pub fn map_sqlx_error(err: sqlx::Error) -> DomainError {
    match err {
        sqlx::Error::RowNotFound => DomainError::NotFound("record not found".to_string()),
        sqlx::Error::Database(db_err) => {
            if let Some(code) = db_err.code() {
                if code == "23P01" {
                    return DomainError::SlotConflict(
                        "The requested interval overlaps an active hold, booking, or maintenance window."
                            .to_string(),
                    );
                }
                if code == "23514" {
                    // Check constraint violation (e.g. reserved BETWEEN 0 AND capacity)
                    return DomainError::SlotConflict(format!(
                        "capacity or range constraint violation: {}",
                        db_err.message()
                    ));
                }
            }
            DomainError::Internal(format!("database error: {}", db_err.message()))
        }
        other => DomainError::Internal(format!("database error: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn migrations_apply_cleanly() {
        let url = std::env::var("TEST_DATABASE_URL")
            .or_else(|_| std::env::var("DATABASE_URL"))
            .unwrap_or_else(|_| {
                "postgres://khetraah:khetraah@localhost:5432/khetraah_test".to_string()
            });
        let pool = connect_pool(&url).await.expect("connect postgres");
        run_migrations(&pool).await.expect("run migrations");
    }
}
