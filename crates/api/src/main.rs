use chrono::Utc;
use khetraah_api::{build_router, AppState};
use khetraah_storage::InMemoryRepository;
use std::net::SocketAddr;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "khetraah_api=info".into()),
        )
        .init();

    let repo = InMemoryRepository::new();
    let state = AppState::new(repo.clone());

    let app_env = std::env::var("KHETRAAH_ENV").unwrap_or_else(|_| "development".into());
    let seed_sandbox = std::env::var("KHETRAAH_SEED_SANDBOX")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);

    if seed_sandbox {
        if app_env.eq_ignore_ascii_case("production") {
            panic!("Buildbook Section 8 guardrail: refusing KHETRAAH_SEED_SANDBOX in production");
        }
        let now = Utc::now();
        let (baseline_id, anchor_id) = repo
            .seed_sandbox_demo(now)
            .expect("seed sandbox demo clusters");
        let _ = state.worker.process_outbox_once(now);
        tracing::info!(
            %baseline_id,
            %anchor_id,
            "Seeded non-production sandbox clusters for local verification"
        );
    }

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    tracing::info!("KhetRaah API listening on http://{addr}");
    tracing::info!("OPS-07 FPO Dashboard: http://{addr}/ops/fpo-dashboard");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind TCP listener");
    axum::serve(listener, build_router(state))
        .await
        .expect("serve HTTP API");
}
