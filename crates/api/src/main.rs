use khetraah_api::{build_router, routes, state, AppState};
use std::net::SocketAddr;
use std::path::PathBuf;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let bind_addr = std::env::var("API_BIND_ADDR")
        .or_else(|_| std::env::var("KHETRAAH_BIND_ADDR"))
        .unwrap_or_else(|_| "127.0.0.1:8080".to_string());
    let addr: SocketAddr = bind_addr.parse().expect("Invalid API_BIND_ADDR");

    let default_cluster =
        std::env::var("KHETRAAH_DEFAULT_CLUSTER").unwrap_or_else(|_| "khed-pune-mh".to_string());
    let cap_path = PathBuf::from(
        std::env::var("KHETRAAH_CAPABILITIES_PATH")
            .unwrap_or_else(|_| "config/capabilities.default.json".to_string()),
    );
    let tg_secret = std::env::var("KHETRAAH_TELEGRAM_WEBHOOK_SECRET")
        .unwrap_or_else(|_| "dev-telegram-secret".to_string());
    let web_dir =
        PathBuf::from(std::env::var("KHETRAAH_WEB_DIR").unwrap_or_else(|_| "apps/web".to_string()));

    let compliance_router = build_router(AppState::new_pilot_staged());
    let connector_state = state::AppState::new(
        default_cluster,
        cap_path.exists().then_some(cap_path.as_path()),
        tg_secret,
    );
    let connector_router = routes::build_router(
        connector_state,
        web_dir
            .join("index.html")
            .exists()
            .then_some(web_dir.as_path()),
    );
    let app = compliance_router.merge(connector_router);

    tracing::info!("KhetRaah API listening on http://{}", addr);
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");
    axum::serve(listener, app).await.expect("Server error");
}
