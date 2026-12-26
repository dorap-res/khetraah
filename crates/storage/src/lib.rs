//! Transactional storage repository for clusters, verified supply windows, FPO subscriptions,
//! ID-02 delegation grants, durable PRD 13.3 telemetry outbox, and G5 gate readiness reports.
//! Matches the schema in `db/migrations/0001_fpo_clusters_economics.sql`.

use chrono::{DateTime, Duration, Utc};
use khetraah_contracts::{
    EconomicsOutcomeKind, G5GateReadinessReport, ServiceCategory, SubscriptionBillingStatus,
};
use khetraah_domain::cluster::{FpoRoster, ServiceZone, Village, ANCHOR_CLUSTER_MIN_VILLAGES};
use khetraah_domain::delegation::DelegationGrant;
use khetraah_domain::economics::{OrderFeeTransparency, UnitEconomicsEvent};
use khetraah_domain::prequalification::ProviderSupplyWindow;
use khetraah_domain::subscription::FpoSubscription;
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::{Arc, RwLock};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum StorageError {
    #[error("resource not found: {0}")]
    NotFound(String),
    #[error("storage lock poisoned")]
    LockPoisoned,
}

#[derive(Debug, Default)]
struct StoreState {
    zones: BTreeMap<Uuid, ServiceZone>,
    supply_windows: Vec<ProviderSupplyWindow>,
    subscriptions: BTreeMap<Uuid, FpoSubscription>,
    delegations: BTreeMap<Uuid, DelegationGrant>,
    pending_outbox_events: VecDeque<UnitEconomicsEvent>,
    committed_economics_events: Vec<UnitEconomicsEvent>,
    g5_reports: BTreeMap<(Uuid, String), G5GateReadinessReport>,
}

/// Thread-safe repository mirroring the PostgreSQL schema and transactional outbox semantics.
#[derive(Debug, Clone, Default)]
pub struct InMemoryRepository {
    state: Arc<RwLock<StoreState>>,
}

impl InMemoryRepository {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn upsert_zone(&self, zone: ServiceZone) -> Result<ServiceZone, StorageError> {
        let mut guard = self.state.write().map_err(|_| StorageError::LockPoisoned)?;
        guard.zones.insert(zone.zone_id, zone.clone());
        Ok(zone)
    }

    pub fn get_zone(&self, zone_id: Uuid) -> Result<ServiceZone, StorageError> {
        let guard = self.state.read().map_err(|_| StorageError::LockPoisoned)?;
        guard
            .zones
            .get(&zone_id)
            .cloned()
            .ok_or_else(|| StorageError::NotFound(format!("service_zone {zone_id}")))
    }

    pub fn list_zones(&self) -> Result<Vec<ServiceZone>, StorageError> {
        let guard = self.state.read().map_err(|_| StorageError::LockPoisoned)?;
        Ok(guard.zones.values().cloned().collect())
    }

    pub fn add_supply_window(
        &self,
        window: ProviderSupplyWindow,
    ) -> Result<ProviderSupplyWindow, StorageError> {
        let mut guard = self.state.write().map_err(|_| StorageError::LockPoisoned)?;
        guard.supply_windows.push(window.clone());
        Ok(window)
    }

    pub fn list_supply_windows(&self) -> Result<Vec<ProviderSupplyWindow>, StorageError> {
        let guard = self.state.read().map_err(|_| StorageError::LockPoisoned)?;
        Ok(guard.supply_windows.clone())
    }

    pub fn upsert_subscription(
        &self,
        subscription: FpoSubscription,
    ) -> Result<FpoSubscription, StorageError> {
        let mut guard = self.state.write().map_err(|_| StorageError::LockPoisoned)?;
        guard
            .subscriptions
            .insert(subscription.subscription_id, subscription.clone());
        Ok(subscription)
    }

    pub fn get_subscription(&self, subscription_id: Uuid) -> Result<FpoSubscription, StorageError> {
        let guard = self.state.read().map_err(|_| StorageError::LockPoisoned)?;
        guard
            .subscriptions
            .get(&subscription_id)
            .cloned()
            .ok_or_else(|| StorageError::NotFound(format!("fpo_subscription {subscription_id}")))
    }

    pub fn list_subscriptions_for_zone(
        &self,
        zone_id: Uuid,
    ) -> Result<Vec<FpoSubscription>, StorageError> {
        let guard = self.state.read().map_err(|_| StorageError::LockPoisoned)?;
        Ok(guard
            .subscriptions
            .values()
            .filter(|s| s.zone_id == zone_id)
            .cloned()
            .collect())
    }

    pub fn upsert_delegation(
        &self,
        grant: DelegationGrant,
    ) -> Result<DelegationGrant, StorageError> {
        let mut guard = self.state.write().map_err(|_| StorageError::LockPoisoned)?;
        guard
            .delegations
            .insert(grant.coordinator_id, grant.clone());
        Ok(grant)
    }

