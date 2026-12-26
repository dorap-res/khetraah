//! Deterministic pre-qualification engine executed in Rust before Python AI or human support.
//! Prevents spending INR 13 (1,300 paise) per failed request on out-of-zone or zero-supply requests.

use crate::cluster::ServiceZone;
use chrono::{DateTime, Utc};
use khetraah_contracts::{
    PrequalificationRejectReason, PrequalifyDecision, PrequalifyRequest, ServiceCategory,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

/// Baseline direct cost burned per unscreened failed request (PRD 13.2: INR 3 AI/msg + INR 10 support = INR 13).
pub const BASELINE_FAILED_REQUEST_DIRECT_COST_PAISE: i64 = 1_300;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SupplyPolicyError {
    #[error("provider exclusivity lock-in is prohibited (PRD 13.1)")]
    ExclusivityLockInProhibited,
    #[error("core farmer assistance category {0:?} must remain free (farmer_fee_paise must be 0)")]
    CoreAssistanceMustBeFree(ServiceCategory),
    #[error("provider supply window start must precede end")]
    InvalidWindow,
}

/// Verified provider availability window in a service zone.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProviderSupplyWindow {
    pub supply_window_id: Uuid,
    pub provider_id: Uuid,
    pub zone_id: Uuid,
    pub service_category: ServiceCategory,
    pub available_start: DateTime<Utc>,
    pub available_end: DateTime<Utc>,
    pub verified: bool,
    pub verification_expires_at: DateTime<Utc>,
    /// Must always be `false` — providers retain freedom to use external channels (PRD 13.1).
    pub exclusivity_lock_in: bool,
    pub active: bool,
}

impl ProviderSupplyWindow {
    pub fn validate(&self) -> Result<(), SupplyPolicyError> {
        if self.exclusivity_lock_in {
            return Err(SupplyPolicyError::ExclusivityLockInProhibited);
        }
        if self.available_start >= self.available_end {
            return Err(SupplyPolicyError::InvalidWindow);
        }
        Ok(())
    }

    /// True if this supply window is active, verified, non-expired at `now`, non-exclusive,
    /// and fully covers `[requested_start, requested_end)`.
    pub fn covers_verified_window(
        &self,
        zone_id: Uuid,
        category: ServiceCategory,
        requested_start: DateTime<Utc>,
        requested_end: DateTime<Utc>,
        now: DateTime<Utc>,
    ) -> bool {
        self.active
            && self.verified
            && !self.exclusivity_lock_in
            && self.zone_id == zone_id
            && self.service_category == category
            && self.verification_expires_at > now
            && self.verification_expires_at >= requested_end
            && self.available_start <= requested_start
            && self.available_end >= requested_end
    }
}

