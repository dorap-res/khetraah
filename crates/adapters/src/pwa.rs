use std::collections::HashMap;
use std::sync::RwLock;

use chrono::Utc;
use khetraah_domain::flags::Channel;
use serde::Deserialize;
use uuid::Uuid;

use crate::channel::{
    AdapterError, AdapterHealth, ChannelAdapter, ChannelCapability, DeliveryReceipt,
    OutboundPolicy, RenderedMessage, SafeResponsePayload, ValidatedInboundPayload,
};

#[derive(Debug, Deserialize)]
struct PwaInboundDto {
    client_event_id: String,
    session_subject_id: String,
    text: String,
    #[serde(default = "default_locale")]
    locale: String,
}

fn default_locale() -> String {
    "mr-IN".to_string()
}

pub struct PwaAdapter {
    deliveries: RwLock<HashMap<String, DeliveryReceipt>>,
}

impl Default for PwaAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl PwaAdapter {
    pub fn new() -> Self {
        Self {
            deliveries: RwLock::new(HashMap::new()),
        }
    }
}

impl ChannelAdapter for PwaAdapter {
    fn channel(&self) -> Channel {
        Channel::Pwa
    }

    fn validate(
        &self,
        raw_body: &[u8],
        _headers: &HashMap<String, String>,
    ) -> Result<ValidatedInboundPayload, AdapterError> {
        let dto: PwaInboundDto = serde_json::from_slice(raw_body)
            .map_err(|e| AdapterError::InvalidPayload(e.to_string()))?;
        if dto.client_event_id.trim().is_empty() || dto.session_subject_id.trim().is_empty() {
            return Err(AdapterError::InvalidPayload(
                "client_event_id and session_subject_id required".to_string(),
            ));
        }
        Ok(ValidatedInboundPayload {
            channel: Channel::Pwa,
            external_event_id: dto.client_event_id,
            external_subject_id: dto.session_subject_id,
            text: dto.text,
            locale: dto.locale,
            received_at: Utc::now(),
        })
    }

    fn capability(&self, _account_id: Option<Uuid>, _region_cluster: &str) -> ChannelCapability {
        ChannelCapability {
            channel: Channel::Pwa,
            enabled: true,
            supports_buttons: true,
            supports_voice_upload: true,
            supports_media_upload: true,
            requires_service_window: false,
        }
    }

    fn render(
        &self,
        recipient_subject_id: &str,
        response: &SafeResponsePayload,
    ) -> RenderedMessage {
        let text = format!("{}\n{}", response.title, response.body_en);
        RenderedMessage {
            channel: Channel::Pwa,
            recipient_subject_id: recipient_subject_id.to_string(),
            text,
            buttons: response.menu_items.clone(),
        }
    }

    fn send(
        &self,
        message: &RenderedMessage,
        policy: &OutboundPolicy,
    ) -> Result<DeliveryReceipt, AdapterError> {
        if !policy.opted_in {
            return Err(AdapterError::PolicyBlocked(
                "recipient has not opted in".to_string(),
            ));
        }
        let delivery_id = format!("pwa-{}", Uuid::new_v4());
        let receipt = DeliveryReceipt {
            delivery_id: delivery_id.clone(),
            channel: Channel::Pwa,
            delivered: true,
            business_state_changed: false,
            sent_at: Utc::now(),
        };
        let _ = message;
        self.deliveries
            .write()
            .unwrap()
            .insert(delivery_id, receipt.clone());
        Ok(receipt)
    }

    fn read_delivery(&self, delivery_id: &str) -> Option<DeliveryReceipt> {
        self.deliveries.read().unwrap().get(delivery_id).cloned()
    }

    fn health(&self) -> AdapterHealth {
        AdapterHealth {
            channel: Channel::Pwa,
            healthy: true,
            credentials_loaded: false,
            detail: "First-party Harvest Ledger PWA active".to_string(),
        }
    }
}
