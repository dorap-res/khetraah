use std::net::SocketAddr;

use khetraah_api::{build_router, AppState};
use khetraah_storage::Storage;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("info".parse().unwrap()))
        .init();

    let database_url =
        std::env::var("DATABASE_URL").unwrap_or_else(|_| "sqlite://khetraah.db".to_string());
    let bind_addr = std::env::var("API_BIND_ADDR")
        .or_else(|_| std::env::var("BIND_ADDR"))
        .unwrap_or_else(|_| "127.0.0.1:8080".to_string());

    let storage = Storage::connect(&database_url, 8).await?;
    let state = AppState::new_pilot_staged().with_storage(storage);
    let app = build_router(state);

    let addr: SocketAddr = bind_addr.parse()?;
    tracing::info!("KhetRaah API listening on {addr}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}
