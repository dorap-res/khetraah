use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Product verticals in KhetRaah.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Vertical {
    Yantra,
    Mazdoor,
    Mitti,
    Beej,
    Bhandar,
    Finance,
}

impl Vertical {
    pub fn display_name(&self) -> &'static str {
        match self {
            Vertical::Yantra => "Yantra (Machine rental)",
            Vertical::Mazdoor => "Mazdoor (Farm labour)",
            Vertical::Mitti => "Mitti (Soil card review)",
            Vertical::Beej => "Beej (Seed verification)",
            Vertical::Bhandar => "Bhandar (Warehouse storage)",
            Vertical::Finance => "Finance (Pledge loan referral)",
        }
    }

    pub fn code(&self) -> &'static str {
        match self {
            Vertical::Yantra => "YANTRA",
            Vertical::Mazdoor => "MAZDOOR",
            Vertical::Mitti => "MITTI",
            Vertical::Beej => "BEEJ",
            Vertical::Bhandar => "BHANDAR",
            Vertical::Finance => "FINANCE",
        }
    }
}

/// Messaging and interaction channels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Channel {
    Pwa,
    Telegram,
    WhatsApp,
    Arattai,
}

impl Channel {
    pub fn code(&self) -> &'static str {
        match self {
            Channel::Pwa => "PWA",
            Channel::Telegram => "TELEGRAM",
            Channel::WhatsApp => "WHATSAPP",
            Channel::Arattai => "ARATTAI",
        }
    }
}

/// Saathi Desk human contact and official referral metadata shown when a vertical or channel is disabled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SaathiDeskReferral {
    pub desk_name: String,
    pub support_path: String,
    pub phone_hours: String,
    pub notice_en: String,
    pub notice_mr: String,
}

impl SaathiDeskReferral {
    pub fn for_vertical(vertical: Vertical) -> Self {
        match vertical {
            Vertical::Beej => Self {
                desk_name: "Saathi Desk (Khed FPO)".to_string(),
                support_path: "/support?topic=beej-referral".to_string(),
                phone_hours: "Mon–Sat, 08:00–19:00 IST".to_string(),
                notice_en: "Seed verification (Beej) is not available in the Khed local-supply pilot until authorized registry permissions sign. Contact Saathi Desk for official SATHI portal guidance.".to_string(),
                notice_mr: "खेड स्थानिक पायलटमध्ये बियाणे पडताळणी (बीज) सध्या उपलब्ध नाही. अधिकृत SATHI पोर्टल मार्गदर्शनासाठी साथी डेस्कशी संपर्क साधा.".to_string(),
            },
            Vertical::Bhandar => Self {
                desk_name: "Saathi Desk (Khed FPO)".to_string(),
                support_path: "/support?topic=bhandar-referral".to_string(),
                phone_hours: "Mon–Sat, 08:00–19:00 IST".to_string(),
                notice_en: "Warehouse intake (Bhandar) is not available in the Khed local-supply pilot until registered WDRA partner agreements sign. Contact Saathi Desk for official storage referrals.".to_string(),
                notice_mr: "खेड स्थानिक पायलटमध्ये गोदाम साठवणूक (भांडार) सध्या उपलब्ध नाही. अधिकृत गोदाम संदर्भासाठी साथी डेस्कशी संपर्क साधा.".to_string(),
            },
            Vertical::Finance => Self {
                desk_name: "Saathi Desk (Khed FPO)".to_string(),
                support_path: "/support?topic=finance-referral".to_string(),
                phone_hours: "Mon–Sat, 08:00–19:00 IST".to_string(),
                notice_en: "Pledge finance referrals are not available in the Khed local-supply pilot until regulated lender contracts and compliance approvals sign. Contact Saathi Desk for official lender contacts.".to_string(),
                notice_mr: "खेड स्थानिक पायलटमध्ये तारण कर्ज संदर्भ सध्या उपलब्ध नाही. अधिकृत बँक/संस्था संपर्कासाठी साथी डेस्कशी संपर्क साधा.".to_string(),
            },
            _ => Self {
                desk_name: "Saathi Desk (Khed FPO)".to_string(),
                support_path: "/support".to_string(),
                phone_hours: "Mon–Sat, 08:00–19:00 IST".to_string(),
                notice_en: "Contact Saathi Desk for human assistance in the Khed pilot cluster.".to_string(),
                notice_mr: "खेड पायलट क्लस्टरमध्ये मदतीसाठी साथी डेस्कशी संपर्क साधा.".to_string(),
            },
        }
    }

