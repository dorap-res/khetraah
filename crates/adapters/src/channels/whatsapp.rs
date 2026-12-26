use super::{
    check_common_send_policy, region_and_account_allowed, AdapterHealth, CanonicalEvent,
    ChannelAdapter, ChannelError, DeliveryReceipt, DeliveryStatus, OutboundMessage,
    RenderedMessage, RuntimeChannelCapability, SafeResponse, SendPolicy, ValidatedInbound,
};
use chrono::Duration;
use khetraah_contracts::{ChannelCapabilityConfig, ChannelId, ConnectorMode};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::RwLock;
use uuid::Uuid;

/// Gated WhatsApp Business adapter enforcing:
/// 1. Region/account capability flag + `PRODUCTION` mode
/// 2. Written AI primary-use eligibility (WhatsApp Business Solution Terms)
/// 3. 24-hour customer service window (free-form blocked when closed; requires approved template)
pub struct WhatsAppChannelAdapter {
    outbound_calls: AtomicUsize,
    deliveries: RwLock<BTreeMap<String, DeliveryStatus>>,
}

impl Default for WhatsAppChannelAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl WhatsAppChannelAdapter {
    pub fn new() -> Self {
        Self {
            outbound_calls: AtomicUsize::new(0),
            deliveries: RwLock::new(BTreeMap::new()),
        }
    }
}

impl ChannelAdapter for WhatsAppChannelAdapter {
    fn channel_id(&self) -> ChannelId {
        ChannelId::WhatsApp
    }

    fn validate(
        &self,
        _raw: &[u8],
        _headers: &BTreeMap<String, String>,
    ) -> Result<ValidatedInbound, ChannelError> {
        Err(ChannelError::GateClosed {
            channel: ChannelId::WhatsApp,
            mode: ConnectorMode::ManualFallback,
            region: "unapproved".to_string(),
            account: "unapproved".to_string(),
            reason: "WhatsApp webhook intake is gated until written AI primary-use eligibility and partner approval are recorded.".to_string(),
        })
    }

    fn normalize(&self, validated: ValidatedInbound) -> Result<CanonicalEvent, ChannelError> {
        Ok(CanonicalEvent {
            event_id: Uuid::new_v4(),
            channel: ChannelId::WhatsApp,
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
            && cfg.ai_primary_use_eligibility_approved
            && cfg.templates_approved
            && region_and_account_allowed(account, region, cfg);

        let reason = if cfg.mode != ConnectorMode::Production {
            "WhatsApp is in MANUAL_FALLBACK pending written Business Solution Terms eligibility and approval."
                .to_string()
        } else if !cfg.ai_primary_use_eligibility_approved {
            "WhatsApp AI primary-use eligibility not approved.".to_string()
        } else if !cfg.templates_approved {
            "WhatsApp templates not approved.".to_string()
        } else if !region_and_account_allowed(account, region, cfg) {
            "Region or account not allowlisted for WhatsApp.".to_string()
        } else {
            "WhatsApp approved for this region/account within 24h service window or approved templates."
                .to_string()
        };

        RuntimeChannelCapability {
            channel: ChannelId::WhatsApp,
            mode: cfg.mode,
            active_for_account: active,
            service_window_hours: cfg.service_window_hours.or(Some(24)),
            fallback_channel: ChannelId::Pwa,
            reason,
        }
    }

    fn render(&self, response: &SafeResponse) -> Result<RenderedMessage, ChannelError> {
        Ok(RenderedMessage {
            channel: ChannelId::WhatsApp,
            text: format!(
                "[Case {}] {} — {} ({})",
                response.case_id, response.headline, response.body, response.deep_link
            ),
            deep_link: response.deep_link.clone(),
        })
    }

    fn send(
        &self,
        message: &OutboundMessage,
        policy: &SendPolicy,
        cfg: &ChannelCapabilityConfig,
    ) -> Result<DeliveryReceipt, ChannelError> {
        check_common_send_policy(ChannelId::WhatsApp, policy)?;
        let cap = self.capability(&message.account_id, &message.region, cfg);
        if !cap.active_for_account {
            return Err(ChannelError::GateClosed {
                channel: ChannelId::WhatsApp,
                mode: cfg.mode,
                region: message.region.clone(),
                account: message.account_id.clone(),
                reason: cap.reason,
            });
        }

        let window_hours = cfg.service_window_hours.unwrap_or(24);
        let window_open = policy
            .last_inbound_at
            .map(|ts| {
                policy.now.signed_duration_since(ts) <= Duration::hours(i64::from(window_hours))
            })
            .unwrap_or(false);

        if !window_open
            && (!message.is_template
                || message
                    .template_id
                    .as_deref()
                    .unwrap_or("")
                    .trim()
                    .is_empty())
        {
            return Err(ChannelError::ServiceWindowClosed {
                channel: ChannelId::WhatsApp,
                window_hours,
            });
        }

        self.outbound_calls.fetch_add(1, Ordering::SeqCst);
        let id = format!("wa-msg-{}", Uuid::new_v4());
        if let Ok(mut map) = self.deliveries.write() {
            map.insert(id.clone(), DeliveryStatus::Delivered);
        }
        Ok(DeliveryReceipt {
            external_id: id,
            channel: ChannelId::WhatsApp,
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
            channel: ChannelId::WhatsApp,
            healthy: true,
            detail: "WhatsApp adapter initialized (fail-closed until approved)".to_string(),
        }
    }

    fn outbound_call_count(&self) -> usize {
        self.outbound_calls.load(Ordering::SeqCst)
    }
}
