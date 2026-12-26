use super::{
    check_common_send_policy, region_and_account_allowed, AdapterHealth, CanonicalEvent,
    ChannelAdapter, ChannelError, DeliveryReceipt, DeliveryStatus, OutboundMessage,
    RenderedMessage, RuntimeChannelCapability, SafeResponse, SendPolicy, ValidatedInbound,
};
use chrono::Utc;
use khetraah_contracts::{ChannelCapabilityConfig, ChannelId, ConnectorMode};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::RwLock;
use uuid::Uuid;

pub struct TelegramChannelAdapter {
    webhook_secret: String,
    outbound_calls: AtomicUsize,
    deliveries: RwLock<BTreeMap<String, DeliveryStatus>>,
}

impl TelegramChannelAdapter {
    pub fn new(webhook_secret: impl Into<String>) -> Self {
        Self {
            webhook_secret: webhook_secret.into(),
            outbound_calls: AtomicUsize::new(0),
            deliveries: RwLock::new(BTreeMap::new()),
        }
    }
}

impl ChannelAdapter for TelegramChannelAdapter {
    fn channel_id(&self) -> ChannelId {
        ChannelId::Telegram
    }

    fn validate(
        &self,
        raw: &[u8],
        headers: &BTreeMap<String, String>,
    ) -> Result<ValidatedInbound, ChannelError> {
        let provided = headers
            .get("x-telegram-bot-api-secret-token")
            .or_else(|| headers.get("X-Telegram-Bot-Api-Secret-Token"))
            .map(String::as_str)
            .unwrap_or("");

        if provided != self.webhook_secret {
            return Err(ChannelError::InvalidSignature {
                channel: ChannelId::Telegram,
                reason: "X-Telegram-Bot-Api-Secret-Token mismatch".to_string(),
            });
        }

        let v: serde_json::Value =
            serde_json::from_slice(raw).map_err(|e| ChannelError::InvalidPayload {
                channel: ChannelId::Telegram,
                reason: e.to_string(),
            })?;

        let update_id = v.get("update_id").and_then(|u| u.as_i64()).ok_or_else(|| {
            ChannelError::InvalidPayload {
                channel: ChannelId::Telegram,
                reason: "missing update_id".to_string(),
            }
        })?;
        let message = v
            .get("message")
            .ok_or_else(|| ChannelError::InvalidPayload {
                channel: ChannelId::Telegram,
                reason: "missing message object".to_string(),
            })?;
        let text = message
            .get("text")
            .and_then(|t| t.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if text.is_empty() {
            return Err(ChannelError::InvalidPayload {
                channel: ChannelId::Telegram,
                reason: "empty message.text".to_string(),
            });
        }
        let user_id = message
            .get("from")
            .and_then(|f| f.get("id"))
            .and_then(|id| id.as_i64())
            .ok_or_else(|| ChannelError::InvalidPayload {
                channel: ChannelId::Telegram,
                reason: "missing message.from.id".to_string(),
            })?;

        Ok(ValidatedInbound {
            channel: ChannelId::Telegram,
            external_event_id: format!("tg-upd-{update_id}"),
            external_subject_id: format!("tg-user-{user_id}"),
            text,
            received_at: Utc::now(),
        })
    }

    fn normalize(&self, validated: ValidatedInbound) -> Result<CanonicalEvent, ChannelError> {
        // Guardrail: never infer account merge by Telegram handle or phone.
        Ok(CanonicalEvent {
            event_id: Uuid::new_v4(),
            channel: ChannelId::Telegram,
            external_event_id: validated.external_event_id,
            external_subject_id: validated.external_subject_id,
            inferred_phone_merge: false,
            text: validated.text,
            occurred_at: validated.received_at,
        })
    }

    fn capability(
        &self,
        account: &str,
        region: &str,
        cfg: &ChannelCapabilityConfig,
    ) -> RuntimeChannelCapability {
        let active = cfg.mode == ConnectorMode::Production
            && region_and_account_allowed(account, region, cfg);
        RuntimeChannelCapability {
            channel: ChannelId::Telegram,
            mode: cfg.mode,
            active_for_account: active,
            service_window_hours: None,
            fallback_channel: ChannelId::Pwa,
            reason: if active {
                "Telegram Bot API active on day one for pilot cluster.".to_string()
            } else {
                "Telegram channel gated for this region/account; use PWA.".to_string()
            },
        }
    }

    fn render(&self, response: &SafeResponse) -> Result<RenderedMessage, ChannelError> {
        let status_line = response
            .provenance
            .as_ref()
            .map(|p| {
                format!(
                    "\nStatus: {} ({})\nFreshness: {}\nNext step: {}",
                    p.plain_language_status,
                    p.verification_label,
                    p.freshness_timestamp.to_rfc3339(),
                    p.next_manual_action
                )
            })
            .unwrap_or_default();
        let text = format!(
            "[Case {}] {}\n{}{}\nOpen details: {}",
            response.case_id, response.headline, response.body, status_line, response.deep_link
        );
        Ok(RenderedMessage {
            channel: ChannelId::Telegram,
            text,
            deep_link: response.deep_link.clone(),
        })
    }

    fn send(
        &self,
        message: &OutboundMessage,
        policy: &SendPolicy,
        cfg: &ChannelCapabilityConfig,
    ) -> Result<DeliveryReceipt, ChannelError> {
        check_common_send_policy(ChannelId::Telegram, policy)?;
        let cap = self.capability(&message.account_id, &message.region, cfg);
        if !cap.active_for_account {
            return Err(ChannelError::GateClosed {
                channel: ChannelId::Telegram,
                mode: cfg.mode,
                region: message.region.clone(),
                account: message.account_id.clone(),
                reason: cap.reason,
            });
        }

        self.outbound_calls.fetch_add(1, Ordering::SeqCst);
        let id = format!("tg-msg-{}", Uuid::new_v4());
        if let Ok(mut map) = self.deliveries.write() {
            map.insert(id.clone(), DeliveryStatus::Delivered);
        }
        Ok(DeliveryReceipt {
            external_id: id,
            channel: ChannelId::Telegram,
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
            channel: ChannelId::Telegram,
            healthy: true,
            detail: "Telegram Bot API adapter ready".to_string(),
        }
    }

    fn outbound_call_count(&self) -> usize {
        self.outbound_calls.load(Ordering::SeqCst)
    }
}
