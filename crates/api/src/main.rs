use std::net::SocketAddr;
use std::sync::Arc;

use khetraah_api::{build_router, AppState};
use khetraah_contracts::SystemClock;
use khetraah_domain::{validate_startup_config, StartupConfig};
use khetraah_storage::{connect_pool, run_migrations};
use tracing::info;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,khetraah=debug".into()),
        )
        .init();

    let startup = StartupConfig::from_process_env();
    validate_startup_config(&startup)?;

    let database_url = std::env::var("DATABASE_URL")
        .map_err(|_| "DATABASE_URL environment variable is required")?;
    let bind_addr: SocketAddr = std::env::var("API_BIND_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8080".to_string())
        .parse()?;

    let pool = connect_pool(&database_url).await?;
    run_migrations(&pool).await?;

    let state = AppState {
        pool,
        clock: Arc::new(SystemClock),
    };
    let app = build_router(state);

    let listener = tokio::net::TcpListener::bind(bind_addr).await?;
    info!(%bind_addr, "khetraah-api listening");
    axum::serve(listener, app).await?;
    Ok(())
}