/// Evaluates deterministic pre-qualification before routing to Python AI or human support.
///
/// Checks in deterministic order:
/// 1. Guardrail: core assistance categories (conversation, account, soil explanation, seed review)
///    must never charge a farmer fee (`farmer_fee_paise == 0`).
/// 2. Valid time window (`requested_start < requested_end`).
/// 3. Active service zone containing `village_code`.
/// 4. Active service category in that zone (free core assistance is always permitted in active zones).
/// 5. Verified, non-expired provider supply covering `[requested_start, requested_end)` for supply-backed categories.
pub fn evaluate_prequalification(
    req: &PrequalifyRequest,
    zones: &[ServiceZone],
    supply_windows: &[ProviderSupplyWindow],
    now: DateTime<Utc>,
) -> Result<PrequalifyDecision, SupplyPolicyError> {
    if req.service_category.is_free_core_assistance() && req.farmer_fee_paise > 0 {
        return Err(SupplyPolicyError::CoreAssistanceMustBeFree(
            req.service_category,
        ));
    }

    if req.requested_start >= req.requested_end {
        return Ok(reject_decision(
            req.request_id,
            None,
            PrequalificationRejectReason::InvalidTimeWindow,
            "Requested time window is invalid. Please select a valid start and end time.",
        ));
    }

    let Some(zone) = zones
        .iter()
        .find(|z| z.active && z.contains_village(&req.village_code))
    else {
        return Ok(reject_decision(
            req.request_id,
            None,
            PrequalificationRejectReason::OutOfServiceZone,
            "Service is not yet active in this village. No booking or support request was created.",
        ));
    };

    if req.service_category.is_free_core_assistance() {
        return Ok(PrequalifyDecision {
            request_id: req.request_id,
            eligible: true,
            zone_id: Some(zone.zone_id),
            matched_verified_providers: 0,
            ai_routed: true,
            support_queued: false,
            status: "ELIGIBLE_FREE_CORE_ASSISTANCE".to_string(),
            reject_reason: None,
            farmer_notice: "Core assistance is free and ready to proceed.".to_string(),
            direct_cost_saved_paise: 0,
        });
    }

    if !zone.supports_category(req.service_category) {
        return Ok(reject_decision(
            req.request_id,
            Some(zone.zone_id),
            PrequalificationRejectReason::InactiveServiceCategory,
            "This service category is not currently enabled in your cluster.",
        ));
    }

    let matched_providers = supply_windows
        .iter()
        .filter(|w| {
            w.covers_verified_window(
                zone.zone_id,
                req.service_category,
                req.requested_start,
                req.requested_end,
                now,
            )
        })
        .count();

    if matched_providers == 0 {
        return Ok(reject_decision(
            req.request_id,
            Some(zone.zone_id),
            PrequalificationRejectReason::ZeroVerifiedProviderSupply,
            "No verified provider is available in your village for the selected date and time.",
        ));
    }

    Ok(PrequalifyDecision {
        request_id: req.request_id,
        eligible: true,
        zone_id: Some(zone.zone_id),
        matched_verified_providers: matched_providers,
        ai_routed: true,
        support_queued: false,
        status: "ELIGIBLE_FOR_ROUTING".to_string(),
        reject_reason: None,
        farmer_notice: "Verified local providers are available for your requested window."
            .to_string(),
        direct_cost_saved_paise: 0,
    })
}

