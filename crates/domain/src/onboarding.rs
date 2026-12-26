use khetraah_contracts::ConnectorMode;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OnboardingAction {
    GuestGeneralInquiry,
    FpoAssistedDraft,
    MachineryManualReferral,
    LabourManualInquiry,
    SoilManualReview,
    SeedManualFallback,
    WarehouseInquiryOnly,
    SensitiveAccountLink,
    RegulatedFinanceReferral,
    AutomatedPspSettlement,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OnboardingDecision {
    pub allowed: bool,
    pub mode_label: String,
    pub reason: String,
}

/// Guardrail from KhetRaah_Engineering_Buildbook_v2.0.md:L356-L357:
/// Guest or FPO-assisted onboarding must remain available without sensitive actions
/// while contracted OTP and PSP providers are unapproved (`MANUAL_FALLBACK`).
pub fn evaluate_onboarding_action(
    action: OnboardingAction,
    otp_mode: ConnectorMode,
    psp_mode: ConnectorMode,
    lender_mode: ConnectorMode,
) -> OnboardingDecision {
    match action {
        OnboardingAction::GuestGeneralInquiry
        | OnboardingAction::FpoAssistedDraft
        | OnboardingAction::MachineryManualReferral
        | OnboardingAction::LabourManualInquiry
        | OnboardingAction::SoilManualReview
        | OnboardingAction::SeedManualFallback
        | OnboardingAction::WarehouseInquiryOnly => OnboardingDecision {
            allowed: true,
            mode_label: if otp_mode == ConnectorMode::ManualFallback {
                "GUEST_OR_FPO_ASSISTED_ONLY".to_string()
            } else {
                "VERIFIED_SESSION".to_string()
            },
            reason: "Non-sensitive farmer workflow permitted via guest or FPO-assisted onboarding."
                .to_string(),
        },
        OnboardingAction::SensitiveAccountLink => {
            if otp_mode == ConnectorMode::Production {
                OnboardingDecision {
                    allowed: true,
                    mode_label: "OTP_VERIFIED".to_string(),
                    reason: "Contracted OTP provider active.".to_string(),
                }
            } else {
                OnboardingDecision {
                    allowed: false,
                    mode_label: "BLOCKED_OTP_UNAPPROVED".to_string(),
                    reason: "Sensitive account linking is blocked while OTP connector is in MANUAL_FALLBACK."
                        .to_string(),
                }
            }
        }
        OnboardingAction::RegulatedFinanceReferral => {
            if otp_mode == ConnectorMode::Production && lender_mode == ConnectorMode::Production {
                OnboardingDecision {
                    allowed: true,
                    mode_label: "REGULATED_REFERRAL_READY".to_string(),
                    reason: "OTP and regulated lender connectors approved.".to_string(),
                }
            } else {
                OnboardingDecision {
                    allowed: false,
                    mode_label: "NO_OUTBOUND_REFERRAL".to_string(),
                    reason: "Live lender referrals remain out of scope until legal, OTP, and lender approvals sign."
                        .to_string(),
                }
            }
        }
        OnboardingAction::AutomatedPspSettlement => {
            if psp_mode == ConnectorMode::Production {
                OnboardingDecision {
                    allowed: true,
                    mode_label: "PSP_LIVE".to_string(),
                    reason: "Contracted PSP merchant active.".to_string(),
                }
            } else {
                OnboardingDecision {
                    allowed: false,
                    mode_label: "MANUAL_RECONCILIATION_ONLY".to_string(),
                    reason: "Automated payment settlement is blocked while PSP is in MANUAL_FALLBACK; use cash acknowledgement."
                        .to_string(),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guest_and_fpo_assisted_workflows_allowed_while_sensitive_actions_blocked() {
        let allowed = evaluate_onboarding_action(
            OnboardingAction::FpoAssistedDraft,
            ConnectorMode::ManualFallback,
            ConnectorMode::ManualFallback,
            ConnectorMode::ManualFallback,
        );
        assert!(allowed.allowed);

        let blocked_otp = evaluate_onboarding_action(
            OnboardingAction::SensitiveAccountLink,
            ConnectorMode::ManualFallback,
            ConnectorMode::ManualFallback,
            ConnectorMode::ManualFallback,
        );
        assert!(!blocked_otp.allowed);

        let blocked_psp = evaluate_onboarding_action(
            OnboardingAction::AutomatedPspSettlement,
            ConnectorMode::ManualFallback,
            ConnectorMode::ManualFallback,
            ConnectorMode::ManualFallback,
        );
        assert!(!blocked_psp.allowed);

        let blocked_fin = evaluate_onboarding_action(
            OnboardingAction::RegulatedFinanceReferral,
            ConnectorMode::ManualFallback,
            ConnectorMode::ManualFallback,
            ConnectorMode::ManualFallback,
        );
        assert!(!blocked_fin.allowed);
    }
}
