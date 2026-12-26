use std::sync::Mutex;

use chrono::{DateTime, Utc};
use khetraah_contracts::{DomainError, RuntimeEnvironment};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutboxDispatchRecord {
    pub event_id: Uuid,
    pub event_type: String,
    pub aggregate_type: String,
    pub aggregate_id: Uuid,
    pub occurred_at: DateTime<Utc>,
    pub payload: Value,
}

/// Outbound dispatcher invoked by the transactional worker outside any DB lock.
pub trait OutboxDispatcher: Send + Sync {
    fn dispatch(&self, record: &OutboxDispatchRecord) -> Result<(), DomainError>;
}

/// In-memory sandbox dispatcher for tests and local development.
/// Refused in production environments.
#[derive(Debug, Default)]
pub struct RecordingOutboxDispatcher {
    records: Mutex<Vec<OutboxDispatchRecord>>,
}

impl RecordingOutboxDispatcher {
    pub fn new(env: RuntimeEnvironment) -> Result<Self, DomainError> {
        if env.is_production() {
            return Err(DomainError::SandboxRefusedInProd(
                "RecordingOutboxDispatcher cannot be enabled in production".to_string(),
            ));
        }
        Ok(Self {
            records: Mutex::new(Vec::new()),
        })
    }

    pub fn dispatched(&self) -> Vec<OutboxDispatchRecord> {
        self.records.lock().expect("dispatcher lock").clone()
    }
}

impl OutboxDispatcher for RecordingOutboxDispatcher {
    fn dispatch(&self, record: &OutboxDispatchRecord) -> Result<(), DomainError> {
        self.records
            .lock()
            .expect("dispatcher lock")
            .push(record.clone());
        Ok(())
    }
}

/// Channel adapter boundary (Buildbook Section 5.1).
pub trait ChannelAdapter: Send + Sync {
    fn channel_name(&self) -> &'static str;
    fn validate_signature(&self, raw_body: &[u8], signature: &str) -> Result<(), DomainError>;
    fn health_ok(&self) -> bool;
}

/// Default no-op sandbox channel adapter (PWA/Telegram stub).
#[derive(Debug, Default)]
pub struct SandboxPwaAdapter;

impl ChannelAdapter for SandboxPwaAdapter {
    fn channel_name(&self) -> &'static str {
        "PWA"
    }

    fn validate_signature(&self, raw_body: &[u8], signature: &str) -> Result<(), DomainError> {
        if raw_body.is_empty() || signature.trim().is_empty() {
            return Err(DomainError::Validation(
                "missing raw body or webhook signature".to_string(),
            ));
        }
        Ok(())
    }

    fn health_ok(&self) -> bool {
        true
    }
}
