use khetraah_api::{build_router, AppState};
use khetraah_domain::RuntimeEnvironment;
use khetraah_storage::connect_pool;
use std::env;
use std::net::SocketAddr;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::from_default_env()
                .add_directive("info".parse().expect("valid tracing directive")),
        )
        .json()
        .init();

    let runtime_env = RuntimeEnvironment::from_env();
    // Guardrail: Production startup refuses demo/seed flags
    if runtime_env == RuntimeEnvironment::Production
        && env::var("KHETRAAH_DEMO_MODE").is_ok_and(|v| v == "true" || v == "1")
    {
        tracing::error!("Production startup refused: KHETRAAH_DEMO_MODE is enabled");
        std::process::exit(1);
    }

    let db = match env::var("DATABASE_URL") {
        Ok(url) if !url.is_empty() => Some(connect_pool(&url).await?),
        _ => None,
    };
    let internal_token = env::var("INTERNAL_SERVICE_TOKEN").ok();
    let app = build_router(AppState::new(runtime_env, db, internal_token));

    let addr: SocketAddr = env::var("BIND_ADDR")
        .or_else(|_| env::var("API_BIND_ADDR"))
        .unwrap_or_else(|_| "127.0.0.1:8080".to_string())
        .parse()?;
    tracing::info!(%addr, ?runtime_env, "Starting KhetRaah v2.0 API server");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}
