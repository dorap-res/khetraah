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

/// Gated Arattai Business adapter enforcing:
/// 1. Region/account capability flag + `PRODUCTION` mode
/// 2. Verified contract, pricing, media, and template approvals
/// 3. 48-hour conversational service window (help.arattaibusiness.in)
pub struct ArattaiChannelAdapter {
    outbound_calls: AtomicUsize,
    deliveries: RwLock<BTreeMap<String, DeliveryStatus>>,
}

impl Default for ArattaiChannelAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl ArattaiChannelAdapter {
    pub fn new() -> Self {
        Self {
            outbound_calls: AtomicUsize::new(0),
            deliveries: RwLock::new(BTreeMap::new()),
        }
    }
}

impl ChannelAdapter for ArattaiChannelAdapter {
    fn channel_id(&self) -> ChannelId {
        ChannelId::Arattai
    }

    fn validate(
        &self,
        _raw: &[u8],
        _headers: &BTreeMap<String, String>,
    ) -> Result<ValidatedInbound, ChannelError> {
        Err(ChannelError::GateClosed {
            channel: ChannelId::Arattai,
            mode: ConnectorMode::ManualFallback,
            region: "unapproved".to_string(),
            account: "unapproved".to_string(),
            reason: "Arattai webhook intake is gated until contract, 48-hour service window policy, and template approvals are recorded.".to_string(),
        })
    }

    fn normalize(&self, validated: ValidatedInbound) -> Result<CanonicalEvent, ChannelError> {
        Ok(CanonicalEvent {
            event_id: Uuid::new_v4(),
            channel: ChannelId::Arattai,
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
            && cfg.service_window_policy_verified
            && cfg.templates_approved
            && region_and_account_allowed(account, region, cfg);

        let reason = if cfg.mode != ConnectorMode::Production {
            "Arattai is in MANUAL_FALLBACK pending contract, template, and 48-hour window verification."
                .to_string()
        } else if !cfg.service_window_policy_verified {
            "Arattai 48-hour service-window policy not verified.".to_string()
        } else if !cfg.templates_approved {
            "Arattai templates not approved.".to_string()
        } else if !region_and_account_allowed(account, region, cfg) {
            "Region or account not allowlisted for Arattai.".to_string()
        } else {
            "Arattai approved for this region/account within 48h service window or approved templates."
                .to_string()
        };

        RuntimeChannelCapability {
            channel: ChannelId::Arattai,
            mode: cfg.mode,
            active_for_account: active,
            service_window_hours: cfg.service_window_hours.or(Some(48)),
            fallback_channel: ChannelId::Pwa,
            reason,
        }
    }

    fn render(&self, response: &SafeResponse) -> Result<RenderedMessage, ChannelError> {
        Ok(RenderedMessage {
            channel: ChannelId::Arattai,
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
        check_common_send_policy(ChannelId::Arattai, policy)?;
        let cap = self.capability(&message.account_id, &message.region, cfg);
        if !cap.active_for_account {
            return Err(ChannelError::GateClosed {
                channel: ChannelId::Arattai,
                mode: cfg.mode,
                region: message.region.clone(),
                account: message.account_id.clone(),
                reason: cap.reason,
            });
        }

        let window_hours = cfg.service_window_hours.unwrap_or(48);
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
                channel: ChannelId::Arattai,
                window_hours,
            });
        }

        self.outbound_calls.fetch_add(1, Ordering::SeqCst);
        let id = format!("arattai-msg-{}", Uuid::new_v4());
        if let Ok(mut map) = self.deliveries.write() {
            map.insert(id.clone(), DeliveryStatus::Delivered);
        }
        Ok(DeliveryReceipt {
            external_id: id,
            channel: ChannelId::Arattai,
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
            channel: ChannelId::Arattai,
            healthy: true,
            detail: "Arattai adapter initialized (fail-closed until approved)".to_string(),
        }
    }

    fn outbound_call_count(&self) -> usize {
        self.outbound_calls.load(Ordering::SeqCst)
    }
}
