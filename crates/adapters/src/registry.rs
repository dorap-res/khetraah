use std::collections::HashMap;
use std::sync::Arc;

use khetraah_domain::flags::{Channel, ClusterFeatureFlags};
use serde::{Deserialize, Serialize};

use crate::channel::{
    AdapterError, AdapterHealth, ChannelAdapter, DeliveryReceipt, OutboundPolicy, RenderedMessage,
};
use crate::pwa::PwaAdapter;
use crate::telegram::TelegramAdapter;

/// Production configuration for channel adapters.
///
/// Notice: WhatsApp and Arattai credentials are rejected whenever their flags are disabled.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ChannelRuntimeConfig {
    pub telegram_webhook_secret: String,
    pub whatsapp_api_token: Option<String>,
    pub arattai_api_token: Option<String>,
}

/// Registry owning active `ChannelAdapter` instances.
///
/// In pilot production configuration, ONLY `PwaAdapter` and `TelegramAdapter` are registered;
/// zero WhatsApp or Arattai adapters are initialized and zero WhatsApp/Arattai credentials are loaded.
pub struct ChannelAdapterRegistry {
    flags: ClusterFeatureFlags,
    adapters: HashMap<Channel, Arc<dyn ChannelAdapter>>,
    loaded_credential_channels: Vec<Channel>,
}

impl ChannelAdapterRegistry {
    pub fn from_production_config(
        flags: ClusterFeatureFlags,
        config: ChannelRuntimeConfig,
    ) -> Result<Self, AdapterError> {
        if !flags.is_channel_enabled(Channel::WhatsApp) && config.whatsapp_api_token.is_some() {
            return Err(AdapterError::ForbiddenDisabledChannelCredentials(
                Channel::WhatsApp,
            ));
        }
        if !flags.is_channel_enabled(Channel::Arattai) && config.arattai_api_token.is_some() {
            return Err(AdapterError::ForbiddenDisabledChannelCredentials(
                Channel::Arattai,
            ));
        }

        let mut adapters: HashMap<Channel, Arc<dyn ChannelAdapter>> = HashMap::new();
        let mut loaded_credential_channels = Vec::new();

        if flags.is_channel_enabled(Channel::Pwa) {
            adapters.insert(Channel::Pwa, Arc::new(PwaAdapter::new()));
        }
        if flags.is_channel_enabled(Channel::Telegram) {
            if !config.telegram_webhook_secret.is_empty() {
                loaded_credential_channels.push(Channel::Telegram);
            }
            adapters.insert(
                Channel::Telegram,
                Arc::new(TelegramAdapter::new(config.telegram_webhook_secret)),
            );
        }

        // WhatsApp and Arattai connectors are intentionally NOT compiled/initialized while flags are disabled.
        Ok(Self {
            flags,
            adapters,
            loaded_credential_channels,
        })
    }

    pub fn active_channels(&self) -> Vec<Channel> {
        let mut channels: Vec<Channel> = self.adapters.keys().copied().collect();
        channels.sort_by_key(|c| c.code());
        channels
    }

    pub fn loaded_credential_channels(&self) -> &[Channel] {
        &self.loaded_credential_channels
    }

    pub fn get(&self, channel: Channel) -> Result<Arc<dyn ChannelAdapter>, AdapterError> {
        self.flags.require_channel(channel)?;
        self.adapters
            .get(&channel)
            .cloned()
            .ok_or(AdapterError::AdapterNotInitialized(channel))
    }

    pub fn send_outbound(
        &self,
        channel: Channel,
        message: &RenderedMessage,
        policy: &OutboundPolicy,
    ) -> Result<DeliveryReceipt, AdapterError> {
        let adapter = self.get(channel)?;
        adapter.send(message, policy)
    }

    pub fn health_report(&self) -> Vec<AdapterHealth> {
        let mut report: Vec<AdapterHealth> =
            self.adapters.values().map(|a| a.health()).collect();
        report.sort_by_key(|h| h.channel.code());
        report
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use khetraah_domain::flags::GateError;

    #[test]
    fn production_registry_loads_only_pwa_and_telegram_with_zero_wa_or_arattai_creds() {
        let flags = ClusterFeatureFlags::pilot_launch();
        let registry = ChannelAdapterRegistry::from_production_config(
            flags,
            ChannelRuntimeConfig {
                telegram_webhook_secret: "tg-pilot-secret".to_string(),
                whatsapp_api_token: None,
                arattai_api_token: None,
            },
        )
        .unwrap();

        assert_eq!(
            registry.active_channels(),
            vec![Channel::Pwa, Channel::Telegram]
        );
        assert_eq!(registry.loaded_credential_channels(), &[Channel::Telegram]);
        assert!(registry.get(Channel::Pwa).is_ok());
        assert!(registry.get(Channel::Telegram).is_ok());
        assert!(matches!(
            registry.get(Channel::WhatsApp),
            Err(AdapterError::Gate(GateError::ChannelDisabled {
                channel: Channel::WhatsApp,
                ..
            }))
        ));
        assert!(matches!(
            registry.get(Channel::Arattai),
            Err(AdapterError::Gate(GateError::ChannelDisabled {
                channel: Channel::Arattai,
                ..
            }))
        ));
    }

    #[test]
    fn rejects_startup_if_disabled_whatsapp_or_arattai_credentials_are_supplied() {
        let flags = ClusterFeatureFlags::pilot_launch();
        let err_wa = ChannelAdapterRegistry::from_production_config(
            flags,
            ChannelRuntimeConfig {
                telegram_webhook_secret: "tg-secret".to_string(),
                whatsapp_api_token: Some("wa-token-should-fail".to_string()),
                arattai_api_token: None,
            },
        );
        assert!(matches!(
            err_wa,
            Err(AdapterError::ForbiddenDisabledChannelCredentials(
                Channel::WhatsApp
            ))
        ));

        let err_ar = ChannelAdapterRegistry::from_production_config(
            flags,
            ChannelRuntimeConfig {
                telegram_webhook_secret: "tg-secret".to_string(),
                whatsapp_api_token: None,
                arattai_api_token: Some("arattai-token-should-fail".to_string()),
            },
        );
        assert!(matches!(
            err_ar,
            Err(AdapterError::ForbiddenDisabledChannelCredentials(
                Channel::Arattai
            ))
        ));
    }

    #[test]
    fn outbound_send_to_whatsapp_or_arattai_is_blocked() {
        let flags = ClusterFeatureFlags::pilot_launch();
        let registry = ChannelAdapterRegistry::from_production_config(
            flags,
            ChannelRuntimeConfig {
                telegram_webhook_secret: "tg-secret".to_string(),
                whatsapp_api_token: None,
                arattai_api_token: None,
            },
        )
        .unwrap();

        let msg = RenderedMessage {
            channel: Channel::WhatsApp,
            recipient_subject_id: "wa_user_1".to_string(),
            text: "Hello".to_string(),
            buttons: vec![],
        };
        let policy = OutboundPolicy {
            opted_in: true,
            quiet_hours_active: false,
            purpose: "booking_update".to_string(),
        };
        assert!(matches!(
            registry.send_outbound(Channel::WhatsApp, &msg, &policy),
            Err(AdapterError::Gate(GateError::ChannelDisabled {
                channel: Channel::WhatsApp,
                ..
            }))
        ));
        assert!(matches!(
            registry.send_outbound(Channel::Arattai, &msg, &policy),
            Err(AdapterError::Gate(GateError::ChannelDisabled {
                channel: Channel::Arattai,
                ..
            }))
        ));
    }
}