    pub fn for_channel(channel: Channel) -> Self {
        match channel {
            Channel::WhatsApp => Self {
                desk_name: "Saathi Desk (Khed FPO)".to_string(),
                support_path: "/support?topic=channel-whatsapp".to_string(),
                phone_hours: "Mon–Sat, 08:00–19:00 IST".to_string(),
                notice_en: "WhatsApp intake is hard-disabled in the Khed pilot pending written WhatsApp Business Solution Terms eligibility approval. Please use the KhetRaah PWA or Telegram.".to_string(),
                notice_mr: "खेड पायलटमध्ये WhatsApp सध्या बंद आहे. कृपया KhetRaah PWA किंवा Telegram वापरा.".to_string(),
            },
            Channel::Arattai => Self {
                desk_name: "Saathi Desk (Khed FPO)".to_string(),
                support_path: "/support?topic=channel-arattai".to_string(),
                phone_hours: "Mon–Sat, 08:00–19:00 IST".to_string(),
                notice_en: "Arattai intake is hard-disabled in the Khed pilot pending partner contract and 48-hour service window verification. Please use the KhetRaah PWA or Telegram.".to_string(),
                notice_mr: "खेड पायलटमध्ये Arattai सध्या बंद आहे. कृपया KhetRaah PWA किंवा Telegram वापरा.".to_string(),
            },
            _ => Self::for_vertical(Vertical::Yantra),
        }
    }
}

/// Static cluster-level deny flags.
///
/// At launch, `beej_enabled`, `bhandar_enabled`, `finance_enabled`,
/// `whatsapp_enabled`, and `arattai_enabled` are statically hard-disabled (`false`).
/// Enabling any gated vertical/channel requires a signed partner gate sign-off
/// (see `docs/partner-gate-checklist.md`) and cannot be toggled by runtime user requests.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClusterFeatureFlags {
    pub cluster_id: &'static str,
    // Local-supply pilot enabled verticals
    pub yantra_enabled: bool,
    pub mazdoor_enabled: bool,
    pub mitti_enabled: bool,
    // Hard-disabled verticals until partner contracts sign
    pub beej_enabled: bool,
    pub bhandar_enabled: bool,
    pub finance_enabled: bool,
    // Active R0 channels
    pub pwa_enabled: bool,
    pub telegram_enabled: bool,
    // Hard-disabled channels until written policy/contract approvals sign
    pub whatsapp_enabled: bool,
    pub arattai_enabled: bool,
    // External payment / OTP connectors (deferred to cash + FPO-assisted verification in pilot)
    pub psp_checkout_enabled: bool,
    pub otp_provider_enabled: bool,
}

/// Static launch configuration for the initial Khed taluka pilot cluster.
pub const PILOT_LAUNCH_FLAGS: ClusterFeatureFlags = ClusterFeatureFlags {
    cluster_id: "khed-pune-mh-pilot-01",
    yantra_enabled: true,
    mazdoor_enabled: true,
    mitti_enabled: true,
    beej_enabled: false,
    bhandar_enabled: false,
    finance_enabled: false,
    pwa_enabled: true,
    telegram_enabled: true,
    whatsapp_enabled: false,
    arattai_enabled: false,
    psp_checkout_enabled: false,
    otp_provider_enabled: false,
};

#[derive(Debug, Error, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum GateError {
    #[error("vertical {vertical:?} is hard-disabled in cluster {cluster_id}")]
    VerticalDisabled {
        cluster_id: String,
        vertical: Vertical,
        code: String,
        referral: Box<SaathiDeskReferral>,
    },
    #[error("channel {channel:?} is hard-disabled in cluster {cluster_id}")]
    ChannelDisabled {
        cluster_id: String,
        channel: Channel,
        code: String,
        referral: Box<SaathiDeskReferral>,
    },
}

impl ClusterFeatureFlags {
    /// Returns the static launch configuration for the local-supply pilot.
    pub const fn pilot_launch() -> Self {
        PILOT_LAUNCH_FLAGS
    }

    pub fn is_vertical_enabled(&self, vertical: Vertical) -> bool {
        match vertical {
            Vertical::Yantra => self.yantra_enabled,
            Vertical::Mazdoor => self.mazdoor_enabled,
            Vertical::Mitti => self.mitti_enabled,
            Vertical::Beej => self.beej_enabled,
            Vertical::Bhandar => self.bhandar_enabled,
            Vertical::Finance => self.finance_enabled,
        }
    }

