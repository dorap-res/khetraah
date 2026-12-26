//! PRD Section 13.3 unit-economics telemetry ledger, transparent provider-paid fee rules,
//! and G5 cohort expansion gate evaluator.
//! All calculations use strictly integer paise (`i64`) and integer basis points (`u32`).

use crate::cluster::ServiceZone;
use crate::money::{is_at_least_bps, is_strictly_below_bps, ratio_bps_half_up};
use crate::subscription::FpoSubscription;
use chrono::{DateTime, Utc};
use khetraah_contracts::{
    CategoryEconomicsBreakdown, EconomicsOutcomeKind, G5GateReadinessReport, GateDenominators,
    ServiceCategory,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use thiserror::Error;
use uuid::Uuid;

/// Policy threshold: failed-request direct cost must be strictly below 5.00% (500 bps) of gross fee revenue.
pub const MAX_FAILED_REQUEST_COST_SHARE_BPS: u32 = 500;

/// Policy threshold: signed FPO subscriptions must cover at least 50.00% (5,000 bps) of fixed cluster overhead.
pub const MIN_FPO_SUBSCRIPTION_OVERHEAD_COVERAGE_BPS: u32 = 5_000;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum EconomicsError {
    #[error("monetary cost or revenue field cannot be negative: {field} = {value_paise} paise")]
    NegativePaiseField {
        field: &'static str,
        value_paise: i64,
    },
    #[error("provider-paid fee must be transparent and contractual; hiding fees in worker wages or farmer prices is prohibited (PRD 13.2 L345)")]
    HiddenFeeProhibited,
    #[error("completed order with provider fee > 0 requires a valid provider_contract_ref")]
    MissingProviderContractRef,
    #[error("free core assistance category {0:?} cannot record farmer-paid fee revenue")]
    CoreAssistanceFeeProhibited(ServiceCategory),
}

/// Transparent contractual provider-paid fee breakdown for a completed order (Requirement 6).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OrderFeeTransparency {
    pub provider_contract_ref: Option<String>,
    pub farmer_payable_paise: i64,
    pub worker_wage_paise: i64,
    pub provider_fee_paise: i64,
    pub fee_hidden_in_wages: bool,
    pub fee_hidden_in_farmer_price: bool,
}

impl OrderFeeTransparency {
    pub fn validate(&self) -> Result<(), EconomicsError> {
        if self.fee_hidden_in_wages || self.fee_hidden_in_farmer_price {
            return Err(EconomicsError::HiddenFeeProhibited);
        }
        if self.provider_fee_paise < 0 {
            return Err(EconomicsError::NegativePaiseField {
                field: "provider_fee_paise",
                value_paise: self.provider_fee_paise,
            });
        }
        if self.provider_fee_paise > 0
            && self
                .provider_contract_ref
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .is_empty()
        {
            return Err(EconomicsError::MissingProviderContractRef);
        }
        Ok(())
    }
}

/// Immutable PRD Section 13.3 unit-economics telemetry event (strictly integer paise).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UnitEconomicsEvent {
    pub event_id: Uuid,
    pub zone_id: Uuid,
    pub season_code: String,
    pub service_category: ServiceCategory,
    pub request_id: Uuid,
    pub outcome_kind: EconomicsOutcomeKind,
    pub ineligible_or_excluded_reason: Option<String>,
    /// Marketplace GMV (tracked separately, NEVER counted as platform revenue).
    pub completed_gmv_paise: i64,
    /// Disbursed lender credit (coordination milestone, NEVER counted as platform revenue).
    pub disbursed_lender_credit_paise: i64,
    /// Transparent provider-paid completed-order fee revenue.
    pub provider_fee_revenue_paise: i64,
    pub fee_transparency: OrderFeeTransparency,
    // Variable direct costs in integer paise
    pub ai_spend_paise: i64,
    pub stt_spend_paise: i64,
    pub tts_spend_paise: i64,
    pub ocr_spend_paise: i64,
    pub messaging_spend_paise: i64,
    pub support_minutes: u32,
    pub support_cost_paise: i64,
    pub psp_fee_paise: i64,
    pub loss_reserve_paise: i64,
    pub failed_request_direct_cost_paise: i64,
    pub occurred_at: DateTime<Utc>,
}

