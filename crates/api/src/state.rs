use chrono::Utc;
use khetraah_adapters::channels::OutboundScheduler;
use khetraah_adapters::connectors::ConnectorSuite;
use khetraah_domain::capability::CapabilityRegistry;
use khetraah_domain::fpo_desk::FpoTicketQueue;
use std::path::Path;
use std::sync::{Arc, RwLock};

#[derive(Clone)]
pub struct AppState {
    pub default_cluster: String,
    pub registry: Arc<RwLock<CapabilityRegistry>>,
    pub fpo_desk: Arc<RwLock<FpoTicketQueue>>,
    pub connectors: Arc<ConnectorSuite>,
    pub scheduler: Arc<OutboundScheduler>,
}

impl AppState {
    pub fn new(
        default_cluster: impl Into<String>,
        capabilities_path: Option<&Path>,
        telegram_secret: impl Into<String>,
    ) -> Self {
        let default_cluster = default_cluster.into();
        let registry = capabilities_path
            .and_then(|p| CapabilityRegistry::from_json_file(p).ok())
            .unwrap_or_else(|| {
                CapabilityRegistry::day_one_default(
                    default_cluster.clone(),
                    "IN-MH-PUNE-KHED",
                    Utc::now(),
                )
            });

        Self {
            default_cluster,
            registry: Arc::new(RwLock::new(registry)),
            fpo_desk: Arc::new(RwLock::new(FpoTicketQueue::new())),
            connectors: Arc::new(ConnectorSuite::new()),
            scheduler: Arc::new(OutboundScheduler::new(telegram_secret)),
        }
    }
}
