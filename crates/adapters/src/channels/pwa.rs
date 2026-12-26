use super::{
    check_common_send_policy, AdapterHealth, CanonicalEvent, ChannelAdapter, ChannelError,
    DeliveryReceipt, DeliveryStatus, OutboundMessage, RenderedMessage, RuntimeChannelCapability,
    SafeResponse, SendPolicy, ValidatedInbound,
};
use chrono::Utc;
use khetraah_contracts::{ChannelCapabilityConfig, ChannelId, ConnectorMode};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::RwLock;
use uuid::Uuid;

pub struct PwaChannelAdapter {
    outbound_calls: AtomicUsize,
    deliveries: RwLock<BTreeMap<String, DeliveryStatus>>,
}

impl Default for PwaChannelAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl PwaChannelAdapter {
    pub fn new() -> Self {
        Self {
            outbound_calls: AtomicUsize::new(0),
            deliveries: RwLock::new(BTreeMap::new()),
        }
    }
}

impl ChannelAdapter for PwaChannelAdapter {
    fn channel_id(&self) -> ChannelId {
        ChannelId::Pwa
    }

    fn validate(
        &self,
        raw: &[u8],
        _headers: &BTreeMap<String, String>,
    ) -> Result<ValidatedInbound, ChannelError> {
        let v: serde_json::Value =
            serde_json::from_slice(raw).map_err(|e| ChannelError::InvalidPayload {
                channel: ChannelId::Pwa,
                reason: e.to_string(),
            })?;
        let text = v
            .get("text")
            .and_then(|t| t.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if text.is_empty() {
            return Err(ChannelError::InvalidPayload {
                channel: ChannelId::Pwa,
                reason: "text field is required".to_string(),
            });
        }
        let external_subject_id = v
            .get("account_id")
            .and_then(|t| t.as_str())
            .unwrap_or("guest_pwa")
            .to_string();
        let external_event_id = v
            .get("event_id")
            .and_then(|t| t.as_str())
            .map(ToString::to_string)
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        Ok(ValidatedInbound {
            channel: ChannelId::Pwa,
            external_event_id,
            external_subject_id,
            text,
            received_at: Utc::now(),
        })
    }

    fn normalize(&self, validated: ValidatedInbound) -> Result<CanonicalEvent, ChannelError> {
        Ok(CanonicalEvent {
            event_id: Uuid::new_v4(),
            channel: ChannelId::Pwa,
            external_event_id: validated.external_event_id,
            external_subject_id: validated.external_subject_id,
            inferred_phone_merge: false,
            text: validated.text,
            occurred_at: validated.received_at,
        })
    }

    fn capability(
        &self,
        _account: &str,
        _region: &str,
        cfg: &ChannelCapabilityConfig,
    ) -> RuntimeChannelCapability {
        RuntimeChannelCapability {
            channel: ChannelId::Pwa,
            mode: cfg.mode,
            active_for_account: true,
            service_window_hours: None,
            fallback_channel: ChannelId::Pwa,
            reason: "First-party canonical PWA surface active on day one.".to_string(),
        }
    }

    fn render(&self, response: &SafeResponse) -> Result<RenderedMessage, ChannelError> {
        let mut text = format!("{} — {}", response.headline, response.body);
        if let Some(prov) = &response.provenance {
            text.push_str(&format!(
                "\n[{} | {} | Updated: {}]",
                prov.verification_label,
                prov.source_status,
                prov.freshness_timestamp.to_rfc3339()
            ));
        }
        Ok(RenderedMessage {
            channel: ChannelId::Pwa,
            text,
            deep_link: response.deep_link.clone(),
        })
    }

    fn send(
        &self,
        _message: &OutboundMessage,
        policy: &SendPolicy,
        _cfg: &ChannelCapabilityConfig,
    ) -> Result<DeliveryReceipt, ChannelError> {
        check_common_send_policy(ChannelId::Pwa, policy)?;
        self.outbound_calls.fetch_add(1, Ordering::SeqCst);
        let id = format!("pwa-{}", Uuid::new_v4());
        if let Ok(mut map) = self.deliveries.write() {
            map.insert(id.clone(), DeliveryStatus::Delivered);
        }
        Ok(DeliveryReceipt {
            external_id: id,
            channel: ChannelId::Pwa,
            status: DeliveryStatus::Delivered,
            recorded_at: policy.now,
            delivery_is_not_business_status: true,
        })
    }

    fn read_delivery(&self, external_id: &str) -> Result<DeliveryStatus, ChannelError> {
        self.deliveries
            .read()
            .ok()
            .and_then(|m| m.get(external_id).copied())
            .ok_or_else(|| ChannelError::DeliveryNotFound(external_id.to_string()))
    }

    fn health(&self) -> AdapterHealth {
        AdapterHealth {
            channel: ChannelId::Pwa,
            healthy: true,
            detail: format!("Active ({})", ConnectorMode::Production),
        }
    }

    fn outbound_call_count(&self) -> usize {
        self.outbound_calls.load(Ordering::SeqCst)
    }
}
