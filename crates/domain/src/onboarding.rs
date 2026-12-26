use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

/// Verification lifecycle per PRD Section 12.1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum VerificationStatus {
    Applied,
    EvidencePending,
    Verified,
    Suspended,
    Expired,
    Rejected,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CrewLead {
    pub id: String,
    pub display_name: String,
    pub village_cluster: String,
    pub skills: Vec<String>,
    pub adult_worker_capacity: u32,
    pub daily_wage_paise: i64,
    pub transport_fee_paise: i64,
    pub service_fee_paise: i64,
    pub contract_ref: String,
    pub status: VerificationStatus,
    pub verified_until: DateTime<Utc>,
}

impl CrewLead {
    pub fn is_eligible(&self, now: DateTime<Utc>) -> bool {
        self.status == VerificationStatus::Verified && self.verified_until > now
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineryProvider {
    pub id: String,
    pub display_name: String,
    pub asset_id: String,
    pub operations: Vec<String>,
    pub village_cluster: String,
    pub hourly_rate_paise: i64,
    pub transport_fee_paise: i64,
    pub service_fee_paise: i64,
    pub travel_buffer_minutes: i64,
    pub contract_ref: String,
    pub status: VerificationStatus,
    pub verified_until: DateTime<Utc>,
}

impl MachineryProvider {
    pub fn is_eligible(&self, now: DateTime<Utc>) -> bool {
        self.status == VerificationStatus::Verified && self.verified_until > now
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QualifiedAgronomist {
    pub id: String,
    pub display_name: String,
    pub qualification: String,
    pub registration_ref: String,
    pub languages: Vec<String>,
    pub village_cluster: String,
    pub status: VerificationStatus,
    pub verified_until: DateTime<Utc>,
}

impl QualifiedAgronomist {
    pub fn is_eligible(&self, now: DateTime<Utc>) -> bool {
        self.status == VerificationStatus::Verified && self.verified_until > now
    }
}

/// Gate G1/G2 readiness summary (PRD:L65-L66):
/// - >= 3 verified local crew leads
/// - >= 3 verified machinery providers
/// - >= 1 qualified agronomist
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PilotSupplyReadiness {
    pub cluster_id: String,
    pub verified_crew_leads: usize,
    pub required_crew_leads: usize,
    pub verified_machinery_providers: usize,
    pub required_machinery_providers: usize,
    pub verified_agronomists: usize,
    pub required_agronomists: usize,
    pub gate_g1_g2_satisfied: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SupplyRegistry {
    pub cluster_id: String,
    pub crew_leads: Vec<CrewLead>,
    pub machinery_providers: Vec<MachineryProvider>,
    pub agronomists: Vec<QualifiedAgronomist>,
}

impl SupplyRegistry {
    pub const MIN_CREW_LEADS: usize = 3;
    pub const MIN_MACHINERY_PROVIDERS: usize = 3;
    pub const MIN_AGRONOMISTS: usize = 1;

    /// Bootstraps the initial Khed pilot cluster with locally contracted supply
    /// meeting Gate G1 (3 crew leads, 3 machinery providers) and Gate G2 (1 qualified agronomist).
    /// Zero external FARMS/SATHI/WDRA directory scraping is used.
    pub fn khed_pilot_local_supply(now: DateTime<Utc>) -> Self {
        let valid_until = now + Duration::days(180);
        Self {
            cluster_id: "khed-pune-mh-pilot-01".to_string(),
            crew_leads: vec![
                CrewLead {
                    id: "crew_khed_01".to_string(),
                    display_name: "Rajgurunagar Krishi Shramik Gat".to_string(),
                    village_cluster: "Khed-East".to_string(),
                    skills: vec![
                        "MANUAL_CLEANUP".to_string(),
                        "WEEDING".to_string(),
                        "HARVEST".to_string(),
                    ],
                    adult_worker_capacity: 6,
                    daily_wage_paise: 50_000,
                    transport_fee_paise: 20_000,
                    service_fee_paise: 4_000,
                    contract_ref: "FPO-KHED-LAB-2026-001".to_string(),
                    status: VerificationStatus::Verified,
                    verified_until: valid_until,
                },
                CrewLead {
                    id: "crew_khed_02".to_string(),
                    display_name: "Chakan Shetkari Mazdoor Sangh".to_string(),
                    village_cluster: "Khed-North".to_string(),
                    skills: vec![
                        "MANUAL_CLEANUP".to_string(),
                        "PLANTING".to_string(),
                        "WEEDING".to_string(),
                    ],
                    adult_worker_capacity: 8,
                    daily_wage_paise: 52_000,
                    transport_fee_paise: 22_000,
                    service_fee_paise: 4_000,
                    contract_ref: "FPO-KHED-LAB-2026-002".to_string(),
                    status: VerificationStatus::Verified,
                    verified_until: valid_until,
                },
                CrewLead {
                    id: "crew_khed_03".to_string(),
                    display_name: "Pabal Mahila Krishi Gat".to_string(),
                    village_cluster: "Khed-South".to_string(),
                    skills: vec![
                        "WEEDING".to_string(),
                        "MANUAL_CLEANUP".to_string(),
                        "SORTING".to_string(),
                    ],
                    adult_worker_capacity: 5,
                    daily_wage_paise: 48_000,
                    transport_fee_paise: 18_000,
                    service_fee_paise: 4_000,
                    contract_ref: "FPO-KHED-LAB-2026-003".to_string(),
                    status: VerificationStatus::Verified,
                    verified_until: valid_until,
                },
            ],
            machinery_providers: vec![
                MachineryProvider {
                    id: "machine_khed_01".to_string(),
                    display_name: "Sahyadri Local CHC (Khed)".to_string(),
                    asset_id: "asset_rotavator_01".to_string(),
                    operations: vec!["ROTAVATOR".to_string(), "PLOUGHING".to_string()],
                    village_cluster: "Khed-East".to_string(),
                    hourly_rate_paise: 102_500,
                    transport_fee_paise: 30_000,
                    service_fee_paise: 5_000,
                    travel_buffer_minutes: 30,
                    contract_ref: "FPO-KHED-MAC-2026-001".to_string(),
                    status: VerificationStatus::Verified,
                    verified_until: valid_until,
                },
                MachineryProvider {
                    id: "machine_khed_02".to_string(),
                    display_name: "Bhima Tractor & Implements".to_string(),
                    asset_id: "asset_rotavator_02".to_string(),
                    operations: vec!["ROTAVATOR".to_string(), "SEED_DRILL".to_string()],
                    village_cluster: "Khed-North".to_string(),
                    hourly_rate_paise: 117_500,
                    transport_fee_paise: 30_000,
                    service_fee_paise: 5_000,
                    travel_buffer_minutes: 30,
                    contract_ref: "FPO-KHED-MAC-2026-002".to_string(),
                    status: VerificationStatus::Verified,
                    verified_until: valid_until,
                },
                MachineryProvider {
                    id: "machine_khed_03".to_string(),
                    display_name: "Khed Gramin Yantra Kendra".to_string(),
                    asset_id: "asset_cultivator_03".to_string(),
                    operations: vec!["ROTAVATOR".to_string(), "CULTIVATOR".to_string()],
                    village_cluster: "Khed-South".to_string(),
                    hourly_rate_paise: 110_000,
                    transport_fee_paise: 25_000,
                    service_fee_paise: 5_000,
                    travel_buffer_minutes: 30,
                    contract_ref: "FPO-KHED-MAC-2026-003".to_string(),
                    status: VerificationStatus::Verified,
                    verified_until: valid_until,
                },
            ],
            agronomists: vec![QualifiedAgronomist {
                id: "agro_khed_01".to_string(),
                display_name: "Dr. Meera Kulkarni (M.Sc. Agronomy)".to_string(),
                qualification: "M.Sc. Soil Science & Agricultural Chemistry".to_string(),
                registration_ref: "FPO-KHED-AGRO-2026-001".to_string(),
                languages: vec![
                    "mr-IN".to_string(),
                    "hi-IN".to_string(),
                    "en-IN".to_string(),
                ],
                village_cluster: "Khed-All".to_string(),
                status: VerificationStatus::Verified,
                verified_until: valid_until,
            }],
        }
    }

    pub fn readiness(&self, now: DateTime<Utc>) -> PilotSupplyReadiness {
        let verified_crew_leads = self
            .crew_leads
            .iter()
            .filter(|c| c.is_eligible(now))
            .count();
        let verified_machinery_providers = self
            .machinery_providers
            .iter()
            .filter(|m| m.is_eligible(now))
            .count();
        let verified_agronomists = self
            .agronomists
            .iter()
            .filter(|a| a.is_eligible(now))
            .count();

        let gate_g1_g2_satisfied = verified_crew_leads >= Self::MIN_CREW_LEADS
            && verified_machinery_providers >= Self::MIN_MACHINERY_PROVIDERS
            && verified_agronomists >= Self::MIN_AGRONOMISTS;

        PilotSupplyReadiness {
            cluster_id: self.cluster_id.clone(),
            verified_crew_leads,
            required_crew_leads: Self::MIN_CREW_LEADS,
            verified_machinery_providers,
            required_machinery_providers: Self::MIN_MACHINERY_PROVIDERS,
            verified_agronomists,
            required_agronomists: Self::MIN_AGRONOMISTS,
            gate_g1_g2_satisfied,
        }
    }

    pub fn find_verified_crew(&self, id: &str, now: DateTime<Utc>) -> Option<&CrewLead> {
        self.crew_leads
            .iter()
            .find(|c| c.id == id && c.is_eligible(now))
    }

    pub fn find_verified_machinery(
        &self,
        id: &str,
        now: DateTime<Utc>,
    ) -> Option<&MachineryProvider> {
        self.machinery_providers
            .iter()
            .find(|m| m.id == id && m.is_eligible(now))
    }

    pub fn find_verified_agronomist(
        &self,
        id: &str,
        now: DateTime<Utc>,
    ) -> Option<&QualifiedAgronomist> {
        self.agronomists
            .iter()
            .find(|a| a.id == id && a.is_eligible(now))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn khed_pilot_supply_meets_gate_g1_and_g2_minimums() {
        let now = Utc::now();
        let registry = SupplyRegistry::khed_pilot_local_supply(now);
        let readiness = registry.readiness(now);
        assert!(readiness.gate_g1_g2_satisfied);
        assert!(readiness.verified_crew_leads >= 3);
        assert!(readiness.verified_machinery_providers >= 3);
        assert!(readiness.verified_agronomists >= 1);
    }

    #[test]
    fn expired_agronomist_fails_readiness_check() {
        let now = Utc::now();
        let mut registry = SupplyRegistry::khed_pilot_local_supply(now);
        registry.agronomists[0].verified_until = now - Duration::hours(1);
        let readiness = registry.readiness(now);
        assert!(!readiness.gate_g1_g2_satisfied);
        assert_eq!(readiness.verified_agronomists, 0);
    }
}
