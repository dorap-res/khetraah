pub use crate::states::{FinanceEvent, FinanceReferralState};

use crate::compliance_types::{
    FinanceChecklistResponse, FinanceGateContext, GateKey, HypotheticalEstimateRequest,
    HypotheticalEstimateResponse, ManualHandoffReceipt, ManualHandoffRequest, PartnerKind,
    ServiceCategory,
};
use chrono::{DateTime, Utc};
use serde_json::Value;
use uuid::Uuid;

use crate::compliance::ComplianceRegistry;
use crate::error::DomainError;

const PROHIBITED_CREDENTIAL_TOKENS: &[&str] = &[
    "pin",
    "upi_pin",
    "otp",
    "aadhaar",
    "aadhar",
    "cvv",
    "bank_password",
    "netbanking_password",
    "card_number",
    "mpin",
];

/// Scans JSON keys and text strings to prevent any collection of financial credentials.
pub fn reject_financial_credentials(value: &Value) -> Result<(), DomainError> {
    match value {
        Value::Object(map) => {
            for (k, v) in map {
                let lower_k = k.to_lowercase();
                for token in PROHIBITED_CREDENTIAL_TOKENS {
                    if lower_k == *token || lower_k.contains(token) {
                        return Err(DomainError::ForbiddenCredentialField { field: k.clone() });
                    }
                }
                reject_financial_credentials(v)?;
            }
        }
        Value::Array(items) => {
            for item in items {
                reject_financial_credentials(item)?;
            }
        }
        _ => {}
    }
    Ok(())
}

pub fn reject_financial_credentials_in_text(
    field_name: &str,
    text: &str,
) -> Result<(), DomainError> {
    let lower = text.to_lowercase();
    for token in PROHIBITED_CREDENTIAL_TOKENS {
        if lower.contains(&format!("{}:", token)) || lower.contains(&format!("{}=", token)) {
            return Err(DomainError::ForbiddenCredentialField {
                field: format!("{} ({})", field_name, token),
            });
        }
    }
    Ok(())
}

/// Hard-closed guard enforced on ALL live lender endpoints (FIN-01 through FIN-07).
pub fn enforce_live_finance_gate(
    registry: &ComplianceRegistry,
    ctx: &FinanceGateContext,
    requirement_id: &str,
    now: DateTime<Utc>,
) -> Result<(), DomainError> {
    // 1. Region/Category/Channel feature flag must be explicitly enabled.
    if !registry.is_feature_enabled(&ctx.region, ServiceCategory::Finance, ctx.channel) {
        return Err(DomainError::FinanceGateClosed {
            reason: format!(
                "{} blocked: live finance feature flag is hard-closed for region='{}', channel={:?}.",
                requirement_id, ctx.region, ctx.channel
            ),
        });
    }

    // 2. Written RBI Digital Lending Directions 2025 counsel signoff must be active & unexpired.
    registry
        .is_approval_active(GateKey::RbiLendingCounsel, now)
        .map_err(|e| DomainError::FinanceGateClosed {
            reason: format!("{} blocked: {}", requirement_id, e),
        })?;

    // 3. Signed Regulated Entity (lender) contract must be active & unexpired.
    registry
        .is_approval_active(GateKey::RbiRegulatedEntityContract, now)
        .map_err(|e| DomainError::FinanceGateClosed {
            reason: format!("{} blocked: {}", requirement_id, e),
        })?;

    // 4. Named regulated lender partner must be active, approved, and unrevoked.
    registry
        .is_partner_active(&ctx.partner_id, Some(PartnerKind::RegulatedLender), now)
        .map_err(|e| DomainError::FinanceGateClosed {
            reason: format!("{} blocked: {}", requirement_id, e),
        })?;

    Ok(())
}

