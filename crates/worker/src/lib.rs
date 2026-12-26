//! Background outbox/telemetry rollup worker (`crates/worker`).
//! Consumes queued PRD Section 13.3 unit-economics events, computes cluster and category
//! contributions in integer paise, and publishes up-to-date G5 gate readiness reports.

use chrono::{DateTime, Utc};
use khetraah_contracts::G5GateReadinessReport;
use khetraah_domain::economics::compute_g5_readiness_report;
use khetraah_storage::{InMemoryRepository, StorageError};
use std::collections::BTreeSet;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum WorkerError {
    #[error("storage error: {0}")]
    Storage(#[from] StorageError),
}

#[derive(Debug, Clone)]
pub struct EconomicsWorker {
    repo: InMemoryRepository,
}

impl EconomicsWorker {
    pub fn new(repo: InMemoryRepository) -> Self {
        Self { repo }
    }

    /// Processes all pending telemetry outbox events and refreshes affected cluster G5 reports.
    /// Returns the number of events processed and the refreshed G5 reports.
    pub fn process_outbox_once(
        &self,
        now: DateTime<Utc>,
    ) -> Result<(usize, Vec<G5GateReadinessReport>), WorkerError> {
        let drained = self.repo.drain_and_commit_outbox()?;
        let processed_count = drained.len();

        let mut affected_keys: BTreeSet<(Uuid, String)> = BTreeSet::new();
        for ev in &drained {
            affected_keys.insert((ev.zone_id, ev.season_code.clone()));
        }

        let mut reports = Vec::with_capacity(affected_keys.len());
        for (zone_id, season_code) in affected_keys {
            let report = self.recompute_cluster_g5_report(zone_id, &season_code, now)?;
            reports.push(report);
        }

        Ok((processed_count, reports))
    }

    /// Recomputes and persists the live G5 gate readiness report for a cluster and season.
    pub fn recompute_cluster_g5_report(
        &self,
        zone_id: Uuid,
        season_code: &str,
        now: DateTime<Utc>,
    ) -> Result<G5GateReadinessReport, WorkerError> {
        let zone = self.repo.get_zone(zone_id)?;
        let events = self
            .repo
            .list_economics_events_for_zone(zone_id, season_code)?;
        let subscriptions = self.repo.list_subscriptions_for_zone(zone_id)?;

        let report = compute_g5_readiness_report(&zone, season_code, &events, &subscriptions, now);
        self.repo.save_g5_report(report.clone())?;
        Ok(report)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worker_drains_outbox_and_publishes_blocked_baseline_and_ready_anchor_reports() {
        let now = Utc::now();
        let repo = InMemoryRepository::new();
        let (baseline_id, anchor_id) = repo.seed_sandbox_demo(now).unwrap();

        let worker = EconomicsWorker::new(repo.clone());
        let (processed, reports) = worker.process_outbox_once(now).unwrap();

        assert_eq!(processed, 252 + 108 + 500 + 20 + 180);
        assert_eq!(reports.len(), 2);

        let baseline = repo
            .get_g5_report(baseline_id, "RABI-2026")
            .unwrap()
            .expect("baseline report");
        assert_eq!(baseline.net_seasonal_margin_paise, -1_082_000);
        assert!(!baseline.g5_expansion_allowed);

        let anchor = repo
            .get_g5_report(anchor_id, "RABI-2026")
            .unwrap()
            .expect("anchor report");
        assert_eq!(anchor.net_seasonal_margin_paise, 1_274_000);
        assert!(anchor.g5_expansion_allowed);
    }
}
