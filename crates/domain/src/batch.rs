use std::collections::{BTreeMap, HashSet};

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::{DomainError, DomainResult};

/// Guardrail from KhetRaah_Engineering_Buildbook_v2.0.md:L180:
/// Limit initial route batches to a maximum of 5 compatible jobs in the same coarse zone.
pub const MAX_BATCH_SIZE: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AllocationMode {
    Equal,
    Weighted,
}

impl AllocationMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Equal => "EQUAL",
            Self::Weighted => "WEIGHTED",
        }
    }

    pub fn parse(s: &str) -> DomainResult<Self> {
        match s {
            "EQUAL" => Ok(Self::Equal),
            "WEIGHTED" => Ok(Self::Weighted),
            other => Err(DomainError::InvalidAllocationInput {
                reason: format!("unknown allocation mode '{other}'"),
            }),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BatchStatus {
    Proposed,
    PartiallyConfirmed,
    Confirmed,
    Cancelled,
    Expired,
}

impl BatchStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Proposed => "PROPOSED",
            Self::PartiallyConfirmed => "PARTIALLY_CONFIRMED",
            Self::Confirmed => "CONFIRMED",
            Self::Cancelled => "CANCELLED",
            Self::Expired => "EXPIRED",
        }
    }

    pub fn parse(s: &str) -> DomainResult<Self> {
        match s {
            "PROPOSED" => Ok(Self::Proposed),
            "PARTIALLY_CONFIRMED" => Ok(Self::PartiallyConfirmed),
            "CONFIRMED" => Ok(Self::Confirmed),
            "CANCELLED" => Ok(Self::Cancelled),
            "EXPIRED" => Ok(Self::Expired),
            other => Err(DomainError::Storage(format!(
                "unknown batch status '{other}'"
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum MemberState {
    Proposed,
    FarmerConfirmed,
    ProviderAccepted,
    Withdrawn,
    Expired,
    Declined,
}

impl MemberState {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Proposed => "PROPOSED",
            Self::FarmerConfirmed => "FARMER_CONFIRMED",
            Self::ProviderAccepted => "PROVIDER_ACCEPTED",
            Self::Withdrawn => "WITHDRAWN",
            Self::Expired => "EXPIRED",
            Self::Declined => "DECLINED",
        }
    }

    pub fn parse(s: &str) -> DomainResult<Self> {
        match s {
            "PROPOSED" => Ok(Self::Proposed),
            "FARMER_CONFIRMED" => Ok(Self::FarmerConfirmed),
            "PROVIDER_ACCEPTED" => Ok(Self::ProviderAccepted),
            "WITHDRAWN" => Ok(Self::Withdrawn),
            "EXPIRED" => Ok(Self::Expired),
            "DECLINED" => Ok(Self::Declined),
            other => Err(DomainError::Storage(format!(
                "unknown member state '{other}'"
            ))),
        }
    }

    /// True if the farmer has accepted a price and commitment that must never silently increase.
    pub fn is_price_locked(&self) -> bool {
        matches!(self, Self::FarmerConfirmed | Self::ProviderAccepted)
    }

    pub fn is_active(&self) -> bool {
        matches!(
            self,
            Self::Proposed | Self::FarmerConfirmed | Self::ProviderAccepted
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TimeInterval {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
}

impl TimeInterval {
    /// Half-open interval overlap check for `[start, end)`.
    /// Touching boundaries (`a.end == b.start`) do not overlap.
    pub fn overlaps(&self, other: &TimeInterval) -> bool {
        self.start < other.end && other.start < self.end
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BatchJobRequest {
    pub task_id: String,
    pub farmer_id: String,
    /// Private farmer PII; never exposed to other batch members.
    pub farmer_name: String,
    /// Private farmer PII; never exposed to other batch members.
    pub farmer_phone: String,
    /// Private exact plot location; never exposed to other batch members.
    pub plot_location_exact: String,
    pub operation: String,
    pub coarse_zone: String,
    pub farmer_opt_in: bool,
    pub requested_start: DateTime<Utc>,
    pub latest_finish: DateTime<Utc>,
    pub duration_minutes: i64,
    pub setup_buffer_minutes: i64,
    pub base_machine_amount_paise: i64,
    pub operator_wage_paise: i64,
    pub min_operator_wage_paise: i64,
    pub platform_fee_paise: i64,
    #[serde(default)]
    pub fee_deducted_from_wage: bool,
    /// Weight used when `AllocationMode::Weighted` is selected; defaults to 1.
    #[serde(default = "default_weight")]
    pub weight: i64,
    pub cancellation_terms: String,
}

fn default_weight() -> i64 {
    1
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TravelLeg {
    pub from_task_id: String,
    pub to_task_id: String,
    pub travel_minutes: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BatchSolveRequest {
    pub cluster_id: String,
    pub provider_id: String,
    pub asset_id: String,
    pub operation: String,
    pub coarse_zone: String,
    pub shift_start: DateTime<Utc>,
    pub shift_end: DateTime<Utc>,
    /// Travel time in minutes from provider depot to first job.
    pub depot_travel_minutes: i64,
    /// Default travel time in minutes between two jobs in the same coarse zone if no explicit leg is given.
    pub default_inter_job_travel_minutes: i64,
    #[serde(default)]
    pub travel_legs: Vec<TravelLeg>,
    pub total_dispatch_paise: i64,
    pub allocation_mode: AllocationMode,
    #[serde(default)]
    pub existing_claims: Vec<TimeInterval>,
    pub jobs: Vec<BatchJobRequest>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DispatchAllocation {
    pub task_id: String,
    pub weight: i64,
    pub allocated_paise: i64,
    pub price_protected: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BatchMember {
    pub task_id: String,
    pub sequence_index: usize,
    pub farmer_id: String,
    pub farmer_name: String,
    pub farmer_phone: String,
    pub plot_location_exact: String,
    pub coarse_zone: String,
    pub farmer_opt_in: bool,
    pub scheduled_start: DateTime<Utc>,
    pub scheduled_end: DateTime<Utc>,
    pub travel_minutes_from_prev: i64,
    pub setup_buffer_minutes: i64,
    pub duration_minutes: i64,
    pub base_machine_amount_paise: i64,
    pub operator_wage_paise: i64,
    pub min_operator_wage_paise: i64,
    pub platform_fee_paise: i64,
    pub dispatch_share_paise: i64,
    pub total_quote_paise: i64,
    pub accepted_dispatch_share_paise: Option<i64>,
    pub accepted_total_paise: Option<i64>,
    pub weight: i64,
    pub cancellation_terms: String,
    pub quote_revision: i64,
    pub terms_hash: String,
    pub consent_id: Option<String>,
    pub state: MemberState,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RouteBatch {
    pub batch_id: Uuid,
    pub cluster_id: String,
    pub provider_id: String,
    pub asset_id: String,
    pub operation: String,
    pub coarse_zone: String,
    pub allocation_mode: AllocationMode,
    pub total_dispatch_paise: i64,
    pub protected_confirmed_shortfall_paise: i64,
    pub predicted_total_travel_minutes: i64,
    pub shift_start: DateTime<Utc>,
    pub shift_end: DateTime<Utc>,
    pub status: BatchStatus,
    pub row_version: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub members: Vec<BatchMember>,
    pub allocations: Vec<DispatchAllocation>,
}

/// Privacy-safe view returned to an individual farmer.
/// NEVER exposes other farmers' names, phone numbers, IDs, or plot locations.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FarmerBatchView {
    pub batch_id: Uuid,
    pub cluster_id: String,
    pub provider_id: String,
    pub operation: String,
    pub coarse_zone: String,
    pub allocation_mode: AllocationMode,
    pub active_member_count: usize,
    pub task_id: String,
    pub scheduled_start: DateTime<Utc>,
    pub scheduled_end: DateTime<Utc>,
    pub base_machine_amount_paise: i64,
    pub platform_fee_paise: i64,
    pub dispatch_share_paise: i64,
    pub total_quote_paise: i64,
    pub accepted_total_paise: Option<i64>,
    pub cancellation_terms: String,
    pub quote_revision: i64,
    pub terms_hash: String,
    pub state: MemberState,
    pub price_protection_notice: String,
}

/// Scoped view for the machinery provider or ops coordinator (coarse zone & sequence only;
/// omits other farmers' phone numbers and unconsented exact plot coordinates).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderBatchMemberView {
    pub task_id: String,
    pub sequence_index: usize,
    pub coarse_zone: String,
    pub scheduled_start: DateTime<Utc>,
    pub scheduled_end: DateTime<Utc>,
    pub travel_minutes_from_prev: i64,
    pub setup_buffer_minutes: i64,
    pub duration_minutes: i64,
    pub base_machine_amount_paise: i64,
    pub operator_wage_paise: i64,
    pub dispatch_share_paise: i64,
    pub total_quote_paise: i64,
    pub quote_revision: i64,
    pub state: MemberState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderBatchView {
    pub batch_id: Uuid,
    pub cluster_id: String,
    pub provider_id: String,
    pub asset_id: String,
    pub operation: String,
    pub coarse_zone: String,
    pub allocation_mode: AllocationMode,
    pub total_dispatch_paise: i64,
    pub protected_confirmed_shortfall_paise: i64,
    pub predicted_total_travel_minutes: i64,
    pub status: BatchStatus,
    pub row_version: i64,
    pub members: Vec<ProviderBatchMemberView>,
}

impl RouteBatch {
    pub fn to_farmer_view(&self, farmer_id: &str) -> DomainResult<FarmerBatchView> {
        let member = self
            .members
            .iter()
            .find(|m| m.farmer_id == farmer_id)
            .ok_or_else(|| {
                DomainError::Forbidden(format!(
                    "farmer '{farmer_id}' is not a member of batch '{}'",
                    self.batch_id
                ))
            })?;

        let active_member_count = self.members.iter().filter(|m| m.state.is_active()).count();

        Ok(FarmerBatchView {
            batch_id: self.batch_id,
            cluster_id: self.cluster_id.clone(),
            provider_id: self.provider_id.clone(),
            operation: self.operation.clone(),
            coarse_zone: self.coarse_zone.clone(),
            allocation_mode: self.allocation_mode,
            active_member_count,
            task_id: member.task_id.clone(),
            scheduled_start: member.scheduled_start,
            scheduled_end: member.scheduled_end,
            base_machine_amount_paise: member.base_machine_amount_paise,
            platform_fee_paise: member.platform_fee_paise,
            dispatch_share_paise: member.dispatch_share_paise,
            total_quote_paise: member.total_quote_paise,
            accepted_total_paise: member.accepted_total_paise,
            cancellation_terms: member.cancellation_terms.clone(),
            quote_revision: member.quote_revision,
            terms_hash: member.terms_hash.clone(),
            state: member.state,
            price_protection_notice:
                "Once confirmed, your accepted price will never increase if another batch member withdraws without your fresh explicit consent."
                    .to_string(),
        })
    }

    pub fn to_provider_view(&self) -> ProviderBatchView {
        ProviderBatchView {
            batch_id: self.batch_id,
            cluster_id: self.cluster_id.clone(),
            provider_id: self.provider_id.clone(),
            asset_id: self.asset_id.clone(),
            operation: self.operation.clone(),
            coarse_zone: self.coarse_zone.clone(),
            allocation_mode: self.allocation_mode,
            total_dispatch_paise: self.total_dispatch_paise,
            protected_confirmed_shortfall_paise: self.protected_confirmed_shortfall_paise,
            predicted_total_travel_minutes: self.predicted_total_travel_minutes,
            status: self.status,
            row_version: self.row_version,
            members: self
                .members
                .iter()
                .map(|m| ProviderBatchMemberView {
                    task_id: m.task_id.clone(),
                    sequence_index: m.sequence_index,
                    coarse_zone: m.coarse_zone.clone(),
                    scheduled_start: m.scheduled_start,
                    scheduled_end: m.scheduled_end,
                    travel_minutes_from_prev: m.travel_minutes_from_prev,
                    setup_buffer_minutes: m.setup_buffer_minutes,
                    duration_minutes: m.duration_minutes,
                    base_machine_amount_paise: m.base_machine_amount_paise,
                    operator_wage_paise: m.operator_wage_paise,
                    dispatch_share_paise: m.dispatch_share_paise,
                    total_quote_paise: m.total_quote_paise,
                    quote_revision: m.quote_revision,
                    state: m.state,
                })
                .collect(),
        }
    }
}

/// Computes a deterministic SHA-256 hash of a member's quote terms for idempotent consent checks.
#[allow(clippy::too_many_arguments)]
pub fn compute_terms_hash(
    batch_id: Uuid,
    task_id: &str,
    quote_revision: i64,
    scheduled_start: DateTime<Utc>,
    scheduled_end: DateTime<Utc>,
    base_machine_amount_paise: i64,
    platform_fee_paise: i64,
    dispatch_share_paise: i64,
    total_quote_paise: i64,
    cancellation_terms: &str,
) -> String {
    let mut hasher = Sha256::new();
    let payload = format!(
        "{batch_id}|{task_id}|{quote_revision}|{}|{}|{base_machine_amount_paise}|{platform_fee_paise}|{dispatch_share_paise}|{total_quote_paise}|{cancellation_terms}",
        scheduled_start.to_rfc3339(),
        scheduled_end.to_rfc3339()
    );
    hasher.update(payload.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Allocates `total_dispatch_paise` across `(task_id, weight)` pairs using integer-paise
/// largest-remainder rounding so the sum of shares equals `total_dispatch_paise` exactly.
///
/// Ties in remainder are broken deterministically by `task_id` ascending.
pub fn allocate_dispatch_paise(
    total_dispatch_paise: i64,
    mode: AllocationMode,
    items: &[(String, i64)],
) -> DomainResult<Vec<DispatchAllocation>> {
    if total_dispatch_paise < 0 {
        return Err(DomainError::InvalidAllocationInput {
            reason: "total_dispatch_paise must be non-negative".to_string(),
        });
    }
    if items.is_empty() {
        return Err(DomainError::InvalidAllocationInput {
            reason: "cannot allocate dispatch cost to zero members".to_string(),
        });
    }

    let weights: Vec<(String, i64)> = items
        .iter()
        .map(|(task_id, w)| {
            let effective_w = match mode {
                AllocationMode::Equal => 1,
                AllocationMode::Weighted => *w,
            };
            if effective_w <= 0 {
                return Err(DomainError::InvalidAllocationInput {
                    reason: format!("weight for task '{task_id}' must be positive"),
                });
            }
            Ok((task_id.clone(), effective_w))
        })
        .collect::<DomainResult<Vec<_>>>()?;

    let sum_w: i128 = weights.iter().map(|(_, w)| i128::from(*w)).sum();
    let total = i128::from(total_dispatch_paise);

    struct Row {
        idx: usize,
        task_id: String,
        weight: i64,
        base: i64,
        remainder: i128,
    }

    let mut rows: Vec<Row> = weights
        .into_iter()
        .enumerate()
        .map(|(idx, (task_id, w))| {
            let num = total * i128::from(w);
            let base = (num / sum_w) as i64;
            let remainder = num % sum_w;
            Row {
                idx,
                task_id,
                weight: w,
                base,
                remainder,
            }
        })
        .collect();

    let allocated_base: i64 = rows.iter().map(|r| r.base).sum();
    let mut leftover = total_dispatch_paise - allocated_base;

    // Sort indices by largest remainder descending, then task_id ascending for stability.
    let mut order: Vec<usize> = (0..rows.len()).collect();
    order.sort_by(|&a, &b| {
        rows[b]
            .remainder
            .cmp(&rows[a].remainder)
            .then_with(|| rows[a].task_id.cmp(&rows[b].task_id))
    });

    for idx in order {
        if leftover <= 0 {
            break;
        }
        rows[idx].base += 1;
        leftover -= 1;
    }

    rows.sort_by_key(|r| r.idx);

    let allocations: Vec<DispatchAllocation> = rows
        .into_iter()
        .map(|r| DispatchAllocation {
            task_id: r.task_id,
            weight: r.weight,
            allocated_paise: r.base,
            price_protected: false,
        })
        .collect();

    debug_assert_eq!(
        allocations.iter().map(|a| a.allocated_paise).sum::<i64>(),
        total_dispatch_paise
    );

    Ok(allocations)
}

/// Deterministic MAC-08 route batch solver.
///
/// Validates all guardrails (max 5 jobs, same operation, same coarse zone, individual opt-in,
/// operator wage non-suppression), evaluates permutations for N <= 5 deterministically to find
/// the optimal feasible schedule respecting travel/setup buffers, deadlines, shift bounds, and
/// existing machine claims, and allocates shared dispatch fees in exact integer paise.
pub fn solve_route_batch(req: &BatchSolveRequest, now: DateTime<Utc>) -> DomainResult<RouteBatch> {
    if req.jobs.is_empty() || req.jobs.len() > MAX_BATCH_SIZE {
        return Err(DomainError::InvalidBatchSize {
            max: MAX_BATCH_SIZE,
            actual: req.jobs.len(),
        });
    }
    if req.shift_start >= req.shift_end {
        return Err(DomainError::InfeasibleSchedule {
            reason: "provider shift_start must be before shift_end".to_string(),
        });
    }
    if req.depot_travel_minutes < 0 || req.default_inter_job_travel_minutes < 0 {
        return Err(DomainError::InfeasibleSchedule {
            reason: "travel minutes must be non-negative".to_string(),
        });
    }

    let mut seen_tasks = HashSet::new();
    for job in &req.jobs {
        if !seen_tasks.insert(job.task_id.as_str()) {
            return Err(DomainError::DuplicateTaskId {
                task_id: job.task_id.clone(),
            });
        }
        if job.operation != req.operation {
            return Err(DomainError::IncompatibleOperation {
                expected: req.operation.clone(),
                found: job.operation.clone(),
            });
        }
        if job.coarse_zone != req.coarse_zone {
            return Err(DomainError::ZoneMismatch {
                task_id: job.task_id.clone(),
                expected: req.coarse_zone.clone(),
                found: job.coarse_zone.clone(),
            });
        }
        if !job.farmer_opt_in {
            return Err(DomainError::OptInRequired {
                task_id: job.task_id.clone(),
            });
        }
        if job.fee_deducted_from_wage {
            return Err(DomainError::OperatorWageSuppressionForbidden {
                task_id: job.task_id.clone(),
                reason: "platform fees cannot be deducted from operator wages".to_string(),
            });
        }
        if job.operator_wage_paise < job.min_operator_wage_paise {
            return Err(DomainError::OperatorWageSuppressionForbidden {
                task_id: job.task_id.clone(),
                reason: format!(
                    "operator wage {} paise is below minimum {} paise",
                    job.operator_wage_paise, job.min_operator_wage_paise
                ),
            });
        }
        if job.duration_minutes <= 0 || job.setup_buffer_minutes < 0 {
            return Err(DomainError::InfeasibleSchedule {
                reason: format!(
                    "task '{}' has invalid duration or setup buffer",
                    job.task_id
                ),
            });
        }
        if job.requested_start >= job.latest_finish {
            return Err(DomainError::InfeasibleSchedule {
                reason: format!("task '{}' requested_start >= latest_finish", job.task_id),
            });
        }
    }

    let mut travel_map: BTreeMap<(&str, &str), i64> = BTreeMap::new();
    for leg in &req.travel_legs {
        if leg.travel_minutes < 0 {
            return Err(DomainError::InfeasibleSchedule {
                reason: "travel leg duration must be non-negative".to_string(),
            });
        }
        travel_map.insert(
            (leg.from_task_id.as_str(), leg.to_task_id.as_str()),
            leg.travel_minutes,
        );
    }

    // Sort jobs deterministically by earliest deadline, then requested_start, then task_id.
    let mut indices: Vec<usize> = (0..req.jobs.len()).collect();
    indices.sort_by(|&a, &b| {
        req.jobs[a]
            .latest_finish
            .cmp(&req.jobs[b].latest_finish)
            .then_with(|| {
                req.jobs[a]
                    .requested_start
                    .cmp(&req.jobs[b].requested_start)
            })
            .then_with(|| req.jobs[a].task_id.cmp(&req.jobs[b].task_id))
    });

    // Since N <= 5 (at most 120 permutations), evaluate all permutations deterministically
    // to find the feasible route with minimal total travel minutes, then earliest finish time.
    let mut perms = Vec::new();
    generate_permutations(&mut indices, 0, &mut perms);

    struct CandidateSchedule {
        total_travel_minutes: i64,
        finish_time: DateTime<Utc>,
        task_order_key: Vec<String>,
        slots: Vec<(usize, DateTime<Utc>, DateTime<Utc>, i64)>,
    }

    let mut best: Option<CandidateSchedule> = None;

    for perm in perms {
        if let Some((slots, total_travel, finish_time)) = evaluate_sequence(&perm, req, &travel_map)
        {
            let task_order_key: Vec<String> =
                perm.iter().map(|&i| req.jobs[i].task_id.clone()).collect();
            let candidate = CandidateSchedule {
                total_travel_minutes: total_travel,
                finish_time,
                task_order_key,
                slots,
            };

            let is_better = match &best {
                None => true,
                Some(curr) => {
                    (
                        candidate.total_travel_minutes,
                        candidate.finish_time,
                        &candidate.task_order_key,
                    ) < (
                        curr.total_travel_minutes,
                        curr.finish_time,
                        &curr.task_order_key,
                    )
                }
            };
            if is_better {
                best = Some(candidate);
            }
        }
    }

    let chosen = best.ok_or_else(|| DomainError::InfeasibleSchedule {
        reason: "no permutation satisfies requested windows, latest finish deadlines, travel/setup buffers, shift limits, and existing claims".to_string(),
    })?;

    let allocation_inputs: Vec<(String, i64)> = chosen
        .slots
        .iter()
        .map(|(job_idx, _, _, _)| {
            let job = &req.jobs[*job_idx];
            (job.task_id.clone(), job.weight)
        })
        .collect();

    let allocations = allocate_dispatch_paise(
        req.total_dispatch_paise,
        req.allocation_mode,
        &allocation_inputs,
    )?;

    let batch_id = Uuid::new_v4();
    let mut members = Vec::with_capacity(chosen.slots.len());

    for (seq_idx, ((job_idx, start, end, travel_mins), alloc)) in
        chosen.slots.into_iter().zip(allocations.iter()).enumerate()
    {
        let job = &req.jobs[job_idx];
        let total_quote_paise =
            job.base_machine_amount_paise + job.platform_fee_paise + alloc.allocated_paise;
        let terms_hash = compute_terms_hash(
            batch_id,
            &job.task_id,
            1,
            start,
            end,
            job.base_machine_amount_paise,
            job.platform_fee_paise,
            alloc.allocated_paise,
            total_quote_paise,
            &job.cancellation_terms,
        );

        members.push(BatchMember {
            task_id: job.task_id.clone(),
            sequence_index: seq_idx,
            farmer_id: job.farmer_id.clone(),
            farmer_name: job.farmer_name.clone(),
            farmer_phone: job.farmer_phone.clone(),
            plot_location_exact: job.plot_location_exact.clone(),
            coarse_zone: job.coarse_zone.clone(),
            farmer_opt_in: job.farmer_opt_in,
            scheduled_start: start,
            scheduled_end: end,
            travel_minutes_from_prev: travel_mins,
            setup_buffer_minutes: job.setup_buffer_minutes,
            duration_minutes: job.duration_minutes,
            base_machine_amount_paise: job.base_machine_amount_paise,
            operator_wage_paise: job.operator_wage_paise,
            min_operator_wage_paise: job.min_operator_wage_paise,
            platform_fee_paise: job.platform_fee_paise,
            dispatch_share_paise: alloc.allocated_paise,
            total_quote_paise,
            accepted_dispatch_share_paise: None,
            accepted_total_paise: None,
            weight: alloc.weight,
            cancellation_terms: job.cancellation_terms.clone(),
            quote_revision: 1,
            terms_hash,
            consent_id: None,
            state: MemberState::Proposed,
            updated_at: now,
        });
    }

    Ok(RouteBatch {
        batch_id,
        cluster_id: req.cluster_id.clone(),
        provider_id: req.provider_id.clone(),
        asset_id: req.asset_id.clone(),
        operation: req.operation.clone(),
        coarse_zone: req.coarse_zone.clone(),
        allocation_mode: req.allocation_mode,
        total_dispatch_paise: req.total_dispatch_paise,
        protected_confirmed_shortfall_paise: 0,
        predicted_total_travel_minutes: chosen.total_travel_minutes,
        shift_start: req.shift_start,
        shift_end: req.shift_end,
        status: BatchStatus::Proposed,
        row_version: 1,
        created_at: now,
        updated_at: now,
        members,
        allocations,
    })
}

type ScheduledSlot = (usize, DateTime<Utc>, DateTime<Utc>, i64);
type SequenceEvalResult = (Vec<ScheduledSlot>, i64, DateTime<Utc>);

fn evaluate_sequence(
    perm: &[usize],
    req: &BatchSolveRequest,
    travel_map: &BTreeMap<(&str, &str), i64>,
) -> Option<SequenceEvalResult> {
    let mut prev_end: Option<DateTime<Utc>> = None;
    let mut prev_task: Option<&str> = None;
    let mut total_travel = 0i64;
    let mut slots = Vec::with_capacity(perm.len());

    for &idx in perm {
        let job = &req.jobs[idx];
        let travel_mins = match prev_task {
            None => req.depot_travel_minutes,
            Some(prev_id) => *travel_map
                .get(&(prev_id, job.task_id.as_str()))
                .unwrap_or(&req.default_inter_job_travel_minutes),
        };

        let earliest_by_route = match prev_end {
            None => req.shift_start + Duration::minutes(travel_mins + job.setup_buffer_minutes),
            Some(pe) => pe + Duration::minutes(travel_mins + job.setup_buffer_minutes),
        };

        let start = if earliest_by_route > job.requested_start {
            earliest_by_route
        } else {
            job.requested_start
        };
        let end = start + Duration::minutes(job.duration_minutes);

        if start < req.shift_start || end > req.shift_end || end > job.latest_finish {
            return None;
        }

        // Occupied window includes travel + setup buffer before work start so claims never collide.
        let occupied_start = start - Duration::minutes(travel_mins + job.setup_buffer_minutes);
        let occupied = TimeInterval {
            start: if occupied_start < req.shift_start {
                req.shift_start
            } else {
                occupied_start
            },
            end,
        };

        if req.existing_claims.iter().any(|c| c.overlaps(&occupied)) {
            return None;
        }

        total_travel += travel_mins;
        prev_end = Some(end);
        prev_task = Some(job.task_id.as_str());
        slots.push((idx, start, end, travel_mins));
    }

    let finish_time = prev_end?;
    Some((slots, total_travel, finish_time))
}

fn generate_permutations(items: &mut [usize], start: usize, out: &mut Vec<Vec<usize>>) {
    if start == items.len() {
        out.push(items.to_vec());
        return;
    }
    for i in start..items.len() {
        items.swap(start, i);
        generate_permutations(items, start + 1, out);
        items.swap(start, i);
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RepriceOutcome {
    pub withdrawn_task_id: String,
    pub preserved_confirmed_tasks: Vec<String>,
    pub repriced_unconfirmed_tasks: Vec<String>,
    pub protected_confirmed_shortfall_paise: i64,
    pub updated_allocations: Vec<DispatchAllocation>,
}

/// Handles withdrawal of a batch member while strictly enforcing the MAC-08 guardrail:
/// - Reprices ONLY unconfirmed (`Proposed`) members with a new `quote_revision` and `terms_hash`.
/// - NEVER increases a confirmed (`FarmerConfirmed` or `ProviderAccepted`) member's accepted
///   price without fresh explicit consent.
pub fn reprice_after_withdrawal(
    batch: &mut RouteBatch,
    withdrawing_task_id: &str,
    now: DateTime<Utc>,
) -> DomainResult<RepriceOutcome> {
    let target = batch
        .members
        .iter_mut()
        .find(|m| m.task_id == withdrawing_task_id)
        .ok_or_else(|| {
            DomainError::NotFound(format!(
                "task '{withdrawing_task_id}' not found in batch '{}'",
                batch.batch_id
            ))
        })?;

    if !target.state.is_active() {
        return Err(DomainError::InvalidStateTransition {
            task_id: withdrawing_task_id.to_string(),
            from: target.state.as_str().to_string(),
            to: MemberState::Withdrawn.as_str().to_string(),
        });
    }

    target.state = MemberState::Withdrawn;
    target.updated_at = now;

    let active_items: Vec<(String, i64)> = batch
        .members
        .iter()
        .filter(|m| m.state.is_active())
        .map(|m| (m.task_id.clone(), m.weight))
        .collect();

    if active_items.is_empty() {
        batch.status = BatchStatus::Cancelled;
        batch.protected_confirmed_shortfall_paise = 0;
        batch.allocations.clear();
        batch.row_version += 1;
        batch.updated_at = now;
        return Ok(RepriceOutcome {
            withdrawn_task_id: withdrawing_task_id.to_string(),
            preserved_confirmed_tasks: vec![],
            repriced_unconfirmed_tasks: vec![],
            protected_confirmed_shortfall_paise: 0,
            updated_allocations: vec![],
        });
    }

    let recomputed = allocate_dispatch_paise(
        batch.total_dispatch_paise,
        batch.allocation_mode,
        &active_items,
    )?;

    let mut recomputed_map: BTreeMap<String, i64> = BTreeMap::new();
    for alloc in &recomputed {
        recomputed_map.insert(alloc.task_id.clone(), alloc.allocated_paise);
    }

    let mut preserved_confirmed_tasks = Vec::new();
    let mut repriced_unconfirmed_tasks = Vec::new();
    let mut protected_shortfall = 0i64;
    let mut updated_allocations = Vec::new();

    for member in &mut batch.members {
        if !member.state.is_active() {
            continue;
        }
        let recomputed_share = recomputed_map[&member.task_id];

        if member.state.is_price_locked() {
            let locked_share = member
                .accepted_dispatch_share_paise
                .unwrap_or(member.dispatch_share_paise);
            let locked_total = member
                .accepted_total_paise
                .unwrap_or(member.total_quote_paise);

            if recomputed_share > locked_share {
                // Guardrail: NEVER silently increase confirmed member's price.
                protected_shortfall += recomputed_share - locked_share;
                member.dispatch_share_paise = locked_share;
                member.total_quote_paise = locked_total;
                preserved_confirmed_tasks.push(member.task_id.clone());
                updated_allocations.push(DispatchAllocation {
                    task_id: member.task_id.clone(),
                    weight: member.weight,
                    allocated_paise: locked_share,
                    price_protected: true,
                });
            } else {
                // Recomputed share did not increase; confirmed member stays at locked price.
                preserved_confirmed_tasks.push(member.task_id.clone());
                updated_allocations.push(DispatchAllocation {
                    task_id: member.task_id.clone(),
                    weight: member.weight,
                    allocated_paise: locked_share,
                    price_protected: false,
                });
            }
        } else {
            // Unconfirmed (`Proposed`) member is repriced transparently with a new revision.
            member.dispatch_share_paise = recomputed_share;
            member.total_quote_paise =
                member.base_machine_amount_paise + member.platform_fee_paise + recomputed_share;
            member.quote_revision += 1;
            member.terms_hash = compute_terms_hash(
                batch.batch_id,
                &member.task_id,
                member.quote_revision,
                member.scheduled_start,
                member.scheduled_end,
                member.base_machine_amount_paise,
                member.platform_fee_paise,
                member.dispatch_share_paise,
                member.total_quote_paise,
                &member.cancellation_terms,
            );
            member.updated_at = now;
            repriced_unconfirmed_tasks.push(member.task_id.clone());
            updated_allocations.push(DispatchAllocation {
                task_id: member.task_id.clone(),
                weight: member.weight,
                allocated_paise: recomputed_share,
                price_protected: false,
            });
        }
    }

    batch.protected_confirmed_shortfall_paise = protected_shortfall;
    batch.allocations = updated_allocations.clone();
    batch.status = compute_batch_status(&batch.members);
    batch.row_version += 1;
    batch.updated_at = now;

    Ok(RepriceOutcome {
        withdrawn_task_id: withdrawing_task_id.to_string(),
        preserved_confirmed_tasks,
        repriced_unconfirmed_tasks,
        protected_confirmed_shortfall_paise: protected_shortfall,
        updated_allocations,
    })
}

pub fn compute_batch_status(members: &[BatchMember]) -> BatchStatus {
    let active: Vec<&BatchMember> = members.iter().filter(|m| m.state.is_active()).collect();
    if active.is_empty() {
        return BatchStatus::Cancelled;
    }
    if active
        .iter()
        .all(|m| m.state == MemberState::ProviderAccepted)
    {
        return BatchStatus::Confirmed;
    }
    if active.iter().any(|m| m.state.is_price_locked()) {
        return BatchStatus::PartiallyConfirmed;
    }
    BatchStatus::Proposed
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn dt(hour: u32, min: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2027, 1, 1, hour, min, 0).unwrap()
    }

    fn sample_job(id: &str, farmer_id: &str, req_h: u32, latest_h: u32) -> BatchJobRequest {
        BatchJobRequest {
            task_id: id.to_string(),
            farmer_id: farmer_id.to_string(),
            farmer_name: format!("Farmer {farmer_id}"),
            farmer_phone: format!("+9199999000{id}"),
            plot_location_exact: format!("18.8501,73.8801-{id}"),
            operation: "ROTAVATOR".to_string(),
            coarse_zone: "KHED_VILLAGE_CELL_A".to_string(),
            farmer_opt_in: true,
            requested_start: dt(req_h, 0),
            latest_finish: dt(latest_h, 0),
            duration_minutes: 60,
            setup_buffer_minutes: 10,
            base_machine_amount_paise: 205000,
            operator_wage_paise: 40000,
            min_operator_wage_paise: 35000,
            platform_fee_paise: 5000,
            fee_deducted_from_wage: false,
            weight: 1,
            cancellation_terms: "Free cancellation before provider acceptance".to_string(),
        }
    }

    #[test]
    fn equal_allocation_45000_across_3_jobs() {
        let allocs = allocate_dispatch_paise(
            45_000,
            AllocationMode::Equal,
            &[
                ("t1".to_string(), 1),
                ("t2".to_string(), 1),
                ("t3".to_string(), 1),
            ],
        )
        .unwrap();
        assert_eq!(allocs.len(), 3);
        assert!(allocs.iter().all(|a| a.allocated_paise == 15_000));
        assert_eq!(
            allocs.iter().map(|a| a.allocated_paise).sum::<i64>(),
            45_000
        );
    }

    #[test]
    fn uneven_largest_remainder_sums_exactly_and_is_deterministic() {
        let allocs = allocate_dispatch_paise(
            10_000,
            AllocationMode::Equal,
            &[
                ("t_b".to_string(), 1),
                ("t_a".to_string(), 1),
                ("t_c".to_string(), 1),
            ],
        )
        .unwrap();
        assert_eq!(
            allocs.iter().map(|a| a.allocated_paise).sum::<i64>(),
            10_000
        );
        // t_a wins the +1 paise tie-break deterministically
        let map: BTreeMap<_, _> = allocs
            .into_iter()
            .map(|a| (a.task_id, a.allocated_paise))
            .collect();
        assert_eq!(map["t_a"], 3_334);
        assert_eq!(map["t_b"], 3_333);
        assert_eq!(map["t_c"], 3_333);
    }

    #[test]
    fn weighted_largest_remainder_sums_exactly() {
        let allocs = allocate_dispatch_paise(
            45_001,
            AllocationMode::Weighted,
            &[
                ("t1".to_string(), 2),
                ("t2".to_string(), 3),
                ("t3".to_string(), 5),
            ],
        )
        .unwrap();
        assert_eq!(
            allocs.iter().map(|a| a.allocated_paise).sum::<i64>(),
            45_001
        );
        assert_eq!(allocs[0].allocated_paise, 9_000);
        assert_eq!(allocs[1].allocated_paise, 13_500);
        assert_eq!(allocs[2].allocated_paise, 22_501);
    }

    #[test]
    fn rejects_more_than_5_jobs_and_zone_mismatch_and_wage_suppression() {
        let mut req = BatchSolveRequest {
            cluster_id: "khed-pune".to_string(),
            provider_id: "prov_1".to_string(),
            asset_id: "asset_1".to_string(),
            operation: "ROTAVATOR".to_string(),
            coarse_zone: "KHED_VILLAGE_CELL_A".to_string(),
            shift_start: dt(6, 0),
            shift_end: dt(20, 0),
            depot_travel_minutes: 15,
            default_inter_job_travel_minutes: 15,
            travel_legs: vec![],
            total_dispatch_paise: 45_000,
            allocation_mode: AllocationMode::Equal,
            existing_claims: vec![],
            jobs: (1..=6)
                .map(|i| sample_job(&format!("t{i}"), &format!("f{i}"), 7, 19))
                .collect(),
        };
        assert!(matches!(
            solve_route_batch(&req, dt(5, 0)),
            Err(DomainError::InvalidBatchSize { max: 5, actual: 6 })
        ));

        req.jobs.truncate(3);
        req.jobs[1].coarse_zone = "OTHER_ZONE".to_string();
        assert!(matches!(
            solve_route_batch(&req, dt(5, 0)),
            Err(DomainError::ZoneMismatch { .. })
        ));

        req.jobs[1].coarse_zone = "KHED_VILLAGE_CELL_A".to_string();
        req.jobs[2].fee_deducted_from_wage = true;
        assert!(matches!(
            solve_route_batch(&req, dt(5, 0)),
            Err(DomainError::OperatorWageSuppressionForbidden { .. })
        ));
    }

    #[test]
    fn withdrawal_reprices_only_unconfirmed_and_preserves_confirmed_price() {
        let req = BatchSolveRequest {
            cluster_id: "khed-pune".to_string(),
            provider_id: "prov_1".to_string(),
            asset_id: "asset_1".to_string(),
            operation: "ROTAVATOR".to_string(),
            coarse_zone: "KHED_VILLAGE_CELL_A".to_string(),
            shift_start: dt(6, 0),
            shift_end: dt(18, 0),
            depot_travel_minutes: 15,
            default_inter_job_travel_minutes: 15,
            travel_legs: vec![],
            total_dispatch_paise: 45_000,
            allocation_mode: AllocationMode::Equal,
            existing_claims: vec![],
            jobs: vec![
                sample_job("t1", "f1", 7, 12),
                sample_job("t2", "f2", 9, 14),
                sample_job("t3", "f3", 11, 16),
            ],
        };

        let mut batch = solve_route_batch(&req, dt(5, 0)).unwrap();
        assert_eq!(batch.members[0].dispatch_share_paise, 15_000);
        assert_eq!(batch.members[0].total_quote_paise, 225_000);

        // Farmer 1 confirms t1 at 225_000 paise (15_000 dispatch share).
        batch.members[0].state = MemberState::FarmerConfirmed;
        batch.members[0].accepted_dispatch_share_paise = Some(15_000);
        batch.members[0].accepted_total_paise = Some(225_000);

        // Farmer 3 withdraws t3; t2 is still Proposed.
        let outcome = reprice_after_withdrawal(&mut batch, "t3", dt(5, 30)).unwrap();
        assert_eq!(outcome.preserved_confirmed_tasks, vec!["t1"]);
        assert_eq!(outcome.repriced_unconfirmed_tasks, vec!["t2"]);
        assert_eq!(outcome.protected_confirmed_shortfall_paise, 7_500);

        // Confirmed t1 price MUST NOT increase.
        let m1 = batch.members.iter().find(|m| m.task_id == "t1").unwrap();
        assert_eq!(m1.dispatch_share_paise, 15_000);
        assert_eq!(m1.total_quote_paise, 225_000);
        assert_eq!(m1.quote_revision, 1);

        // Unconfirmed t2 repriced to 22_500 share, revision bumped.
        let m2 = batch.members.iter().find(|m| m.task_id == "t2").unwrap();
        assert_eq!(m2.dispatch_share_paise, 22_500);
        assert_eq!(m2.total_quote_paise, 232_500);
        assert_eq!(m2.quote_revision, 2);
    }

    #[test]
    fn farmer_view_never_leaks_other_farmers_pii_or_plots() {
        let req = BatchSolveRequest {
            cluster_id: "khed-pune".to_string(),
            provider_id: "prov_1".to_string(),
            asset_id: "asset_1".to_string(),
            operation: "ROTAVATOR".to_string(),
            coarse_zone: "KHED_VILLAGE_CELL_A".to_string(),
            shift_start: dt(6, 0),
            shift_end: dt(18, 0),
            depot_travel_minutes: 15,
            default_inter_job_travel_minutes: 15,
            travel_legs: vec![],
            total_dispatch_paise: 45_000,
            allocation_mode: AllocationMode::Equal,
            existing_claims: vec![],
            jobs: vec![sample_job("t1", "f1", 7, 12), sample_job("t2", "f2", 9, 14)],
        };
        let batch = solve_route_batch(&req, dt(5, 0)).unwrap();
        let view = batch.to_farmer_view("f1").unwrap();
        let json = serde_json::to_string(&view).unwrap();
        assert!(!json.contains("Farmer f2"));
        assert!(!json.contains("+9199999000t2"));
        assert!(!json.contains("18.8501,73.8801-t2"));
        assert!(!json.contains("18.8501,73.8801-t1"));
    }
}