    pub fn is_channel_enabled(&self, channel: Channel) -> bool {
        match channel {
            Channel::Pwa => self.pwa_enabled,
            Channel::Telegram => self.telegram_enabled,
            Channel::WhatsApp => self.whatsapp_enabled,
            Channel::Arattai => self.arattai_enabled,
        }
    }

    /// Guard checked before any domain read/write for a vertical.
    pub fn require_vertical(&self, vertical: Vertical) -> Result<(), GateError> {
        if self.is_vertical_enabled(vertical) {
            Ok(())
        } else {
            Err(GateError::VerticalDisabled {
                cluster_id: self.cluster_id.to_string(),
                vertical,
                code: "VERTICAL_DISABLED".to_string(),
                referral: Box::new(SaathiDeskReferral::for_vertical(vertical)),
            })
        }
    }

    /// Guard checked before any channel adapter initialization, webhook handling, or outbound send.
    pub fn require_channel(&self, channel: Channel) -> Result<(), GateError> {
        if self.is_channel_enabled(channel) {
            Ok(())
        } else {
            Err(GateError::ChannelDisabled {
                cluster_id: self.cluster_id.to_string(),
                channel,
                code: "CHANNEL_DISABLED".to_string(),
                referral: Box::new(SaathiDeskReferral::for_channel(channel)),
            })
        }
    }

    pub fn enabled_verticals(&self) -> Vec<Vertical> {
        [
            Vertical::Yantra,
            Vertical::Mazdoor,
            Vertical::Mitti,
            Vertical::Beej,
            Vertical::Bhandar,
            Vertical::Finance,
        ]
        .into_iter()
        .filter(|v| self.is_vertical_enabled(*v))
        .collect()
    }

    pub fn disabled_verticals(&self) -> Vec<Vertical> {
        [
            Vertical::Yantra,
            Vertical::Mazdoor,
            Vertical::Mitti,
            Vertical::Beej,
            Vertical::Bhandar,
            Vertical::Finance,
        ]
        .into_iter()
        .filter(|v| !self.is_vertical_enabled(*v))
        .collect()
    }

    pub fn enabled_channels(&self) -> Vec<Channel> {
        [
            Channel::Pwa,
            Channel::Telegram,
            Channel::WhatsApp,
            Channel::Arattai,
        ]
        .into_iter()
        .filter(|c| self.is_channel_enabled(*c))
        .collect()
    }

    pub fn disabled_channels(&self) -> Vec<Channel> {
        [
            Channel::Pwa,
            Channel::Telegram,
            Channel::WhatsApp,
            Channel::Arattai,
        ]
        .into_iter()
        .filter(|c| !self.is_channel_enabled(*c))
        .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_flags_hard_disable_gated_verticals_and_channels() {
        let flags = ClusterFeatureFlags::pilot_launch();
        assert!(flags.is_vertical_enabled(Vertical::Yantra));
        assert!(flags.is_vertical_enabled(Vertical::Mazdoor));
        assert!(flags.is_vertical_enabled(Vertical::Mitti));

        assert!(!flags.is_vertical_enabled(Vertical::Beej));
        assert!(!flags.is_vertical_enabled(Vertical::Bhandar));
        assert!(!flags.is_vertical_enabled(Vertical::Finance));

        assert!(flags.is_channel_enabled(Channel::Pwa));
        assert!(flags.is_channel_enabled(Channel::Telegram));

        assert!(!flags.is_channel_enabled(Channel::WhatsApp));
        assert!(!flags.is_channel_enabled(Channel::Arattai));
        assert!(!flags.psp_checkout_enabled);
        assert!(!flags.otp_provider_enabled);
    }

    #[test]
    fn require_vertical_returns_saathi_desk_referral_for_disabled_verticals() {
        let flags = ClusterFeatureFlags::pilot_launch();
        for vertical in [Vertical::Beej, Vertical::Bhandar, Vertical::Finance] {
            let err = flags.require_vertical(vertical).unwrap_err();
            match err {
                GateError::VerticalDisabled {
                    code,
                    referral,
                    vertical: v,
                    ..
                } => {
                    assert_eq!(v, vertical);
                    assert_eq!(code, "VERTICAL_DISABLED");
                    assert!(referral.support_path.starts_with("/support"));
                    assert!(!referral.notice_en.is_empty());
                    assert!(!referral.notice_mr.is_empty());
                }
                _ => panic!("expected VerticalDisabled"),
            }
        }
    }
}
