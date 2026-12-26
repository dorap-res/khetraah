//! Shared typed contracts, enums, DTOs, and RFC 9457 Problem Details for KhetRaah.
//! All monetary values are represented strictly in integer paise (`i64`).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use uuid::Uuid;

/// RFC 9457-style problem response used by the HTTP API.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProblemDetails {
    pub status: u16,
    pub code: String,
    pub title: String,
    pub detail: String,
    pub trace_id: String,
}

/// Service categories across KhetRaah.
/// Core farmer assistance categories remain free during initial rollout (PRD 13.1).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ServiceCategory {
    Machinery,
    Labour,
    Storage,
    FinanceReferral,
    CoreConversation,
    AccountHelp,
    SoilExplanation,
    SeedReview,
}

impl ServiceCategory {
    /// Returns true if this category is part of core free farmer assistance (PRD 13.1).
    pub const fn is_free_core_assistance(self) -> bool {
        matches!(
            self,
            Self::CoreConversation | Self::AccountHelp | Self::SoilExplanation | Self::SeedReview
        )
    }

    /// Returns true if this category requires verified provider supply pre-qualification.
    pub const fn requires_verified_supply(self) -> bool {
        matches!(
            self,
            Self::Machinery | Self::Labour | Self::Storage | Self::FinanceReferral
        )
    }
}

/// Deterministic pre-qualification rejection reasons.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PrequalificationRejectReason {
    InvalidTimeWindow,
    OutOfServiceZone,
    InactiveServiceCategory,
    ZeroVerifiedProviderSupply,
}

/// Request payload for deterministic pre-qualification prior to Python AI or human support.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrequalifyRequest {
    pub request_id: Uuid,
    pub village_code: String,
    pub service_category: ServiceCategory,
    pub requested_start: DateTime<Utc>,
    pub requested_end: DateTime<Utc>,
    pub season_code: String,
    pub farmer_fee_paise: i64,
}

/// Deterministic pre-qualification decision returned by Rust API before AI/support routing.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PrequalifyDecision {
    pub request_id: Uuid,
    pub eligible: bool,
    pub zone_id: Option<Uuid>,
    pub matched_verified_providers: usize,
    pub ai_routed: bool,
    pub support_queued: bool,
    pub status: String,
    pub reject_reason: Option<PrequalificationRejectReason>,
    pub farmer_notice: String,
    pub direct_cost_saved_paise: i64,
}

/// FPO subscription contract lifecycle status.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SubscriptionContractStatus {
    Pilot,
    Signed,
    Active,
    Suspended,
    Cancelled,
}

/// FPO subscription billing status (separate from marketplace GMV and provider fees).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SubscriptionBillingStatus {
    PilotUnbilled,
    Invoiced,
    Paid,
    Overdue,
    Cancelled,
}

/// Outcome kind for PRD Section 13.3 unit-economics telemetry events.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum EconomicsOutcomeKind {
    CompletedOrder,
    FailedEligibleRequest,
    IneligiblePrequalifiedOut,
    ExcludedRequest,
    LenderReferralDisbursed,
}

/// Per-category unit-economics rollup (strictly integer paise).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct CategoryEconomicsBreakdown {
    pub completed_jobs: u64,
    pub failed_eligible_requests: u64,
    pub ineligible_requests: u64,
    pub excluded_requests: u64,
    pub completed_gmv_paise: i64,
    pub gross_fee_revenue_paise: i64,
    pub variable_cost_paise: i64,
    pub failed_request_direct_cost_paise: i64,
    pub contribution_before_fixed_paise: i64,
}

/// Published denominator counts for G5 cohort expansion gate (PRD Section 2.1 L69).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct GateDenominators {
    pub total_requests: u64,
    pub eligible_requests: u64,
    pub completed_jobs: u64,
    pub failed_eligible_requests: u64,
    pub ineligible_prequalified_out_requests: u64,
    pub excluded_requests: u64,
    pub ineligible_by_reason: BTreeMap<String, u64>,
    pub excluded_by_reason: BTreeMap<String, u64>,
}

/// Full PRD Section 13.3 cluster unit-economics and G5 readiness report (integer paise & bps).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct G5GateReadinessReport {
    pub cluster_id: Uuid,
    pub cluster_code: String,
    pub season_code: String,
    pub village_count: usize,
    pub denominators: GateDenominators,
    /// Non-revenue marketplace volume (never counted as platform revenue).
    pub completed_gmv_paise: i64,
    /// Non-revenue lender coordination milestone (never counted as platform revenue).
    pub disbursed_lender_credit_paise: i64,
    /// Provider-paid transparent completed-order fees.
    pub gross_fee_revenue_paise: i64,
    /// Signed written FPO operational subscription revenue only.
    pub signed_fpo_subscription_revenue_paise: i64,
    /// Unsigned pilot/draft FPO subscriptions (explicitly excluded from break-even).
    pub unsigned_fpo_pipeline_paise: i64,
    /// `gross_fee_revenue_paise + signed_fpo_subscription_revenue_paise`.
    pub total_platform_revenue_paise: i64,
    /// Sum of AI/STT/TTS/OCR, messaging, support, PSP, loss reserve, and failed-request direct costs.
    pub total_variable_cost_paise: i64,
    pub ai_and_media_spend_paise: i64,
    pub support_minutes: u64,
    pub support_cost_paise: i64,
    pub psp_fee_paise: i64,
    pub loss_reserve_paise: i64,
    pub failed_request_direct_cost_paise: i64,
    /// `total_platform_revenue_paise - total_variable_cost_paise`.
    pub contribution_before_fixed_paise: i64,
    pub fixed_cluster_overhead_paise: i64,
    /// `contribution_before_fixed_paise - fixed_cluster_overhead_paise`.
    pub net_seasonal_margin_paise: i64,
    /// Basis points (10000 = 100.00%) of failed-request direct cost relative to gross fee revenue.
    pub failed_request_cost_share_bps: u32,
    /// Basis points (10000 = 100.00%) of fixed overhead covered by signed FPO subscriptions.
    pub fpo_subscription_overhead_coverage_bps: u32,
    /// Basis points (10000 = 100.00%) of variable cost relative to gross fee revenue.
    pub variable_cost_share_of_gross_fee_bps: u32,
    pub has_signed_anchor_fpo_contract: bool,
    pub by_category: BTreeMap<ServiceCategory, CategoryEconomicsBreakdown>,
    pub g5_expansion_allowed: bool,
    pub blocking_reasons: Vec<String>,
    pub generated_at: DateTime<Utc>,
}
