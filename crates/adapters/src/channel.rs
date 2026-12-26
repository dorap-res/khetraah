use std::collections::HashMap;

use chrono::{DateTime, Utc};
use khetraah_domain::flags::{Channel, GateError, SaathiDeskReferral};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValidatedInboundPayload {
    pub channel: Channel,
    pub external_event_id: String,
    pub external_subject_id: String,
    pub text: String,
    pub locale: String,
    pub received_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CanonicalChannelEvent {
    pub event_id: Uuid,
    pub channel: Channel,
    pub external_event_id: String,
    pub external_subject_id: String,
    pub text: String,
    pub locale: String,
    pub received_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChannelCapability {
    pub channel: Channel,
    pub enabled: bool,
    pub supports_buttons: bool,
    pub supports_voice_upload: bool,
    pub supports_media_upload: bool,
    pub requires_service_window: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SafeResponsePayload {
    pub title: String,
    pub body_en: String,
    pub body_mr: String,
    pub menu_items: Vec<MenuAction>,
    pub saathi_desk: Option<SaathiDeskReferral>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MenuAction {
    pub id: String,
    pub label: String,
    pub enabled: bool,
    pub notice: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RenderedMessage {
    pub channel: Channel,
    pub recipient_subject_id: String,
    pub text: String,
    pub buttons: Vec<MenuAction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutboundPolicy {
    pub opted_in: bool,
    pub quiet_hours_active: bool,
    pub purpose: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeliveryReceipt {
    pub delivery_id: String,
    pub channel: Channel,
    pub delivered: bool,
    pub business_state_changed: bool,
    pub sent_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdapterHealth {
    pub channel: Channel,
    pub healthy: bool,
    pub credentials_loaded: bool,
    pub detail: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum AdapterError {
    #[error(transparent)]
    Gate(#[from] GateError),
    #[error("unauthorized webhook or invalid channel signature")]
    InvalidSignature,
    #[error("invalid inbound payload: {0}")]
    InvalidPayload(String),
    #[error("outbound send blocked by policy: {0}")]
    PolicyBlocked(String),
    #[error("forbidden credentials provided for hard-disabled channel {0:?}")]
    ForbiddenDisabledChannelCredentials(Channel),
    #[error("channel adapter {0:?} is not initialized in production configuration")]
    AdapterNotInitialized(Channel),
}

/// Canonical Rust `ChannelAdapter` contract (Buildbook Section 5.1).
pub trait ChannelAdapter: Send + Sync {
    fn channel(&self) -> Channel;

    fn validate(
        &self,
        raw_body: &[u8],
        headers: &HashMap<String, String>,
    ) -> Result<ValidatedInboundPayload, AdapterError>;

    fn normalize(&self, validated: ValidatedInboundPayload) -> CanonicalChannelEvent {
        CanonicalChannelEvent {
            event_id: Uuid::new_v4(),
            channel: validated.channel,
            external_event_id: validated.external_event_id,
            external_subject_id: validated.external_subject_id,
            text: validated.text,
            locale: validated.locale,
            received_at: validated.received_at,
        }
    }

    fn capability(&self, account_id: Option<Uuid>, region_cluster: &str) -> ChannelCapability;

    fn render(&self, recipient_subject_id: &str, response: &SafeResponsePayload)
        -> RenderedMessage;

    fn send(
        &self,
        message: &RenderedMessage,
        policy: &OutboundPolicy,
    ) -> Result<DeliveryReceipt, AdapterError>;

    fn read_delivery(&self, delivery_id: &str) -> Option<DeliveryReceipt>;

    fn health(&self) -> AdapterHealth;
}
