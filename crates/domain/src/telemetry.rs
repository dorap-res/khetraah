use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{DomainError, DomainResult};
use crate::rollout::ServiceCategory;

/// Baseline cluster fixed overhead per season from PRD Section 13.2: INR 20,000 = 2,000,000 paise.
pub const DEFAULT_CLUSTER_FIXED_OVERHEAD_PAISE: i64 = 2_000_000;

/// Baseline blended unit contribution from PRD Section 13.2: INR 36.43 = 3,643 paise.
pub const BASELINE_UNIT_CONTRIBUTION_PAISE: i64 = 3_643;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TelemetryOutcome {
    Completed,
    FailedRequest,
    ExpiredRequest,
    FailedBatchProposal,
    ExpiredBatchProposal,
    Cancelled,
}

impl TelemetryOutcome {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Completed => "COMPLETED",
            Self::FailedRequest => "FAILED_REQUEST",
            Self::ExpiredRequest => "EXPIRED_REQUEST",
            Self::FailedBatchProposal => "FAILED_BATCH_PROPOSAL",
            Self::ExpiredBatchProposal => "EXPIRED_BATCH_PROPOSAL",
            Self::Cancelled => "CANCELLED",
        }
    }

    pub fn parse(s: &str) -> DomainResult<Self> {
        match s {
            "COMPLETED" => Ok(Self::Completed),
            "FAILED_REQUEST" => Ok(Self::FailedRequest),
            "EXPIRED_REQUEST" => Ok(Self::ExpiredRequest),
            "FAILED_BATCH_PROPOSAL" => Ok(Self::FailedBatchProposal),
            "EXPIRED_BATCH_PROPOSAL" => Ok(Self::ExpiredBatchProposal),
            "CANCELLED" => Ok(Self::Cancelled),
            other => Err(DomainError::Storage(format!(
                "unknown telemetry outcome '{other}'"
            ))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnitEconomicsEvent {
    pub event_id: Uuid,
    pub cluster_id: String,
    pub category: ServiceCategory,
    pub is_batched: bool,
    pub outcome: TelemetryOutcome,
    /// Some(true) if completed and evidence-confirmed before farmer-agreed latest window.
    pub on_time_verified: Option<bool>,
    pub ticket_paise: i64,
    pub revenue_paise: i64,
    pub ai_messaging_cost_paise: i64,
    pub field_support_cost_paise: i64,
    pub payment_cost_paise: i64,
    pub cancellation_reserve_paise: i64,
    pub operator_wage_paise: i64,
    pub provider_net_earnings_paise: i64,
    pub machine_minutes: i64,
    pub predicted_travel_minutes: i64,
    pub actual_travel_minutes: i64,
    pub travel_idle_minutes: i64,
    pub occurred_at: DateTime<Utc>,
}

impl UnitEconomicsEvent {
    pub fn variable_cost_paise(&self) -> i64 {
        self.ai_messaging_cost_paise
            + self.field_support_cost_paise
            + self.payment_cost_paise
            + self.cancellation_reserve_paise
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct SegmentMetrics {
    pub completed_jobs: i64,
    pub failed_or_expired_requests: i64,
    pub failed_or_expired_batch_proposals: i64,
    pub cancelled_jobs: i64,
    pub on_time_verified_jobs: i64,
    /// On-time verified completion rate in basis points (e.g., 8500 = 85.00%).
    pub on_time_verified_rate_bps: i64,
    pub total_ticket_paise: i64,
    pub average_ticket_paise: i64,
    pub total_revenue_paise: i64,
    pub total_variable_cost_paise: i64,
    /// Direct variable costs incurred specifically by failed/expired requests and batch proposals.
    pub failed_and_expired_variable_cost_paise: i64,
    pub net_contribution_paise: i64,
    pub contribution_per_completed_job_paise: i64,
    pub total_operator_wage_paise: i64,
    pub total_provider_net_earnings_paise: i64,
    pub total_machine_minutes: i64,
    pub provider_net_earnings_per_machine_hour_paise: i64,
    pub predicted_travel_minutes: i64,
    pub actual_travel_minutes: i64,
    pub travel_idle_minutes: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClusterUnitEconomicsSummary {
    pub cluster_id: String,
    pub fixed_overhead_paise: i64,
    pub baseline_unit_contribution_paise: i64,
    pub overall: SegmentMetrics,
    pub yantra: SegmentMetrics,
    pub mazdoor: SegmentMetrics,
    pub yantra_batched: SegmentMetrics,
    pub yantra_single_job: SegmentMetrics,
    /// Machinery seasonal contribution after variable costs (including failed/expired proposals).
    pub machinery_seasonal_contribution_paise: i64,
    /// Machinery net contribution after cluster fixed overhead.
    pub machinery_net_after_fixed_paise: i64,
    /// Estimated machinery completed jobs required to break even on fixed overhead at current unit margin.
    pub machinery_jobs_to_breakeven: Option<i64>,
    pub positive_machinery_contribution: bool,
    pub meets_g5_completion_target: bool,
}

pub fn aggregate_segment(events: &[&UnitEconomicsEvent]) -> SegmentMetrics {
    let mut m = SegmentMetrics::default();
    let mut jobs_with_window = 0i64;

    for e in events {
        let var_cost = e.variable_cost_paise();
        m.total_variable_cost_paise += var_cost;
        m.predicted_travel_minutes += e.predicted_travel_minutes;
        m.actual_travel_minutes += e.actual_travel_minutes;
        m.travel_idle_minutes += e.travel_idle_minutes;

        match e.outcome {
            TelemetryOutcome::Completed => {
                m.completed_jobs += 1;
                m.total_ticket_paise += e.ticket_paise;
                m.total_revenue_paise += e.revenue_paise;
                m.total_operator_wage_paise += e.operator_wage_paise;
                m.total_provider_net_earnings_paise += e.provider_net_earnings_paise;
                m.total_machine_minutes += e.machine_minutes;
                if let Some(on_time) = e.on_time_verified {
                    jobs_with_window += 1;
                    if on_time {
                        m.on_time_verified_jobs += 1;
                    }
                }
            }
            TelemetryOutcome::FailedRequest | TelemetryOutcome::ExpiredRequest => {
                m.failed_or_expired_requests += 1;
                m.failed_and_expired_variable_cost_paise += var_cost;
            }
            TelemetryOutcome::FailedBatchProposal | TelemetryOutcome::ExpiredBatchProposal => {
                m.failed_or_expired_batch_proposals += 1;
                m.failed_and_expired_variable_cost_paise += var_cost;
            }
            TelemetryOutcome::Cancelled => {
                m.cancelled_jobs += 1;
                if e.on_time_verified.is_some() {
                    jobs_with_window += 1;
                }
            }
        }
    }

    m.net_contribution_paise = m.total_revenue_paise - m.total_variable_cost_paise;

    if m.completed_jobs > 0 {
        m.average_ticket_paise = m.total_ticket_paise / m.completed_jobs;
        m.contribution_per_completed_job_paise = m.net_contribution_paise / m.completed_jobs;
    }

    if jobs_with_window > 0 {
        m.on_time_verified_rate_bps =
            ((i128::from(m.on_time_verified_jobs) * 10_000) / i128::from(jobs_with_window)) as i64;
    }

    if m.total_machine_minutes > 0 {
        m.provider_net_earnings_per_machine_hour_paise =
            ((i128::from(m.total_provider_net_earnings_paise) * 60)
                / i128::from(m.total_machine_minutes)) as i64;
    }

    m
}

pub fn summarize_cluster_unit_economics(
    cluster_id: &str,
    events: &[UnitEconomicsEvent],
    fixed_overhead_paise: i64,
) -> ClusterUnitEconomicsSummary {
    let all_refs: Vec<&UnitEconomicsEvent> = events.iter().collect();
    let yantra_refs: Vec<&UnitEconomicsEvent> = events
        .iter()
        .filter(|e| e.category == ServiceCategory::Yantra)
        .collect();
    let mazdoor_refs: Vec<&UnitEconomicsEvent> = events
        .iter()
        .filter(|e| e.category == ServiceCategory::Mazdoor)
        .collect();
    let yantra_batched_refs: Vec<&UnitEconomicsEvent> = yantra_refs
        .iter()
        .copied()
        .filter(|e| e.is_batched)
        .collect();
    let yantra_single_refs: Vec<&UnitEconomicsEvent> = yantra_refs
        .iter()
        .copied()
        .filter(|e| !e.is_batched)
        .collect();

    let overall = aggregate_segment(&all_refs);
    let yantra = aggregate_segment(&yantra_refs);
    let mazdoor = aggregate_segment(&mazdoor_refs);
    let yantra_batched = aggregate_segment(&yantra_batched_refs);
    let yantra_single_job = aggregate_segment(&yantra_single_refs);

    let machinery_seasonal_contribution_paise = yantra.net_contribution_paise;
    let machinery_net_after_fixed_paise =
        machinery_seasonal_contribution_paise - fixed_overhead_paise;

    let machinery_jobs_to_breakeven = if yantra.contribution_per_completed_job_paise > 0 {
        // Ceiling division: ceil(fixed_overhead / unit_contribution)
        let u = yantra.contribution_per_completed_job_paise;
        Some((fixed_overhead_paise + u - 1) / u)
    } else {
        None
    };

    ClusterUnitEconomicsSummary {
        cluster_id: cluster_id.to_string(),
        fixed_overhead_paise,
        baseline_unit_contribution_paise: BASELINE_UNIT_CONTRIBUTION_PAISE,
        overall,
        positive_machinery_contribution: machinery_seasonal_contribution_paise > 0,
        meets_g5_completion_target: yantra.on_time_verified_rate_bps >= 8_500,
        yantra,
        mazdoor,
        yantra_batched,
        yantra_single_job,
        machinery_seasonal_contribution_paise,
        machinery_net_after_fixed_paise,
        machinery_jobs_to_breakeven,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn telemetry_segments_yantra_mazdoor_batched_and_failed_proposals() {
        let now = Utc::now();
        let events = vec![
            // Batched Yantra completed job (higher ticket INR 3,500, 4% fee = INR 140)
            UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune".to_string(),
                category: ServiceCategory::Yantra,
                is_batched: true,
                outcome: TelemetryOutcome::Completed,
                on_time_verified: Some(true),
                ticket_paise: 350_000,
                revenue_paise: 14_000,
                ai_messaging_cost_paise: 800,
                field_support_cost_paise: 2_000,
                payment_cost_paise: 900,
                cancellation_reserve_paise: 700,
                operator_wage_paise: 50_000,
                provider_net_earnings_paise: 240_000,
                machine_minutes: 120,
                predicted_travel_minutes: 15,
                actual_travel_minutes: 18,
                travel_idle_minutes: 18,
                occurred_at: now,
            },
            // Failed/expired batch proposal still incurs direct variable cost (PRD 13.2/13.3)
            UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune".to_string(),
                category: ServiceCategory::Yantra,
                is_batched: true,
                outcome: TelemetryOutcome::ExpiredBatchProposal,
                on_time_verified: None,
                ticket_paise: 0,
                revenue_paise: 0,
                ai_messaging_cost_paise: 300,
                field_support_cost_paise: 1_000,
                payment_cost_paise: 0,
                cancellation_reserve_paise: 0,
                operator_wage_paise: 0,
                provider_net_earnings_paise: 0,
                machine_minutes: 0,
                predicted_travel_minutes: 0,
                actual_travel_minutes: 0,
                travel_idle_minutes: 0,
                occurred_at: now,
            },
            // Single-job Yantra completed
            UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune".to_string(),
                category: ServiceCategory::Yantra,
                is_batched: false,
                outcome: TelemetryOutcome::Completed,
                on_time_verified: Some(true),
                ticket_paise: 240_000,
                revenue_paise: 9_600,
                ai_messaging_cost_paise: 800,
                field_support_cost_paise: 2_200,
                payment_cost_paise: 900,
                cancellation_reserve_paise: 700,
                operator_wage_paise: 40_000,
                provider_net_earnings_paise: 160_000,
                machine_minutes: 120,
                predicted_travel_minutes: 35,
                actual_travel_minutes: 40,
                travel_idle_minutes: 40,
                occurred_at: now,
            },
            // Mazdoor completed (separate category)
            UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune".to_string(),
                category: ServiceCategory::Mazdoor,
                is_batched: false,
                outcome: TelemetryOutcome::Completed,
                on_time_verified: Some(true),
                ticket_paise: 224_000,
                revenue_paise: 8_960,
                ai_messaging_cost_paise: 800,
                field_support_cost_paise: 2_200,
                payment_cost_paise: 900,
                cancellation_reserve_paise: 700,
                operator_wage_paise: 200_000,
                provider_net_earnings_paise: 200_000,
                machine_minutes: 0,
                predicted_travel_minutes: 0,
                actual_travel_minutes: 0,
                travel_idle_minutes: 0,
                occurred_at: now,
            },
        ];

        let summary = summarize_cluster_unit_economics(
            "khed-pune",
            &events,
            DEFAULT_CLUSTER_FIXED_OVERHEAD_PAISE,
        );

        // Yantra batched: revenue 14000 - (4400 + 1300 failed proposal cost) = 8300 paise
        assert_eq!(summary.yantra_batched.net_contribution_paise, 8_300);
        assert_eq!(summary.yantra_batched.failed_or_expired_batch_proposals, 1);
        assert_eq!(
            summary
                .yantra_batched
                .failed_and_expired_variable_cost_paise,
            1_300
        );
        assert_eq!(
            summary
                .yantra_batched
                .provider_net_earnings_per_machine_hour_paise,
            120_000
        );

        // Yantra single job: revenue 9600 - 4600 = 5000 paise, 80_000 paise/hr
        assert_eq!(summary.yantra_single_job.net_contribution_paise, 5_000);
        assert_eq!(
            summary
                .yantra_single_job
                .provider_net_earnings_per_machine_hour_paise,
            80_000
        );

        // Yantra overall: 8300 + 5000 = 13300 across 2 jobs -> 6650 paise/job (> 3643 baseline!)
        assert_eq!(summary.yantra.net_contribution_paise, 13_300);
        assert_eq!(summary.yantra.contribution_per_completed_job_paise, 6_650);
        assert!(
            summary.yantra.contribution_per_completed_job_paise > BASELINE_UNIT_CONTRIBUTION_PAISE
        );
        assert_eq!(summary.yantra.travel_idle_minutes, 58);

        // Mazdoor tracked separately: 8960 - 4600 = 4360
        assert_eq!(summary.mazdoor.net_contribution_paise, 4_360);
        assert!(summary.positive_machinery_contribution);
        assert!(summary.meets_g5_completion_target);
        // Breakeven jobs at 6650 paise/job for 2,000,000 fixed = ceil(2000000 / 6650) = 301 (< 549 baseline!)
        assert_eq!(summary.machinery_jobs_to_breakeven, Some(301));
    }
}
