use khetraah_storage::{connect_pool, count_required_extensions, run_migrations};
use std::env;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let database_url = env::var("DATABASE_URL")
        .unwrap_or_else(|_| "postgres://postgres:postgres@127.0.0.1:5432/khetraah_dev".to_string());

    let pool = connect_pool(&database_url).await?;
    run_migrations(&pool).await?;
    let ext_count = count_required_extensions(&pool).await?;
    if ext_count < 3 {
        return Err(format!(
            "Expected all 3 PostgreSQL extensions (btree_gist, postgis, vector), found {ext_count}"
        )
        .into());
    }
    println!(
        "Applied all 22-aggregate SQLx migrations cleanly (extensions verified: {ext_count}/3)."
    );
    Ok(())
}
