//! OPS-07 FPO B2B operational tooling subscription contract management and billing status.
//! Guardrail (PRD 13.2 L357): Written FPO subscription contracts are required before counting
//! subscription revenue toward G5 break-even.

use chrono::{DateTime, Utc};
use khetraah_contracts::{SubscriptionBillingStatus, SubscriptionContractStatus};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SubscriptionError {
    #[error("contracted seasonal fee cannot be negative: {0} paise")]
    NegativeFee(i64),
    #[error("written contract reference is required to sign an FPO subscription")]
    MissingWrittenContractRef,
    #[error("cannot sign a cancelled subscription")]
    CannotSignCancelled,
}

/// B2B seasonal operational subscription contract for an FPO cluster.
/// Tracked completely separately from marketplace GMV and provider-paid order fees.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FpoSubscription {
    pub subscription_id: Uuid,
    pub zone_id: Uuid,
    pub fpo_org_id: Uuid,
    pub fpo_name: String,
    pub season_code: String,
    pub plan_tier: String,
    /// Contracted seasonal fee in integer paise.
    pub contracted_seasonal_fee_paise: i64,
    pub contract_status: SubscriptionContractStatus,
    pub billing_status: SubscriptionBillingStatus,
    pub written_contract_signed: bool,
    pub signed_contract_ref: Option<String>,
    pub signed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

impl FpoSubscription {
    /// Creates a new Phase 6 assisted pilot subscription (unsigned, not counted toward G5 break-even).
    pub fn new_pilot(
        zone_id: Uuid,
        fpo_org_id: Uuid,
        fpo_name: String,
        season_code: String,
        plan_tier: String,
        proposed_seasonal_fee_paise: i64,
        now: DateTime<Utc>,
    ) -> Result<Self, SubscriptionError> {
        if proposed_seasonal_fee_paise < 0 {
            return Err(SubscriptionError::NegativeFee(proposed_seasonal_fee_paise));
        }
        Ok(Self {
            subscription_id: Uuid::new_v4(),
            zone_id,
            fpo_org_id,
            fpo_name,
            season_code,
            plan_tier,
            contracted_seasonal_fee_paise: proposed_seasonal_fee_paise,
            contract_status: SubscriptionContractStatus::Pilot,
            billing_status: SubscriptionBillingStatus::PilotUnbilled,
            written_contract_signed: false,
            signed_contract_ref: None,
            signed_at: None,
            created_at: now,
        })
    }

    /// Transitions a pilot subscription to a signed written operational subscription contract.
    pub fn sign_written_contract(
        &mut self,
        contract_ref: String,
        billing_status: SubscriptionBillingStatus,
        signed_at: DateTime<Utc>,
    ) -> Result<(), SubscriptionError> {
        if self.contract_status == SubscriptionContractStatus::Cancelled {
            return Err(SubscriptionError::CannotSignCancelled);
        }
        let trimmed = contract_ref.trim();
        if trimmed.is_empty() {
            return Err(SubscriptionError::MissingWrittenContractRef);
        }
        self.written_contract_signed = true;
        self.signed_contract_ref = Some(trimmed.to_string());
        self.signed_at = Some(signed_at);
        self.contract_status = match billing_status {
            SubscriptionBillingStatus::Paid => SubscriptionContractStatus::Active,
            _ => SubscriptionContractStatus::Signed,
        };
        self.billing_status = billing_status;
        Ok(())
    }

    /// Guardrail: Only written, signed, non-cancelled/non-suspended contracts count toward G5 break-even.
    pub fn counts_toward_g5_breakeven(&self) -> bool {
        self.written_contract_signed
            && self.signed_contract_ref.is_some()
            && self.signed_at.is_some()
            && matches!(
                self.contract_status,
                SubscriptionContractStatus::Signed | SubscriptionContractStatus::Active
            )
            && matches!(
                self.billing_status,
                SubscriptionBillingStatus::Invoiced | SubscriptionBillingStatus::Paid
            )
    }

    /// Returns revenue eligible for G5 break-even calculation (0 paise if unsigned pilot).
    pub fn recognized_g5_revenue_paise(&self) -> i64 {
        if self.counts_toward_g5_breakeven() {
            self.contracted_seasonal_fee_paise
        } else {
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsigned_pilot_does_not_count_toward_g5_until_written_contract_signed() {
        let now = Utc::now();
        let mut sub = FpoSubscription::new_pilot(
            Uuid::new_v4(),
            Uuid::new_v4(),
            "Khed Sahyadri FPO".into(),
            "RABI-2026".into(),
            "ANCHOR_CLUSTER_OPS".into(),
            1_200_000, // INR 12,000
            now,
        )
        .unwrap();

        assert!(!sub.counts_toward_g5_breakeven());
        assert_eq!(sub.recognized_g5_revenue_paise(), 0);

        assert_eq!(
            sub.sign_written_contract("   ".into(), SubscriptionBillingStatus::Paid, now),
            Err(SubscriptionError::MissingWrittenContractRef)
        );

        sub.sign_written_contract(
            "CONTRACT-FPO-KHED-2026-01".into(),
            SubscriptionBillingStatus::Paid,
            now,
        )
        .unwrap();

        assert!(sub.counts_toward_g5_breakeven());
        assert_eq!(sub.recognized_g5_revenue_paise(), 1_200_000);
        assert_eq!(sub.contract_status, SubscriptionContractStatus::Active);
    }
}