impl UnitEconomicsEvent {
    pub fn validate(&self) -> Result<(), EconomicsError> {
        let non_neg_fields = [
            ("completed_gmv_paise", self.completed_gmv_paise),
            (
                "disbursed_lender_credit_paise",
                self.disbursed_lender_credit_paise,
            ),
            (
                "provider_fee_revenue_paise",
                self.provider_fee_revenue_paise,
            ),
            ("ai_spend_paise", self.ai_spend_paise),
            ("stt_spend_paise", self.stt_spend_paise),
            ("tts_spend_paise", self.tts_spend_paise),
            ("ocr_spend_paise", self.ocr_spend_paise),
            ("messaging_spend_paise", self.messaging_spend_paise),
            ("support_cost_paise", self.support_cost_paise),
            ("psp_fee_paise", self.psp_fee_paise),
            ("loss_reserve_paise", self.loss_reserve_paise),
            (
                "failed_request_direct_cost_paise",
                self.failed_request_direct_cost_paise,
            ),
        ];
        for (field, value_paise) in non_neg_fields {
            if value_paise < 0 {
                return Err(EconomicsError::NegativePaiseField { field, value_paise });
            }
        }

        if self.service_category.is_free_core_assistance() && self.provider_fee_revenue_paise > 0 {
            return Err(EconomicsError::CoreAssistanceFeeProhibited(
                self.service_category,
            ));
        }

        self.fee_transparency.validate()?;
        Ok(())
    }

    pub fn ai_and_media_spend_paise(&self) -> i64 {
        self.ai_spend_paise
            + self.stt_spend_paise
            + self.tts_spend_paise
            + self.ocr_spend_paise
            + self.messaging_spend_paise
    }

    /// Total direct variable cost recorded on this event (integer paise).
    /// For `FailedEligibleRequest` or `IneligiblePrequalifiedOut`, `failed_request_direct_cost_paise`
    /// captures the direct AI/messaging/support spend on failed requests (or if left 0 while individual
    /// cost fields are populated, we avoid double-counting by taking the explicit breakdown when
    /// `failed_request_direct_cost_paise == 0`).
    pub fn total_variable_cost_paise(&self) -> i64 {
        let itemized = self.ai_and_media_spend_paise()
            + self.support_cost_paise
            + self.psp_fee_paise
            + self.loss_reserve_paise;
        match self.outcome_kind {
            EconomicsOutcomeKind::FailedEligibleRequest
            | EconomicsOutcomeKind::IneligiblePrequalifiedOut
            | EconomicsOutcomeKind::ExcludedRequest => {
                if self.failed_request_direct_cost_paise > 0 {
                    self.failed_request_direct_cost_paise
                } else {
                    itemized
                }
            }
            EconomicsOutcomeKind::CompletedOrder
            | EconomicsOutcomeKind::LenderReferralDisbursed => {
                itemized + self.failed_request_direct_cost_paise
            }
        }
    }

    /// Direct failed-request cost attributed to this event (integer paise).
    pub fn effective_failed_request_cost_paise(&self) -> i64 {
        match self.outcome_kind {
            EconomicsOutcomeKind::FailedEligibleRequest
            | EconomicsOutcomeKind::IneligiblePrequalifiedOut
            | EconomicsOutcomeKind::ExcludedRequest => {
                if self.failed_request_direct_cost_paise > 0 {
                    self.failed_request_direct_cost_paise
                } else {
                    self.ai_and_media_spend_paise()
                        + self.support_cost_paise
                        + self.psp_fee_paise
                        + self.loss_reserve_paise
                }
            }
            _ => self.failed_request_direct_cost_paise,
        }
    }
}