    pub fn get_delegation_for_coordinator(
        &self,
        coordinator_id: Uuid,
    ) -> Result<Option<DelegationGrant>, StorageError> {
        let guard = self.state.read().map_err(|_| StorageError::LockPoisoned)?;
        Ok(guard.delegations.get(&coordinator_id).cloned())
    }

    /// Appends a unit-economics telemetry event to the durable outbox for `crates/worker`.
    pub fn enqueue_economics_event(&self, event: UnitEconomicsEvent) -> Result<(), StorageError> {
        let mut guard = self.state.write().map_err(|_| StorageError::LockPoisoned)?;
        guard.pending_outbox_events.push_back(event);
        Ok(())
    }

    /// Atomically drains pending outbox events and commits them to the economics ledger.
    pub fn drain_and_commit_outbox(&self) -> Result<Vec<UnitEconomicsEvent>, StorageError> {
        let mut guard = self.state.write().map_err(|_| StorageError::LockPoisoned)?;
        let mut drained = Vec::with_capacity(guard.pending_outbox_events.len());
        while let Some(ev) = guard.pending_outbox_events.pop_front() {
            guard.committed_economics_events.push(ev.clone());
            drained.push(ev);
        }
        Ok(drained)
    }

    pub fn list_economics_events_for_zone(
        &self,
        zone_id: Uuid,
        season_code: &str,
    ) -> Result<Vec<UnitEconomicsEvent>, StorageError> {
        let guard = self.state.read().map_err(|_| StorageError::LockPoisoned)?;
        Ok(guard
            .committed_economics_events
            .iter()
            .filter(|e| e.zone_id == zone_id && e.season_code == season_code)
            .cloned()
            .collect())
    }

    pub fn save_g5_report(&self, report: G5GateReadinessReport) -> Result<(), StorageError> {
        let mut guard = self.state.write().map_err(|_| StorageError::LockPoisoned)?;
        guard
            .g5_reports
            .insert((report.cluster_id, report.season_code.clone()), report);
        Ok(())
    }

    pub fn get_g5_report(
        &self,
        zone_id: Uuid,
        season_code: &str,
    ) -> Result<Option<G5GateReadinessReport>, StorageError> {
        let guard = self.state.read().map_err(|_| StorageError::LockPoisoned)?;
        Ok(guard
            .g5_reports
            .get(&(zone_id, season_code.to_string()))
            .cloned())
    }

    /// Seeds two synthetic non-production demonstration clusters for local testing & OPS-07 verification:
    /// 1. `KHED-BASELINE-3V`: PRD 13.2 baseline 3-village cluster (-INR 10,820 seasonal loss -> G5 BLOCKED)
    /// 2. `KHED-ANCHOR-6V`: High-density 6-village contiguous anchor cluster with signed FPO subscription
    ///    and deterministic pre-qualification (+INR 12,740 seasonal net margin -> G5 READY)
    pub fn seed_sandbox_demo(&self, now: DateTime<Utc>) -> Result<(Uuid, Uuid), StorageError> {
        let season = "RABI-2026".to_string();

        // 1. Baseline 3-village sparse cluster (PRD Section 13.2)
        let baseline_zone = build_zone(
            "KHED-BASELINE-3V",
            "Khed South Baseline (3 Villages - Sparse)",
            "Khed Pilot FPO",
            &["KHED-S01", "KHED-S02", "KHED-S03"],
            3,
            2_000_000,
        );
        let baseline_id = baseline_zone.zone_id;
        self.upsert_zone(baseline_zone)?;

        for i in 0..252 {
            let cat = if i % 2 == 0 {
                ServiceCategory::Machinery
            } else {
                ServiceCategory::Labour
            };
            self.enqueue_economics_event(completed_event(baseline_id, &season, cat, now))?;
        }
        for _ in 0..108 {
            self.enqueue_economics_event(failed_eligible_event(
                baseline_id,
                &season,
                ServiceCategory::Machinery,
                now,
            ))?;
        }

        // 2. High-density 6-village anchor cluster with signed FPO subscription + pre-qualification
        let anchor_zone = build_zone(
            "KHED-ANCHOR-6V",
            "Khed North High-Density Anchor (6 Contiguous Villages)",
            "Khed Sahyadri FPO",
            &[
                "KHED-N01", "KHED-N02", "KHED-N03", "KHED-N04", "KHED-N05", "KHED-N06",
            ],
            ANCHOR_CLUSTER_MIN_VILLAGES,
            2_000_000,
        );
        let anchor_id = anchor_zone.zone_id;
        let anchor_fpo_org = anchor_zone.roster.fpo_org_id;
        let anchor_fpo_name = anchor_zone.roster.fpo_name.clone();
        let anchor_coord = anchor_zone.roster.lead_coordinator_id;
        self.upsert_zone(anchor_zone)?;

        // Verified provider supply for anchor cluster
        self.add_supply_window(ProviderSupplyWindow {
            supply_window_id: Uuid::new_v4(),
            provider_id: Uuid::new_v4(),
            zone_id: anchor_id,
            service_category: ServiceCategory::Machinery,
            available_start: now - Duration::days(1),
            available_end: now + Duration::days(30),
            verified: true,
            verification_expires_at: now + Duration::days(90),
            exclusivity_lock_in: false,
            active: true,
        })?;
        self.add_supply_window(ProviderSupplyWindow {
            supply_window_id: Uuid::new_v4(),
            provider_id: Uuid::new_v4(),
            zone_id: anchor_id,
            service_category: ServiceCategory::Labour,
            available_start: now - Duration::days(1),
            available_end: now + Duration::days(30),
            verified: true,
            verification_expires_at: now + Duration::days(90),
            exclusivity_lock_in: false,
            active: true,
        })?;

        // Signed written FPO operational subscription covering 60% of fixed overhead (INR 12,000 / 20,000)
        let mut sub = FpoSubscription::new_pilot(
            anchor_id,
            anchor_fpo_org,
            anchor_fpo_name,
            season.clone(),
            "ANCHOR_CLUSTER_OPS_PRO".into(),
            1_200_000,
            now - Duration::days(14),
        )
        .expect("valid pilot");
        sub.sign_written_contract(
            "CONTRACT-FPO-SAHYADRI-RABI-2026".into(),
            SubscriptionBillingStatus::Paid,
            now - Duration::days(7),
        )
        .expect("valid sign");
        self.upsert_subscription(sub)?;

        // ID-02 scoped delegation for anchor FPO coordinator
        self.upsert_delegation(DelegationGrant {
            grant_id: Uuid::new_v4(),
            coordinator_id: anchor_coord,
            zone_id: anchor_id,
            assigned_task_ids: BTreeSet::new(),
            expires_at: now + Duration::days(60),
            revoked_at: None,
        })?;

        for i in 0..500 {
            let cat = if i % 2 == 0 {
                ServiceCategory::Machinery
            } else {
                ServiceCategory::Labour
            };
            self.enqueue_economics_event(completed_event(anchor_id, &season, cat, now))?;
        }
        for _ in 0..20 {
            self.enqueue_economics_event(failed_eligible_event(
                anchor_id,
                &season,
                ServiceCategory::Machinery,
                now,
            ))?;
        }
        for _ in 0..180 {
            self.enqueue_economics_event(UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                zone_id: anchor_id,
                season_code: season.clone(),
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
            })?;
        }

