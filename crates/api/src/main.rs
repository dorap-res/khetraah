use khetraah_api::{build_router, AppState};
use std::net::SocketAddr;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("info".parse().unwrap()))
        .init();

    let bind_addr = std::env::var("API_BIND_ADDR").unwrap_or_else(|_| {
        let port = std::env::var("PORT").unwrap_or_else(|_| "8080".to_string());
        format!("127.0.0.1:{port}")
    });
    let addr: SocketAddr = bind_addr.parse().expect("Invalid API_BIND_ADDR");

    let state = AppState::new_pilot_staged();
    let app = build_router(state);

    tracing::info!("KhetRaah Rust API listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");
    axum::serve(listener, app).await.expect("Server error");
}
