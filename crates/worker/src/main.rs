use std::sync::Arc;
use std::time::Duration;

use khetraah_adapters::RecordingOutboxDispatcher;
use khetraah_contracts::SystemClock;
use khetraah_domain::{validate_startup_config, StartupConfig};
use khetraah_storage::{connect_pool, run_migrations};
use khetraah_worker::WorkerEngine;
use tracing::{error, info};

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
    let poll_ms: u64 = std::env::var("WORKER_POLL_INTERVAL_MS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(1000);

    let pool = connect_pool(&database_url).await?;
    run_migrations(&pool).await?;

    let dispatcher = Arc::new(RecordingOutboxDispatcher::new(startup.env)?);
    let engine = WorkerEngine::new(pool, Arc::new(SystemClock), dispatcher);

    info!("khetraah-worker started (poll_ms={poll_ms})");
    loop {
        match engine.tick().await {
            Ok(summary) => {
                if summary.inbound_processed > 0
                    || summary.holds_expired > 0
                    || summary.outbox_dispatched > 0
                {
                    info!(?summary, "worker tick processed work");
                }
            }
            Err(err) => {
                error!(error = %err, "worker tick failed");
            }
        }
        tokio::time::sleep(Duration::from_millis(poll_ms)).await;
    }
}
