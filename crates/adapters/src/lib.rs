//! External channel and partner adapter boundary traits per Buildbook Section 5.1.
//!
//! Messaging adapters are never state authorities; unapproved live connectors remain fail-closed.

use async_trait::async_trait;
use khetraah_contracts::EventEnvelope;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AdapterError {
    #[error("signature verification failed")]
    InvalidSignature,
    #[error("channel or connector capability gate is closed: {0}")]
    CapabilityGateClosed(String),
    #[error("upstream source unavailable: {0}")]
    SourceUnavailable(String),
    #[error("outbound send rejected by policy: {0}")]
    PolicyRejected(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChannelCapability {
    pub channel: String,
    pub enabled: bool,
    pub supports_voice: bool,
    pub supports_templates: bool,
    pub active_service_window: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidatedInboundPayload {
    pub provider: String,
    pub external_id: String,
    pub payload_hash: String,
    pub sanitized_body: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenderedMessage {
    pub template_id: String,
    pub locale: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeliveryReceipt {
    pub provider_message_id: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdapterHealth {
    pub adapter: String,
    pub healthy: bool,
    pub detail: String,
}

/// Canonical Rust `ChannelAdapter` trait per Buildbook Section 5.1.
#[async_trait]
pub trait ChannelAdapter: Send + Sync {
    async fn validate(
        &self,
        raw_body: &[u8],
        headers: &BTreeMap<String, String>,
    ) -> Result<ValidatedInboundPayload, AdapterError>;

    async fn normalize(
        &self,
        validated: ValidatedInboundPayload,
    ) -> Result<EventEnvelope, AdapterError>;

    async fn capability(
        &self,
        account_id: &str,
        region: &str,
    ) -> Result<ChannelCapability, AdapterError>;

    fn render(
        &self,
        payload: &serde_json::Value,
        locale: &str,
    ) -> Result<RenderedMessage, AdapterError>;

    async fn send(
        &self,
        recipient_ref: &str,
        message: &RenderedMessage,
        purpose: &str,
    ) -> Result<DeliveryReceipt, AdapterError>;

    async fn read_delivery(
        &self,
        provider_message_id: &str,
    ) -> Result<DeliveryReceipt, AdapterError>;

    async fn health(&self) -> AdapterHealth;
}

/// Marker boundary traits for external regulated/partner connectors (Buildbook Section 5.1 table).
pub trait FarmsChcConnector: Send + Sync {}
pub trait SoilSourceConnector: Send + Sync {}
pub trait SeedRegistryConnector: Send + Sync {}
pub trait WarehouseConnector: Send + Sync {}
pub trait LenderConnector: Send + Sync {}
pub trait PspConnector: Send + Sync {}
pub trait OtpConnector: Send + Sync {}
pub trait WeatherRoutingConnector: Send + Sync {}
