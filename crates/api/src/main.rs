use khetraah_api::routes::build_router;
use khetraah_api::state::AppState;
use std::path::PathBuf;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let bind_addr =
        std::env::var("KHETRAAH_BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:3000".to_string());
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

    let state = AppState::new(
        default_cluster,
        cap_path.exists().then_some(cap_path.as_path()),
        tg_secret,
    );
    let app = build_router(state, Some(web_dir.as_path()));

    let listener = tokio::net::TcpListener::bind(&bind_addr)
        .await
        .expect("bind TCP listener");
    tracing::info!("KhetRaah API & Harvest Ledger PWA listening on http://{bind_addr}");
    axum::serve(listener, app).await.expect("serve axum app");
}