/// Requirement 2 (FIN-02): Truthful educational eligibility checklist.
pub fn build_educational_checklist(
    registry: &ComplianceRegistry,
    region: &str,
    channel: crate::compliance_types::Channel,
    now: DateTime<Utc>,
) -> FinanceChecklistResponse {
    let live_enabled = registry.is_feature_enabled(region, ServiceCategory::Finance, channel)
        && registry
            .is_approval_active(GateKey::RbiLendingCounsel, now)
            .is_ok()
        && registry
            .is_approval_active(GateKey::RbiRegulatedEntityContract, now)
            .is_ok();

    FinanceChecklistResponse {
        finance_gate_status: if live_enabled {
            "LIVE_ENABLED".to_string()
        } else {
            "NO_OUTBOUND_REFERRAL".to_string()
        },
        outbound_referral_enabled: live_enabled,
        educational_checklist: vec![
            "Official WDRA-registered warehouse deposit and verified e-NWR receipt reference (a photo alone is not a verified receipt).".to_string(),
            "Identity and KYC verification are completed directly with the RBI-regulated lender — never share OTP, PIN, or Aadhaar copies in chat.".to_string(),
            "Review the lender's Key Fact Statement (KFS), APR, fees, and repayment schedule directly before signing any loan agreement.".to_string(),
        ],
        borrower_rights_notices: vec![
            "This platform is not a lender, does not underwrite or approve loans, and does not collect lending fees.".to_string(),
            "Storage intake is independent of credit; you are never required to apply for a loan to use warehouse services.".to_string(),
        ],
        official_manual_pathway:
            "Use the manual handoff receipt marked NOT_SUBMITTED to approach your local bank branch or WDRA-affiliated regulated lender directly."
                .to_string(),
    }
}

/// Requirement 2 (FIN-02): Deterministic integer-paise hypothetical calculator.
/// Explicitly labeled hypothetical; never an offer, underwriting, or promise.
pub fn calculate_hypothetical_estimate(
    req: &HypotheticalEstimateRequest,
) -> Result<HypotheticalEstimateResponse, DomainError> {
    if req.declared_value_paise <= 0 {
        return Err(DomainError::Validation(
            "declared_value_paise must be positive".to_string(),
        ));
    }
    if req.indicative_ltv_percent == 0 || req.indicative_ltv_percent > 80 {
        return Err(DomainError::Validation(
            "indicative_ltv_percent must be between 1 and 80".to_string(),
        ));
    }
    if req.tenure_days == 0 || req.tenure_days > 365 {
        return Err(DomainError::Validation(
            "tenure_days must be between 1 and 365".to_string(),
        ));
    }

    let principal: i128 =
        (req.declared_value_paise as i128 * req.indicative_ltv_percent as i128) / 100;
    // Simple indicative interest in integer paise: principal * (bps / 10_000) * (tenure_days / 365)
    let interest: i128 =
        (principal * req.indicative_annual_rate_bps as i128 * req.tenure_days as i128)
            / (10_000 * 365);
    let total = principal + interest;

    Ok(HypotheticalEstimateResponse {
        is_hypothetical: true,
        is_live_offer: false,
        outbound_referral_sent: false,
        commodity: req.commodity.clone(),
        declared_value_paise: req.declared_value_paise,
        indicative_principal_paise: principal as i64,
        indicative_interest_paise: interest as i64,
        indicative_total_repayable_paise: total as i64,
        tenure_days: req.tenure_days,
        disclaimer: "HYPOTHETICAL ESTIMATE ONLY — NOT A LIVE LENDER OFFER, UNDERWRITING, OR APPROVAL. Live lender referrals are disabled (NO_OUTBOUND_REFERRAL).".to_string(),
    })
}

/// Requirement 2 (FIN-02): Manual handoff receipt explicitly marked NOT_SUBMITTED.
pub fn create_manual_handoff_receipt(
    req: &ManualHandoffRequest,
    now: DateTime<Utc>,
) -> Result<ManualHandoffReceipt, DomainError> {
    if req.commodity.trim().is_empty() {
        return Err(DomainError::Validation("commodity is required".to_string()));
    }
    if let Some(notes) = &req.notes {
        reject_financial_credentials_in_text("notes", notes)?;
    }
    if let Some(ref_str) = &req.warehouse_receipt_ref {
        reject_financial_credentials_in_text("warehouse_receipt_ref", ref_str)?;
    }

    Ok(ManualHandoffReceipt {
        handoff_id: Uuid::new_v4(),
        submission_status: "NOT_SUBMITTED".to_string(),
        outbound_referral_sent: false,
        lender_approval_claimed: false,
        funds_handled_by_platform: false,
        warehouse_receipt_ref: req.warehouse_receipt_ref.clone(),
        commodity: req.commodity.clone(),
        next_manual_steps: vec![
            "No application or personal data has been transmitted to any lender.".to_string(),
            "Take your official warehouse receipt reference to your chosen RBI-regulated bank or NBFC branch.".to_string(),
            "Complete KYC and review the official Key Fact Statement (KFS) directly with the lender.".to_string(),
        ],
        disclaimer: "MANUAL HANDOFF ONLY — NOT SUBMITTED TO ANY LENDER. This receipt does not constitute a loan application or approval.".to_string(),
        created_at: now,
    })
}
