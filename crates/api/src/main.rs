use std::net::SocketAddr;
use std::sync::Arc;

use khetraah_api::{build_router, AppState};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("info".parse().unwrap()))
        .init();

    let tg_secret =
        std::env::var("TELEGRAM_WEBHOOK_SECRET").unwrap_or_else(|_| "pilot-telegram-secret".into());
    let state = Arc::new(
        AppState::new_pilot_launch(tg_secret)
            .expect("failed to initialize pilot channel adapter registry"),
    );

    let app = build_router(state);
    let addr: SocketAddr = if let Ok(bind_addr) = std::env::var("API_BIND_ADDR") {
        bind_addr.parse().expect("Invalid API_BIND_ADDR")
    } else {
        let port: u16 = std::env::var("PORT")
            .ok()
            .and_then(|p| p.parse().ok())
            .unwrap_or(8080);
        SocketAddr::from(([127, 0, 0, 1], port))
    };

    tracing::info!("KhetRaah compliance-gated pilot API listening on {}", addr);
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, app).await.expect("server error");
}
