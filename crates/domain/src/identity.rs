use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

use crate::flags::{Channel, ClusterFeatureFlags, SaathiDeskReferral, Vertical};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AccountVerificationStatus {
    Guest,
    FpoAssistedPendingConfirmation,
    FpoAssistedVerified,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChannelIdentityLink {
    pub channel: Channel,
    pub external_subject_id: String,
    pub verified_by_fpo_associate_id: String,
    pub verified_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Account {
    pub id: Uuid,
    pub display_name: String,
    pub village_code: String,
    pub preferred_locale: String,
    pub shared_phone: bool,
    pub verification_status: AccountVerificationStatus,
    pub created_by_fpo_associate_id: Option<String>,
    pub readback_confirmed_by_farmer: bool,
    pub channel_links: Vec<ChannelIdentityLink>,
    pub created_at: DateTime<Utc>,
    pub verified_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FpoAssistedOnboardingRequest {
    pub farmer_display_name: String,
    pub village_code: String,
    pub preferred_locale: String,
    pub shared_phone: bool,
    pub fpo_associate_id: String,
    pub channel: Channel,
    pub external_subject_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FpoVerificationConfirmation {
    pub fpo_associate_id: String,
    pub farmer_readback_confirmed: bool,
    pub verification_note: String,
}

/// Public guest information available without OTP or login while OTP provider contract is pending.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GuestGeneralInfo {
    pub cluster_id: String,
    pub otp_provider_active: bool,
    pub onboarding_mode: String,
    pub enabled_services: Vec<String>,
    pub disabled_services: Vec<DisabledServiceNotice>,
    pub saathi_desk: SaathiDeskReferral,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DisabledServiceNotice {
    pub vertical: Vertical,
    pub display_name: String,
    pub notice_en: String,
    pub notice_mr: String,
    pub support_path: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum IdentityError {
    #[error("farmer display name and fpo associate id are required")]
    InvalidInput,
    #[error("channel {0:?} is disabled in this pilot cluster")]
    ChannelDisabled(Channel),
    #[error("account {0} not found")]
    AccountNotFound(Uuid),
    #[error("farmer readback confirmation is required to complete FPO-assisted verification")]
    ReadbackRequired,
    #[error("channel subject already linked to another account; no inferred phone merge allowed")]
    DuplicateChannelSubject,
}

impl GuestGeneralInfo {
    pub fn from_flags(flags: &ClusterFeatureFlags) -> Self {
        let enabled_services = flags
            .enabled_verticals()
            .into_iter()
            .map(|v| v.display_name().to_string())
            .collect();
        let disabled_services = flags
            .disabled_verticals()
            .into_iter()
            .map(|v| {
                let r = SaathiDeskReferral::for_vertical(v);
                DisabledServiceNotice {
                    vertical: v,
                    display_name: v.display_name().to_string(),
                    notice_en: r.notice_en,
                    notice_mr: r.notice_mr,
                    support_path: r.support_path,
                }
            })
            .collect();

        Self {
            cluster_id: flags.cluster_id.to_string(),
            otp_provider_active: flags.otp_provider_enabled,
            onboarding_mode: if flags.otp_provider_enabled {
                "OTP_AND_FPO_ASSISTED".to_string()
            } else {
                "GUEST_INFO_AND_FPO_ASSISTED_VERIFICATION".to_string()
            },
            enabled_services,
            disabled_services,
            saathi_desk: SaathiDeskReferral::for_vertical(Vertical::Yantra),
        }
    }
}
