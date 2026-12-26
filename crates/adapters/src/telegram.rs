use std::collections::HashMap;
use std::sync::RwLock;

use chrono::Utc;
use khetraah_domain::flags::{Channel, ClusterFeatureFlags, SaathiDeskReferral, Vertical};
use serde::Deserialize;
use uuid::Uuid;

use crate::channel::{
    AdapterError, AdapterHealth, ChannelAdapter, ChannelCapability, DeliveryReceipt, MenuAction,
    OutboundPolicy, RenderedMessage, SafeResponsePayload, ValidatedInboundPayload,
};

#[derive(Debug, Deserialize)]
struct TelegramWebhookDto {
    update_id: u64,
    telegram_user_id: String,
    text: String,
    #[serde(default = "default_locale")]
    locale: String,
}

fn default_locale() -> String {
    "mr-IN".to_string()
}

/// First-class R0 Telegram Bot adapter (Buildbook:L347).
/// Validates webhook secret header, uses Telegram user ID (never inferred phone),
/// and renders pilot menus with disabled verticals explicitly marked + Saathi Desk links.
pub struct TelegramAdapter {
    webhook_secret: String,
    deliveries: RwLock<HashMap<String, DeliveryReceipt>>,
}

impl TelegramAdapter {
    pub fn new(webhook_secret: String) -> Self {
        Self {
            webhook_secret,
            deliveries: RwLock::new(HashMap::new()),
        }
    }

    /// Builds the pilot Telegram menu with enabled local-supply actions and
    /// explicitly marked disabled vertical notices with Saathi Desk referral links.
    pub fn pilot_menu(flags: &ClusterFeatureFlags) -> SafeResponsePayload {
        let mut menu_items = vec![
            MenuAction {
                id: "yantra".to_string(),
                label: "Yantra · Machine rental (Available)".to_string(),
                enabled: flags.is_vertical_enabled(Vertical::Yantra),
                notice: None,
            },
            MenuAction {
                id: "mazdoor".to_string(),
                label: "Mazdoor · Farm labour (Available)".to_string(),
                enabled: flags.is_vertical_enabled(Vertical::Mazdoor),
                notice: None,
            },
            MenuAction {
                id: "mitti".to_string(),
                label: "Mitti · Soil card review (Agronomist-reviewed)".to_string(),
                enabled: flags.is_vertical_enabled(Vertical::Mitti),
                notice: None,
            },
        ];

        for disabled in [Vertical::Beej, Vertical::Bhandar, Vertical::Finance] {
            let referral = SaathiDeskReferral::for_vertical(disabled);
            menu_items.push(MenuAction {
                id: disabled.code().to_lowercase(),
                label: format!("{} · Not available in pilot", disabled.display_name()),
                enabled: flags.is_vertical_enabled(disabled),
                notice: Some(format!(
                    "{} Contact {} ({})",
                    referral.notice_en, referral.desk_name, referral.support_path
                )),
            });
        }

        SafeResponsePayload {
            title: "KhetRaah · Khed Local-Supply Pilot".to_string(),
            body_en: "Book locally contracted Machinery (Yantra), Labour (Mazdoor), or submit a Soil Health Card (Mitti) for qualified agronomist review. Seed, Warehouse, and Finance are unavailable in this pilot; contact Saathi Desk for official referrals.".to_string(),
            body_mr: "खेड स्थानिक पायलटमध्ये यंत्र (Yantra), मजूर (Mazdoor) आणि कृषी तज्ञ प्रमाणित माती अहवाल (Mitti) उपलब्ध आहेत. बीज, गोदाम आणि कर्ज सेवा सध्या बंद आहेत; अधिकृत संदर्भासाठी साथी डेस्कशी संपर्क साधा.".to_string(),
            menu_items,
            saathi_desk: Some(SaathiDeskReferral::for_vertical(Vertical::Yantra)),
        }
    }
}

impl ChannelAdapter for TelegramAdapter {
    fn channel(&self) -> Channel {
        Channel::Telegram
    }

    fn validate(
        &self,
        raw_body: &[u8],
        headers: &HashMap<String, String>,
    ) -> Result<ValidatedInboundPayload, AdapterError> {
        let provided = headers
            .get("x-telegram-bot-api-secret-token")
            .or_else(|| headers.get("X-Telegram-Bot-Api-Secret-Token"))
            .map(String::as_str);

        if provided != Some(self.webhook_secret.as_str()) {
            return Err(AdapterError::InvalidSignature);
        }

        let dto: TelegramWebhookDto = serde_json::from_slice(raw_body)
            .map_err(|e| AdapterError::InvalidPayload(e.to_string()))?;

        if dto.telegram_user_id.trim().is_empty() {
            return Err(AdapterError::InvalidPayload(
                "telegram_user_id is required".to_string(),
            ));
        }

        Ok(ValidatedInboundPayload {
            channel: Channel::Telegram,
            external_event_id: format!("tg-upd-{}", dto.update_id),
            external_subject_id: dto.telegram_user_id,
            text: dto.text,
            locale: dto.locale,
            received_at: Utc::now(),
        })
    }

    fn capability(&self, _account_id: Option<Uuid>, _region_cluster: &str) -> ChannelCapability {
        ChannelCapability {
            channel: Channel::Telegram,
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
        let mut lines = vec![
            response.title.clone(),
            response.body_mr.clone(),
            response.body_en.clone(),
        ];
        if let Some(ref desk) = response.saathi_desk {
            lines.push(format!(
                "Saathi Desk: {} ({})",
                desk.support_path, desk.phone_hours
            ));
        }
        RenderedMessage {
            channel: Channel::Telegram,
            recipient_subject_id: recipient_subject_id.to_string(),
            text: lines.join("\n"),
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
                "telegram user has not opted in".to_string(),
            ));
        }
        if policy.quiet_hours_active {
            return Err(AdapterError::PolicyBlocked(
                "quiet hours active; deferred to PWA inbox".to_string(),
            ));
        }
        let delivery_id = format!("tg-{}", Uuid::new_v4());
        let receipt = DeliveryReceipt {
            delivery_id: delivery_id.clone(),
            channel: Channel::Telegram,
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
            channel: Channel::Telegram,
            healthy: true,
            credentials_loaded: !self.webhook_secret.is_empty(),
            detail: "Telegram Bot adapter active for Khed pilot".to_string(),
        }
    }
}