        Ok((baseline_id, anchor_id))
    }
}

fn build_zone(
    code: &str,
    name: &str,
    fpo_name: &str,
    village_codes: &[&str],
    min_contiguous: usize,
    fixed_overhead_paise: i64,
) -> ServiceZone {
    let lead = Uuid::new_v4();
    let villages: Vec<Village> = village_codes
        .iter()
        .map(|vc| Village {
            village_id: Uuid::new_v4(),
            canonical_code: (*vc).to_string(),
            name: format!("Village {vc}"),
            taluka: "Khed".into(),
            district: "Pune".into(),
            state: "Maharashtra".into(),
            dataset_version: "lgd-2026.1".into(),
        })
        .collect();
    let adjacencies: Vec<(String, String)> = village_codes
        .windows(2)
        .map(|w| (w[0].to_string(), w[1].to_string()))
        .collect();

    ServiceZone {
        zone_id: Uuid::new_v4(),
        cluster_code: code.to_string(),
        name: name.to_string(),
        roster: FpoRoster {
            roster_id: Uuid::new_v4(),
            fpo_org_id: Uuid::new_v4(),
            fpo_name: fpo_name.to_string(),
            lead_coordinator_id: lead,
            coordinator_ids: vec![lead],
            operating_hours_tz: "Asia/Kolkata".into(),
            active: true,
        },
        villages,
        adjacencies,
        active_categories: [ServiceCategory::Machinery, ServiceCategory::Labour]
            .into_iter()
            .collect(),
        fixed_seasonal_overhead_paise: fixed_overhead_paise,
        active: true,
        min_contiguous_villages: min_contiguous,
    }
}

fn completed_event(
    zone_id: Uuid,
    season_code: &str,
    category: ServiceCategory,
    now: DateTime<Utc>,
) -> UnitEconomicsEvent {
    UnitEconomicsEvent {
        event_id: Uuid::new_v4(),
        zone_id,
        season_code: season_code.to_string(),
        service_category: category,
        request_id: Uuid::new_v4(),
        outcome_kind: EconomicsOutcomeKind::CompletedOrder,
        ineligible_or_excluded_reason: None,
        completed_gmv_paise: 220_000,
        disbursed_lender_credit_paise: 0,
        provider_fee_revenue_paise: 8_800,
        fee_transparency: OrderFeeTransparency {
            provider_contract_ref: Some("PROV-CONTRACT-KHED-01".into()),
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
    }
}

fn failed_eligible_event(
    zone_id: Uuid,
    season_code: &str,
    category: ServiceCategory,
    now: DateTime<Utc>,
) -> UnitEconomicsEvent {
    UnitEconomicsEvent {
        event_id: Uuid::new_v4(),
        zone_id,
        season_code: season_code.to_string(),
        service_category: category,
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
    }
}
