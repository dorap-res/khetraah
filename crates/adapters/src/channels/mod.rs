pub mod arattai;
pub mod pwa;
pub mod telegram;
pub mod whatsapp;

use chrono::{DateTime, Utc};
use khetraah_contracts::{ChannelCapabilityConfig, ChannelId, ConnectorMode, ProvenanceEnvelope};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ChannelError {
    #[error("inbound signature or secret validation failed on {channel}: {reason}")]
    InvalidSignature { channel: ChannelId, reason: String },
    #[error("malformed payload on {channel}: {reason}")]
    InvalidPayload { channel: ChannelId, reason: String },
    #[error(
        "channel {channel} is gated ({mode}) for region '{region}' / account '{account}': {reason}"
    )]
    GateClosed {
        channel: ChannelId,
        mode: ConnectorMode,
        region: String,
        account: String,
        reason: String,
    },
    #[error("service window closed on {channel} (window={window_hours}h): free-form outbound blocked; use approved template or PWA fallback")]
    ServiceWindowClosed {
        channel: ChannelId,
        window_hours: u32,
    },
    #[error("outbound message blocked on {channel}: {reason}")]
    PolicyBlocked { channel: ChannelId, reason: String },
    #[error("delivery receipt not found: {0}")]
    DeliveryNotFound(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValidatedInbound {
    pub channel: ChannelId,
    pub external_event_id: String,
    pub external_subject_id: String,
    pub text: String,
    pub received_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CanonicalEvent {
    pub event_id: Uuid,
    pub channel: ChannelId,
    pub external_event_id: String,
    pub external_subject_id: String,
    pub inferred_phone_merge: bool,
    pub text: String,
    pub occurred_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuntimeChannelCapability {
    pub channel: ChannelId,
    pub mode: ConnectorMode,
    pub active_for_account: bool,
    pub service_window_hours: Option<u32>,
    pub fallback_channel: ChannelId,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SafeResponse {
    pub case_id: String,
    pub headline: String,
    pub body: String,
    pub deep_link: String,
    pub provenance: Option<ProvenanceEnvelope>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RenderedMessage {
    pub channel: ChannelId,
    pub text: String,
    pub deep_link: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutboundMessage {
    pub account_id: String,
    pub region: String,
    pub text: String,
    pub is_template: bool,
    pub template_id: Option<String>,
    pub case_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SendPolicy {
    pub user_opted_in: bool,
    pub quiet_hours_active: bool,
    pub last_inbound_at: Option<DateTime<Utc>>,
    pub now: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DeliveryStatus {
    Queued,
    Delivered,
    Blocked,
    FallbackToPwa,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeliveryReceipt {
    pub external_id: String,
    pub channel: ChannelId,
    pub status: DeliveryStatus,
    pub recorded_at: DateTime<Utc>,
    pub delivery_is_not_business_status: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdapterHealth {
    pub channel: ChannelId,
    pub healthy: bool,
    pub detail: String,
}

/// Rust ChannelAdapter trait defined in KhetRaah_Engineering_Buildbook_v2.0.md:L347.
pub trait ChannelAdapter: Send + Sync {
    fn channel_id(&self) -> ChannelId;
    fn validate(
        &self,
        raw: &[u8],
        headers: &BTreeMap<String, String>,
    ) -> Result<ValidatedInbound, ChannelError>;
    fn normalize(&self, validated: ValidatedInbound) -> Result<CanonicalEvent, ChannelError>;
    fn capability(
        &self,
        account: &str,
        region: &str,
        cfg: &ChannelCapabilityConfig,
    ) -> RuntimeChannelCapability;
    fn render(&self, response: &SafeResponse) -> Result<RenderedMessage, ChannelError>;
    fn send(
        &self,
        message: &OutboundMessage,
        policy: &SendPolicy,
        cfg: &ChannelCapabilityConfig,
    ) -> Result<DeliveryReceipt, ChannelError>;
    fn read_delivery(&self, external_id: &str) -> Result<DeliveryStatus, ChannelError>;
    fn health(&self) -> AdapterHealth;
    fn outbound_call_count(&self) -> usize;
}

pub(crate) fn region_and_account_allowed(
    account: &str,
    region: &str,
    cfg: &ChannelCapabilityConfig,
) -> bool {
    let region_ok = cfg
        .allowed_regions
        .iter()
        .any(|r| r == "*" || r.eq_ignore_ascii_case(region));
    let account_ok = cfg
        .allowed_accounts
        .iter()
        .any(|a| a == "*" || a == account);
    region_ok && account_ok
}

pub(crate) fn check_common_send_policy(
    channel: ChannelId,
    policy: &SendPolicy,
) -> Result<(), ChannelError> {
    if !policy.user_opted_in {
        return Err(ChannelError::PolicyBlocked {
            channel,
            reason: "User has not opted in or has unsubscribed.".to_string(),
        });
    }
    if policy.quiet_hours_active {
        return Err(ChannelError::PolicyBlocked {
            channel,
            reason: "Quiet hours active; non-urgent outbound deferred to PWA inbox.".to_string(),
        });
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScheduledNotificationOutcome {
    pub requested_channel: ChannelId,
    pub delivered_channel: ChannelId,
    pub fell_back_to_pwa: bool,
    pub blocked_reason: Option<String>,
    pub receipt: DeliveryReceipt,
}

/// Outbound scheduler enforcing channel eligibility, service-window gates, and safe PWA fallback.
pub struct OutboundScheduler {
    pub pwa: pwa::PwaChannelAdapter,
    pub telegram: telegram::TelegramChannelAdapter,
    pub whatsapp: whatsapp::WhatsAppChannelAdapter,
    pub arattai: arattai::ArattaiChannelAdapter,
}

impl OutboundScheduler {
    pub fn new(telegram_secret: impl Into<String>) -> Self {
        Self {
            pwa: pwa::PwaChannelAdapter::new(),
            telegram: telegram::TelegramChannelAdapter::new(telegram_secret),
            whatsapp: whatsapp::WhatsAppChannelAdapter::new(),
            arattai: arattai::ArattaiChannelAdapter::new(),
        }
    }

    pub fn adapter(&self, channel: ChannelId) -> &dyn ChannelAdapter {
        match channel {
            ChannelId::Pwa => &self.pwa,
            ChannelId::Telegram => &self.telegram,
            ChannelId::WhatsApp => &self.whatsapp,
            ChannelId::Arattai => &self.arattai,
        }
    }

    /// Routes an outbound notification. If the requested channel (e.g. WhatsApp or Arattai)
    /// is gated or its service window is closed, blocks the unapproved outbound call and
    /// delivers to the canonical PWA inbox instead.
    pub fn dispatch(
        &self,
        requested_channel: ChannelId,
        message: &OutboundMessage,
        policy: &SendPolicy,
        requested_cfg: &ChannelCapabilityConfig,
        pwa_cfg: &ChannelCapabilityConfig,
    ) -> Result<ScheduledNotificationOutcome, ChannelError> {
        let adapter = self.adapter(requested_channel);
        match adapter.send(message, policy, requested_cfg) {
            Ok(receipt) => Ok(ScheduledNotificationOutcome {
                requested_channel,
                delivered_channel: requested_channel,
                fell_back_to_pwa: false,
                blocked_reason: None,
                receipt,
            }),
            Err(err @ ChannelError::GateClosed { .. })
            | Err(err @ ChannelError::ServiceWindowClosed { .. }) => {
                // Never send to the unapproved/closed channel; deliver safely to canonical PWA inbox.
                let pwa_receipt = self.pwa.send(message, policy, pwa_cfg)?;
                Ok(ScheduledNotificationOutcome {
                    requested_channel,
                    delivered_channel: ChannelId::Pwa,
                    fell_back_to_pwa: true,
                    blocked_reason: Some(err.to_string()),
                    receipt: DeliveryReceipt {
                        status: DeliveryStatus::FallbackToPwa,
                        ..pwa_receipt
                    },
                })
            }
            Err(err) => Err(err),
        }
    }
}