fn reject_decision(
    request_id: Uuid,
    zone_id: Option<Uuid>,
    reason: PrequalificationRejectReason,
    notice: &str,
) -> PrequalifyDecision {
    PrequalifyDecision {
        request_id,
        eligible: false,
        zone_id,
        matched_verified_providers: 0,
        ai_routed: false,
        support_queued: false,
        status: "NOT_AVAILABLE".to_string(),
        reject_reason: Some(reason),
        farmer_notice: notice.to_string(),
        direct_cost_saved_paise: BASELINE_FAILED_REQUEST_DIRECT_COST_PAISE,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cluster::{FpoRoster, Village, ANCHOR_CLUSTER_MIN_VILLAGES};
    use chrono::Duration;

    fn test_zone() -> ServiceZone {
        let codes = [
            "KHED-01", "KHED-02", "KHED-03", "KHED-04", "KHED-05", "KHED-06",
        ];
        ServiceZone {
            zone_id: Uuid::new_v4(),
            cluster_code: "KHED-ANCHOR-1".into(),
            name: "Khed Anchor".into(),
            roster: FpoRoster {
                roster_id: Uuid::new_v4(),
                fpo_org_id: Uuid::new_v4(),
                fpo_name: "Khed FPO".into(),
                lead_coordinator_id: Uuid::new_v4(),
                coordinator_ids: vec![],
                operating_hours_tz: "Asia/Kolkata".into(),
                active: true,
            },
            villages: codes
                .iter()
                .map(|c| Village {
                    village_id: Uuid::new_v4(),
                    canonical_code: (*c).into(),
                    name: (*c).into(),
                    taluka: "Khed".into(),
                    district: "Pune".into(),
                    state: "Maharashtra".into(),
                    dataset_version: "v1".into(),
                })
                .collect(),
            adjacencies: vec![
                ("KHED-01".into(), "KHED-02".into()),
                ("KHED-02".into(), "KHED-03".into()),
                ("KHED-03".into(), "KHED-04".into()),
                ("KHED-04".into(), "KHED-05".into()),
                ("KHED-05".into(), "KHED-06".into()),
            ],
            active_categories: [ServiceCategory::Machinery, ServiceCategory::Labour]
                .into_iter()
                .collect(),
            fixed_seasonal_overhead_paise: 2_000_000,
            active: true,
            min_contiguous_villages: ANCHOR_CLUSTER_MIN_VILLAGES,
        }
    }

    #[test]
    fn rejects_out_of_zone_and_zero_supply_without_invoking_ai_or_support() {
        let now = Utc::now();
        let zone = test_zone();
        let start = now + Duration::hours(4);
        let end = start + Duration::hours(2);

        // Out of zone
        let out_req = PrequalifyRequest {
            request_id: Uuid::new_v4(),
            village_code: "OUTSIDE-99".into(),
            service_category: ServiceCategory::Machinery,
            requested_start: start,
            requested_end: end,
            season_code: "RABI-2026".into(),
            farmer_fee_paise: 0,
        };
        let decision =
            evaluate_prequalification(&out_req, std::slice::from_ref(&zone), &[], now).unwrap();
        assert!(!decision.eligible);
        assert!(!decision.ai_routed);
        assert!(!decision.support_queued);
        assert_eq!(
            decision.reject_reason,
            Some(PrequalificationRejectReason::OutOfServiceZone)
        );
        assert_eq!(decision.direct_cost_saved_paise, 1_300);

        // In zone but zero verified supply (only expired provider present)
        let expired_supply = ProviderSupplyWindow {
            supply_window_id: Uuid::new_v4(),
            provider_id: Uuid::new_v4(),
            zone_id: zone.zone_id,
            service_category: ServiceCategory::Machinery,
            available_start: start - Duration::hours(1),
            available_end: end + Duration::hours(1),
            verified: true,
            verification_expires_at: now - Duration::minutes(1),
            exclusivity_lock_in: false,
            active: true,
        };
        let zero_req = PrequalifyRequest {
            request_id: Uuid::new_v4(),
            village_code: "KHED-01".into(),
            service_category: ServiceCategory::Machinery,
            requested_start: start,
            requested_end: end,
            season_code: "RABI-2026".into(),
            farmer_fee_paise: 0,
        };
        let decision = evaluate_prequalification(
            &zero_req,
            std::slice::from_ref(&zone),
            &[expired_supply],
            now,
        )
        .unwrap();
        assert!(!decision.eligible);
        assert!(!decision.ai_routed);
        assert!(!decision.support_queued);
        assert_eq!(
            decision.reject_reason,
            Some(PrequalificationRejectReason::ZeroVerifiedProviderSupply)
        );
    }

    #[test]
    fn accepts_verified_supply_and_keeps_core_assistance_free() {
        let now = Utc::now();
        let zone = test_zone();
        let start = now + Duration::hours(4);
        let end = start + Duration::hours(2);

        let valid_supply = ProviderSupplyWindow {
            supply_window_id: Uuid::new_v4(),
            provider_id: Uuid::new_v4(),
            zone_id: zone.zone_id,
            service_category: ServiceCategory::Machinery,
            available_start: start - Duration::hours(1),
            available_end: end + Duration::hours(2),
            verified: true,
            verification_expires_at: now + Duration::days(30),
            exclusivity_lock_in: false,
            active: true,
        };

        let req = PrequalifyRequest {
            request_id: Uuid::new_v4(),
            village_code: "KHED-04".into(),
            service_category: ServiceCategory::Machinery,
            requested_start: start,
            requested_end: end,
            season_code: "RABI-2026".into(),
            farmer_fee_paise: 0,
        };
        let decision =
            evaluate_prequalification(&req, std::slice::from_ref(&zone), &[valid_supply], now)
                .unwrap();
        assert!(decision.eligible);
        assert!(decision.ai_routed);
        assert_eq!(decision.matched_verified_providers, 1);

        // Core assistance cannot charge farmer fee
        let bad_core_req = PrequalifyRequest {
            request_id: Uuid::new_v4(),
            village_code: "KHED-01".into(),
            service_category: ServiceCategory::SoilExplanation,
            requested_start: start,
            requested_end: end,
            season_code: "RABI-2026".into(),
            farmer_fee_paise: 500,
        };
        assert_eq!(
            evaluate_prequalification(&bad_core_req, &[zone], &[], now),
            Err(SupplyPolicyError::CoreAssistanceMustBeFree(
                ServiceCategory::SoilExplanation
            ))
        );
    }
}
