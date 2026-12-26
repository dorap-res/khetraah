use std::collections::{BTreeMap, BTreeSet, VecDeque};

use chrono::{DateTime, Utc};
use khetraah_contracts::{DomainError, Paise};
use uuid::Uuid;

use crate::state_machines::RiskOverlay;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DependencyEdge {
    pub predecessor: Uuid,
    pub successor: Uuid,
    pub kind: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CandidateQuote {
    pub quote_id: Uuid,
    pub provider_id: Uuid,
    pub window_start: DateTime<Utc>,
    pub window_end: DateTime<Utc>,
    pub total_paise: Paise,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BreakdownReplanResult {
    pub cancelled_task_id: Uuid,
    pub affected_successor_tasks: Vec<(Uuid, RiskOverlay)>,
    pub selected_replacement: Option<CandidateQuote>,
    pub rejected_candidates: Vec<Uuid>,
    pub quote_delta_paise: Option<i64>,
    pub proposed_forecast_paise: Paise,
    pub committed_paise: Paise,
    pub requires_explicit_confirmation: bool,
}

/// Deterministic Kahn topological sort. Rejects any cyclic task dependency graph.
pub fn topological_sort(
    task_ids: &[Uuid],
    edges: &[DependencyEdge],
) -> Result<Vec<Uuid>, DomainError> {
    let mut indegree: BTreeMap<Uuid, usize> = BTreeMap::new();
    let mut adj: BTreeMap<Uuid, Vec<Uuid>> = BTreeMap::new();

    for &id in task_ids {
        indegree.insert(id, 0);
        adj.entry(id).or_default();
    }

    for edge in edges {
        if edge.predecessor == edge.successor {
            return Err(DomainError::CycleDetected(format!(
                "self-dependency on task {}",
                edge.predecessor
            )));
        }
        if !indegree.contains_key(&edge.predecessor) || !indegree.contains_key(&edge.successor) {
            return Err(DomainError::Validation(
                "dependency references task outside work plan".to_string(),
            ));
        }
        adj.entry(edge.predecessor)
            .or_default()
            .push(edge.successor);
        *indegree.entry(edge.successor).or_insert(0) += 1;
    }

    let mut ready: BTreeSet<Uuid> = indegree
        .iter()
        .filter_map(|(&id, &deg)| if deg == 0 { Some(id) } else { None })
        .collect();

    let mut ordered = Vec::with_capacity(task_ids.len());
    while let Some(next) = ready.pop_first() {
        ordered.push(next);
        if let Some(neighbors) = adj.get(&next) {
            for &n in neighbors {
                if let Some(deg) = indegree.get_mut(&n) {
                    *deg -= 1;
                    if *deg == 0 {
                        ready.insert(n);
                    }
                }
            }
        }
    }

    if ordered.len() != task_ids.len() {
        return Err(DomainError::CycleDetected(
            "task dependency graph contains a cycle".to_string(),
        ));
    }

    Ok(ordered)
}

/// Filters candidate replacement quotes against the task's hard `latest_finish` deadline.
/// Returns `(feasible, rejected_ids)`.
pub fn filter_feasible_quotes(
    latest_finish: Option<DateTime<Utc>>,
    candidates: &[CandidateQuote],
) -> (Vec<CandidateQuote>, Vec<Uuid>) {
    let mut feasible = Vec::new();
    let mut rejected = Vec::new();

    for candidate in candidates {
        if let Some(deadline) = latest_finish {
            if candidate.window_end > deadline {
                rejected.push(candidate.quote_id);
                continue;
            }
        }
        feasible.push(candidate.clone());
    }

    // Deterministic tie-breaking: earliest finish, then lowest total paise, then quote_id.
    feasible.sort_by(|a, b| {
        a.window_end
            .cmp(&b.window_end)
            .then_with(|| a.total_paise.cmp(&b.total_paise))
            .then_with(|| a.quote_id.cmp(&b.quote_id))
    });

    (feasible, rejected)
}

/// Computes a safe breakdown replan proposal:
/// - Never mutates or cancels confirmed downstream bookings.
/// - Marks downstream REQUIRED successors with `PREDECESSOR_RISK`.
/// - Eliminates infeasible candidates (such as `quote_machine_c` after `latest_finish`).
/// - Calculates signed delta paise and proposed forecast paise without creating any order.
pub fn compute_breakdown_replan(
    task_ids: &[Uuid],
    edges: &[DependencyEdge],
    broken_task_id: Uuid,
    cancelled_quote_paise: Paise,
    remaining_committed_paise: Paise,
    broken_task_latest_finish: Option<DateTime<Utc>>,
    candidates: &[CandidateQuote],
) -> Result<BreakdownReplanResult, DomainError> {
    let _ordered = topological_sort(task_ids, edges)?;

    // BFS over REQUIRED downstream edges from the broken task.
    let mut affected = Vec::new();
    let mut visited = BTreeSet::new();
    let mut queue = VecDeque::new();
    queue.push_back(broken_task_id);
    visited.insert(broken_task_id);

    while let Some(curr) = queue.pop_front() {
        for edge in edges {
            if edge.predecessor == curr && edge.kind == "REQUIRED" && visited.insert(edge.successor)
            {
                affected.push((edge.successor, RiskOverlay::PredecessorRisk));
                queue.push_back(edge.successor);
            }
        }
    }

    let (feasible, rejected_candidates) =
        filter_feasible_quotes(broken_task_latest_finish, candidates);
    let selected_replacement = feasible.into_iter().next();

    let (quote_delta_paise, proposed_forecast_paise) = match &selected_replacement {
        Some(best) => {
            let delta = best.total_paise.delta_signed(cancelled_quote_paise);
            let forecast = remaining_committed_paise.checked_add(best.total_paise)?;
            (Some(delta), forecast)
        }
        None => (None, remaining_committed_paise),
    };

    Ok(BreakdownReplanResult {
        cancelled_task_id: broken_task_id,
        affected_successor_tasks: affected,
        selected_replacement,
        rejected_candidates,
        quote_delta_paise,
        proposed_forecast_paise,
        committed_paise: remaining_committed_paise,
        requires_explicit_confirmation: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_cyclic_task_dependencies() {
        let a = Uuid::now_v7();
        let b = Uuid::now_v7();
        let edges = vec![
            DependencyEdge {
                predecessor: a,
                successor: b,
                kind: "REQUIRED".to_string(),
            },
            DependencyEdge {
                predecessor: b,
                successor: a,
                kind: "REQUIRED".to_string(),
            },
        ];
        let err = topological_sort(&[a, b], &edges).unwrap_err();
        assert!(matches!(err, DomainError::CycleDetected(_)));
    }

    #[test]
    fn breakdown_replan_matches_kr001_math() {
        let task_machine = Uuid::now_v7();
        let task_labour = Uuid::now_v7();
        let task_soil = Uuid::now_v7();
        let edges = vec![DependencyEdge {
            predecessor: task_machine,
            successor: task_labour,
            kind: "REQUIRED".to_string(),
        }];

        let latest_finish: DateTime<Utc> = "2027-01-01T10:30:00Z".parse().unwrap();
        let quote_b = CandidateQuote {
            quote_id: Uuid::now_v7(),
            provider_id: Uuid::now_v7(),
            window_start: "2027-01-01T07:30:00Z".parse().unwrap(),
            window_end: "2027-01-01T09:30:00Z".parse().unwrap(),
            total_paise: Paise::new(270_000).unwrap(),
        };
        let quote_c = CandidateQuote {
            quote_id: Uuid::now_v7(),
            provider_id: Uuid::now_v7(),
            window_start: "2027-01-02T04:30:00Z".parse().unwrap(),
            window_end: "2027-01-02T06:30:00Z".parse().unwrap(),
            total_paise: Paise::new(250_000).unwrap(),
        };

        let result = compute_breakdown_replan(
            &[task_machine, task_labour, task_soil],
            &edges,
            task_machine,
            Paise::new(240_000).unwrap(),
            Paise::new(224_000).unwrap(),
            Some(latest_finish),
            &[quote_b.clone(), quote_c.clone()],
        )
        .unwrap();

        assert_eq!(
            result.affected_successor_tasks,
            vec![(task_labour, RiskOverlay::PredecessorRisk)]
        );
        assert_eq!(
            result.selected_replacement.unwrap().quote_id,
            quote_b.quote_id
        );
        assert_eq!(result.rejected_candidates, vec![quote_c.quote_id]);
        assert_eq!(result.quote_delta_paise, Some(30_000));
        assert_eq!(result.proposed_forecast_paise.value(), 494_000);
        assert_eq!(result.committed_paise.value(), 224_000);
        assert!(result.requires_explicit_confirmation);
    }
}