/// Computes the PRD Section 13.3 cluster economics ledger and G5 cohort expansion gate report.
///
/// Enforced guardrails:
/// - Never counts `completed_gmv_paise` or `disbursed_lender_credit_paise` as platform revenue.
/// - Counts FPO subscription revenue ONLY from written, signed contracts.
/// - Automatically blocks G5 cohort expansion whenever `net_seasonal_margin_paise <= 0`,
///   failed-request direct cost >= 5% of gross fee revenue, signed FPO subscription coverage
///   < 50% of fixed cluster overhead, or no signed anchor FPO contract exists.
pub fn compute_g5_readiness_report(
    zone: &ServiceZone,
    season_code: &str,
    events: &[UnitEconomicsEvent],
    subscriptions: &[FpoSubscription],
    now: DateTime<Utc>,
) -> G5GateReadinessReport {
    let mut denominators = GateDenominators::default();
    let mut completed_gmv_paise: i64 = 0;
    let mut disbursed_lender_credit_paise: i64 = 0;
    let mut gross_fee_revenue_paise: i64 = 0;
    let mut total_variable_cost_paise: i64 = 0;
    let mut ai_and_media_spend_paise: i64 = 0;
    let mut support_minutes: u64 = 0;
    let mut support_cost_paise: i64 = 0;
    let mut psp_fee_paise: i64 = 0;
    let mut loss_reserve_paise: i64 = 0;
    let mut failed_request_direct_cost_paise: i64 = 0;
    let mut by_category: BTreeMap<ServiceCategory, CategoryEconomicsBreakdown> = BTreeMap::new();

    for ev in events
        .iter()
        .filter(|e| e.zone_id == zone.zone_id && e.season_code == season_code)
    {
        let cat = by_category.entry(ev.service_category).or_default();

        match ev.outcome_kind {
            EconomicsOutcomeKind::CompletedOrder => {
                denominators.total_requests += 1;
                denominators.eligible_requests += 1;
                denominators.completed_jobs += 1;
                cat.completed_jobs += 1;
            }
            EconomicsOutcomeKind::FailedEligibleRequest => {
                denominators.total_requests += 1;
                denominators.eligible_requests += 1;
                denominators.failed_eligible_requests += 1;
                cat.failed_eligible_requests += 1;
            }
            EconomicsOutcomeKind::IneligiblePrequalifiedOut => {
                denominators.total_requests += 1;
                denominators.ineligible_prequalified_out_requests += 1;
                cat.ineligible_requests += 1;
                let reason = ev
                    .ineligible_or_excluded_reason
                    .clone()
                    .unwrap_or_else(|| "UNSPECIFIED_INELIGIBLE".to_string());
                *denominators.ineligible_by_reason.entry(reason).or_insert(0) += 1;
            }
            EconomicsOutcomeKind::ExcludedRequest => {
                denominators.total_requests += 1;
                denominators.excluded_requests += 1;
                cat.excluded_requests += 1;
                let reason = ev
                    .ineligible_or_excluded_reason
                    .clone()
                    .unwrap_or_else(|| "UNSPECIFIED_EXCLUDED".to_string());
                *denominators.excluded_by_reason.entry(reason).or_insert(0) += 1;
            }
            EconomicsOutcomeKind::LenderReferralDisbursed => {
                // Reported strictly separately from marketplace orders and platform revenue.
            }
        }

        let ev_var_cost = ev.total_variable_cost_paise();
        let ev_failed_cost = ev.effective_failed_request_cost_paise();

        completed_gmv_paise += ev.completed_gmv_paise;
        disbursed_lender_credit_paise += ev.disbursed_lender_credit_paise;
        gross_fee_revenue_paise += ev.provider_fee_revenue_paise;
        total_variable_cost_paise += ev_var_cost;
        ai_and_media_spend_paise += ev.ai_and_media_spend_paise();
        support_minutes += u64::from(ev.support_minutes);
        support_cost_paise += ev.support_cost_paise;
        psp_fee_paise += ev.psp_fee_paise;
        loss_reserve_paise += ev.loss_reserve_paise;
        failed_request_direct_cost_paise += ev_failed_cost;

        cat.completed_gmv_paise += ev.completed_gmv_paise;
        cat.gross_fee_revenue_paise += ev.provider_fee_revenue_paise;
        cat.variable_cost_paise += ev_var_cost;
        cat.failed_request_direct_cost_paise += ev_failed_cost;
        cat.contribution_before_fixed_paise = cat.gross_fee_revenue_paise - cat.variable_cost_paise;
    }

    let mut signed_fpo_subscription_revenue_paise: i64 = 0;
    let mut unsigned_fpo_pipeline_paise: i64 = 0;
    let mut has_signed_anchor_fpo_contract = false;

    for sub in subscriptions
        .iter()
        .filter(|s| s.zone_id == zone.zone_id && s.season_code == season_code)
    {
        if sub.counts_toward_g5_breakeven() {
            signed_fpo_subscription_revenue_paise += sub.contracted_seasonal_fee_paise;
            has_signed_anchor_fpo_contract = true;
        } else {
            unsigned_fpo_pipeline_paise += sub.contracted_seasonal_fee_paise;
        }
    }

    // Platform revenue NEVER includes GMV or disbursed lender credit.
    let total_platform_revenue_paise =
        gross_fee_revenue_paise + signed_fpo_subscription_revenue_paise;
    let contribution_before_fixed_paise = total_platform_revenue_paise - total_variable_cost_paise;
    let fixed_cluster_overhead_paise = zone.fixed_seasonal_overhead_paise;
    let net_seasonal_margin_paise = contribution_before_fixed_paise - fixed_cluster_overhead_paise;

    let failed_request_cost_share_bps =
        ratio_bps_half_up(failed_request_direct_cost_paise, gross_fee_revenue_paise);
    let fpo_subscription_overhead_coverage_bps = ratio_bps_half_up(
        signed_fpo_subscription_revenue_paise,
        fixed_cluster_overhead_paise,
    );
    let variable_cost_share_of_gross_fee_bps =
        ratio_bps_half_up(total_variable_cost_paise, gross_fee_revenue_paise);

    let mut blocking_reasons = Vec::new();
    if net_seasonal_margin_paise <= 0 {
        blocking_reasons.push(format!(
            "POLICY_BLOCK_NEGATIVE_MARGIN: net seasonal margin ({net_seasonal_margin_paise} paise) must exceed 0 paise before G5 cohort expansion"
        ));
    }
    if !is_strictly_below_bps(
        failed_request_direct_cost_paise,
        gross_fee_revenue_paise,
        MAX_FAILED_REQUEST_COST_SHARE_BPS,
    ) {
        blocking_reasons.push(format!(
            "POLICY_BLOCK_FAILED_REQUEST_COST: failed-request direct cost ({failed_request_cost_share_bps} bps) must be < {MAX_FAILED_REQUEST_COST_SHARE_BPS} bps (5.00%) of gross fee revenue"
        ));
    }
    if !is_at_least_bps(
        signed_fpo_subscription_revenue_paise,
        fixed_cluster_overhead_paise,
        MIN_FPO_SUBSCRIPTION_OVERHEAD_COVERAGE_BPS,
    ) {
        blocking_reasons.push(format!(
            "POLICY_BLOCK_FPO_OVERHEAD_COVERAGE: signed FPO subscriptions cover {fpo_subscription_overhead_coverage_bps} bps of fixed overhead; minimum is {MIN_FPO_SUBSCRIPTION_OVERHEAD_COVERAGE_BPS} bps (50.00%)"
        ));
    }
    if !has_signed_anchor_fpo_contract {
        blocking_reasons.push(
            "POLICY_BLOCK_NO_SIGNED_FPO_CONTRACT: at least one written signed FPO operational subscription contract is required".to_string(),
        );
    }

    let g5_expansion_allowed = blocking_reasons.is_empty();

    G5GateReadinessReport {
        cluster_id: zone.zone_id,
        cluster_code: zone.cluster_code.clone(),
        season_code: season_code.to_string(),
        village_count: zone.villages.len(),
        denominators,
        completed_gmv_paise,
        disbursed_lender_credit_paise,
        gross_fee_revenue_paise,
        signed_fpo_subscription_revenue_paise,
        unsigned_fpo_pipeline_paise,
        total_platform_revenue_paise,
        total_variable_cost_paise,
        ai_and_media_spend_paise,
        support_minutes,
        support_cost_paise,
        psp_fee_paise,
        loss_reserve_paise,
        failed_request_direct_cost_paise,
        contribution_before_fixed_paise,
        fixed_cluster_overhead_paise,
        net_seasonal_margin_paise,
        failed_request_cost_share_bps,
        fpo_subscription_overhead_coverage_bps,
        variable_cost_share_of_gross_fee_bps,
        has_signed_anchor_fpo_contract,
        by_category,
        g5_expansion_allowed,
        blocking_reasons,
        generated_at: now,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cluster::{FpoRoster, Village, ANCHOR_CLUSTER_MIN_VILLAGES};
    use crate::money::Paise;
    use khetraah_contracts::SubscriptionBillingStatus;

    fn make_zone(code: &str, village_count: usize, fixed_inr: i64) -> ServiceZone {
        let mut villages = Vec::new();
        let mut adjacencies = Vec::new();
        for i in 1..=village_count {
            let vcode = format!("{code}-V{i:02}");
            villages.push(Village {
                village_id: Uuid::new_v4(),
                canonical_code: vcode.clone(),
                name: format!("Village {i}"),
                taluka: "Khed".into(),
                district: "Pune".into(),
                state: "Maharashtra".into(),
                dataset_version: "lgd-2026.1".into(),
            });
            if i > 1 {
                adjacencies.push((format!("{code}-V{:02}", i - 1), vcode));
            }
        }
        ServiceZone {
            zone_id: Uuid::new_v4(),
            cluster_code: code.into(),
            name: format!("Cluster {code}"),
            roster: FpoRoster {
                roster_id: Uuid::new_v4(),
                fpo_org_id: Uuid::new_v4(),
                fpo_name: "Khed FPO".into(),
                lead_coordinator_id: Uuid::new_v4(),
                coordinator_ids: vec![],
                operating_hours_tz: "Asia/Kolkata".into(),
                active: true,
            },
            villages,
            adjacencies,
            active_categories: [ServiceCategory::Machinery, ServiceCategory::Labour]
                .into_iter()
                .collect(),
            fixed_seasonal_overhead_paise: Paise::from_inr(fixed_inr).unwrap().as_i64(),
            active: true,
            min_contiguous_villages: village_count.min(ANCHOR_CLUSTER_MIN_VILLAGES),
        }
    }

    #[test]
    fn reproduces_prd_baseline_deficit_and_blocks_g5_expansion() {
        // PRD Section 13.2 baseline:
        // 252 completed jobs @ INR 2,200 GMV, 4% fee = INR 88/job -> INR 22,176 revenue
        // Completed variable costs/job: INR 8 AI+msg, INR 22 support, INR 9 PSP, INR 7 loss reserve = INR 46/job
        // 108 failed requests @ INR 3 AI+msg + INR 10 support = INR 13/request -> INR 1,404
        // Total variable cost = 252*46 + 1,404 = 11,592 + 1,404 = INR 12,996 (58.60% of gross fee)
        // Contribution before fixed = 22,176 - 12,996 = INR 9,180
        // Fixed overhead = INR 20,000 -> Net seasonal margin = -INR 10,820 (-1,082,000 paise)
        let now = Utc::now();
        let zone = make_zone("BASELINE-3V", 3, 20_000);
        let mut events = Vec::new();

        for i in 0..252 {
            let category = if i % 2 == 0 {
                ServiceCategory::Machinery
            } else {
                ServiceCategory::Labour
            };
            events.push(UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                zone_id: zone.zone_id,
                season_code: "RABI-2026".into(),
                service_category: category,
                request_id: Uuid::new_v4(),
                outcome_kind: EconomicsOutcomeKind::CompletedOrder,
                ineligible_or_excluded_reason: None,
                completed_gmv_paise: 220_000,
                disbursed_lender_credit_paise: 0,
                provider_fee_revenue_paise: 8_800,
                fee_transparency: OrderFeeTransparency {
                    provider_contract_ref: Some("PROV-CONTRACT-01".into()),
                    farmer_payable_paise: 220_000,
                    worker_wage_paise: 180_000,
                    provider_fee_paise: 8_800,
                    fee_hidden_in_wages: false,
                    fee_hidden_in_farmer_price: false,
                },
                ai_spend_paise: 500,
                stt_spend_paise: 100,
                tts_spend_paise: 100,
                ocr_spend_paise: 0,
                messaging_spend_paise: 100,
                support_minutes: 6,
                support_cost_paise: 2_200,
                psp_fee_paise: 900,
                loss_reserve_paise: 700,
                failed_request_direct_cost_paise: 0,
                occurred_at: now,
            });
        }

        for _ in 0..108 {
            events.push(UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                zone_id: zone.zone_id,
                season_code: "RABI-2026".into(),
                service_category: ServiceCategory::Machinery,
                request_id: Uuid::new_v4(),
                outcome_kind: EconomicsOutcomeKind::FailedEligibleRequest,
                ineligible_or_excluded_reason: None,
                completed_gmv_paise: 0,
                disbursed_lender_credit_paise: 0,
                provider_fee_revenue_paise: 0,
                fee_transparency: OrderFeeTransparency {
                    provider_contract_ref: None,
                    farmer_payable_paise: 0,
                    worker_wage_paise: 0,
                    provider_fee_paise: 0,
                    fee_hidden_in_wages: false,
                    fee_hidden_in_farmer_price: false,
                },
                ai_spend_paise: 200,
                stt_spend_paise: 0,
                tts_spend_paise: 0,
                ocr_spend_paise: 0,
                messaging_spend_paise: 100,
                support_minutes: 3,
                support_cost_paise: 1_000,
                psp_fee_paise: 0,
                loss_reserve_paise: 0,
                failed_request_direct_cost_paise: 1_300,
                occurred_at: now,
            });
        }

        // Also add a large disbursed lender credit event to prove it is NEVER counted as revenue
        events.push(UnitEconomicsEvent {
            event_id: Uuid::new_v4(),
            zone_id: zone.zone_id,
            season_code: "RABI-2026".into(),
            service_category: ServiceCategory::FinanceReferral,
            request_id: Uuid::new_v4(),
            outcome_kind: EconomicsOutcomeKind::LenderReferralDisbursed,
            ineligible_or_excluded_reason: None,
            completed_gmv_paise: 0,
            disbursed_lender_credit_paise: 10_000_000, // INR 1,00,000 disbursed credit
            provider_fee_revenue_paise: 0,
            fee_transparency: OrderFeeTransparency {
                provider_contract_ref: None,
                farmer_payable_paise: 0,
                worker_wage_paise: 0,
                provider_fee_paise: 0,
                fee_hidden_in_wages: false,
                fee_hidden_in_farmer_price: false,
            },
            ai_spend_paise: 0,
            stt_spend_paise: 0,
            tts_spend_paise: 0,
            ocr_spend_paise: 0,
            messaging_spend_paise: 0,
            support_minutes: 0,
            support_cost_paise: 0,
            psp_fee_paise: 0,
            loss_reserve_paise: 0,
            failed_request_direct_cost_paise: 0,
            occurred_at: now,
        });

        let report = compute_g5_readiness_report(&zone, "RABI-2026", &events, &[], now);

        assert_eq!(report.completed_gmv_paise, 55_440_000); // INR 554,400
        assert_eq!(report.disbursed_lender_credit_paise, 10_000_000);
        assert_eq!(report.gross_fee_revenue_paise, 2_217_600); // INR 22,176
        assert_eq!(report.total_platform_revenue_paise, 2_217_600); // GMV & lender credit excluded
        assert_eq!(report.failed_request_direct_cost_paise, 140_400); // INR 1,404
        assert_eq!(report.total_variable_cost_paise, 1_299_600); // INR 12,996
        assert_eq!(report.variable_cost_share_of_gross_fee_bps, 5_860); // 58.60%
        assert_eq!(report.contribution_before_fixed_paise, 918_000); // INR 9,180
        assert_eq!(report.net_seasonal_margin_paise, -1_082_000); // -INR 10,820
        assert!(!report.g5_expansion_allowed);
        assert!(report
            .blocking_reasons
            .iter()
            .any(|r| r.contains("POLICY_BLOCK_NEGATIVE_MARGIN")));
    }

    #[test]
    fn high_density_six_village_anchor_with_signed_fpo_subscription_and_prequalification_passes_g5()
    {
        let now = Utc::now();
        let zone = make_zone("KHED-ANCHOR-6V", 6, 20_000);
        assert!(zone.is_high_density_anchor());

        let mut sub = FpoSubscription::new_pilot(
            zone.zone_id,
            zone.roster.fpo_org_id,
            zone.roster.fpo_name.clone(),
            "RABI-2026".into(),
            "ANCHOR_CLUSTER_OPS".into(),
            1_200_000, // INR 12,000 = 60% of INR 20,000 fixed overhead
            now,
        )
        .unwrap();
        sub.sign_written_contract(
            "FPO-SAHYADRI-RABI-2026".into(),
            SubscriptionBillingStatus::Paid,
            now,
        )
        .unwrap();

        let mut events = Vec::new();
        // 500 completed orders across 6 contiguous villages
        for i in 0..500 {
            let category = if i % 2 == 0 {
                ServiceCategory::Machinery
            } else {
                ServiceCategory::Labour
            };
            events.push(UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                zone_id: zone.zone_id,
                season_code: "RABI-2026".into(),
                service_category: category,
                request_id: Uuid::new_v4(),
                outcome_kind: EconomicsOutcomeKind::CompletedOrder,
                ineligible_or_excluded_reason: None,
                completed_gmv_paise: 220_000,
                disbursed_lender_credit_paise: 0,
                provider_fee_revenue_paise: 8_800,
                fee_transparency: OrderFeeTransparency {
                    provider_contract_ref: Some("PROV-ANCHOR-01".into()),
                    farmer_payable_paise: 220_000,
                    worker_wage_paise: 180_000,
                    provider_fee_paise: 8_800,
                    fee_hidden_in_wages: false,
                    fee_hidden_in_farmer_price: false,
                },
                ai_spend_paise: 500,
                stt_spend_paise: 100,
                tts_spend_paise: 100,
                ocr_spend_paise: 0,
                messaging_spend_paise: 100,
                support_minutes: 5,
                support_cost_paise: 2_200,
                psp_fee_paise: 900,
                loss_reserve_paise: 700,
                failed_request_direct_cost_paise: 0,
                occurred_at: now,
            });
        }
        // Only 20 eligible requests fail after pre-qualification (INR 260 = 26,000 paise)
        for _ in 0..20 {
            events.push(UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                zone_id: zone.zone_id,
                season_code: "RABI-2026".into(),
                service_category: ServiceCategory::Machinery,
                request_id: Uuid::new_v4(),
                outcome_kind: EconomicsOutcomeKind::FailedEligibleRequest,
                ineligible_or_excluded_reason: None,
                completed_gmv_paise: 0,
                disbursed_lender_credit_paise: 0,
                provider_fee_revenue_paise: 0,
                fee_transparency: OrderFeeTransparency {
                    provider_contract_ref: None,
                    farmer_payable_paise: 0,
                    worker_wage_paise: 0,
                    provider_fee_paise: 0,
                    fee_hidden_in_wages: false,
                    fee_hidden_in_farmer_price: false,
                },
                ai_spend_paise: 200,
                stt_spend_paise: 0,
                tts_spend_paise: 0,
                ocr_spend_paise: 0,
                messaging_spend_paise: 100,
                support_minutes: 3,
                support_cost_paise: 1_000,
                psp_fee_paise: 0,
                loss_reserve_paise: 0,
                failed_request_direct_cost_paise: 1_300,
                occurred_at: now,
            });
        }
        // 180 ineligible requests rejected deterministically by pre-qualification at 0 paise cost
        for _ in 0..180 {
            events.push(UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                zone_id: zone.zone_id,
                season_code: "RABI-2026".into(),
                service_category: ServiceCategory::Machinery,
                request_id: Uuid::new_v4(),
                outcome_kind: EconomicsOutcomeKind::IneligiblePrequalifiedOut,
                ineligible_or_excluded_reason: Some("ZERO_VERIFIED_PROVIDER_SUPPLY".into()),
                completed_gmv_paise: 0,
                disbursed_lender_credit_paise: 0,
                provider_fee_revenue_paise: 0,
                fee_transparency: OrderFeeTransparency {
                    provider_contract_ref: None,
                    farmer_payable_paise: 0,
                    worker_wage_paise: 0,
                    provider_fee_paise: 0,
                    fee_hidden_in_wages: false,
                    fee_hidden_in_farmer_price: false,
                },
                ai_spend_paise: 0,
                stt_spend_paise: 0,
                tts_spend_paise: 0,
                ocr_spend_paise: 0,
                messaging_spend_paise: 0,
                support_minutes: 0,
                support_cost_paise: 0,
                psp_fee_paise: 0,
                loss_reserve_paise: 0,
                failed_request_direct_cost_paise: 0,
                occurred_at: now,
            });
        }

        let report = compute_g5_readiness_report(&zone, "RABI-2026", &events, &[sub], now);

        assert!(
            report.g5_expansion_allowed,
            "blocking: {:?}",
            report.blocking_reasons
        );
        assert!(report.net_seasonal_margin_paise > 0);
        // 500 * 8800 = 4,400,000 fee + 1,200,000 FPO sub = 5,600,000 revenue
        // Var cost = 500 * 4600 + 20 * 1300 = 2,300,000 + 26,000 = 2,326,000
        // Fixed = 2,000,000 -> Net margin = 5,600,000 - 2,326,000 - 2,000,000 = +1,274,000 paise (+INR 12,740)
        assert_eq!(report.net_seasonal_margin_paise, 1_274_000);
        assert_eq!(report.fpo_subscription_overhead_coverage_bps, 6_000); // 60% >= 50%
        assert!(report.failed_request_cost_share_bps < 500); // 59 bps (0.59%) < 5%
        assert_eq!(
            report.denominators.ineligible_prequalified_out_requests,
            180
        );
        assert_eq!(
            report
                .denominators
                .ineligible_by_reason
                .get("ZERO_VERIFIED_PROVIDER_SUPPLY"),
            Some(&180)
        );
    }

    #[test]
    fn rejects_hidden_provider_fees_in_wages_or_farmer_prices() {
        let hidden = OrderFeeTransparency {
            provider_contract_ref: Some("PROV-01".into()),
            farmer_payable_paise: 220_000,
            worker_wage_paise: 171_200,
            provider_fee_paise: 8_800,
            fee_hidden_in_wages: true,
            fee_hidden_in_farmer_price: false,
        };
        assert_eq!(hidden.validate(), Err(EconomicsError::HiddenFeeProhibited));
    }
}
