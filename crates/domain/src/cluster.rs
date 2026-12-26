//! Cluster service polygons (`villages` and `service_zones`) supporting 6 or more
//! contiguous villages under one shared FPO operations roster.

use khetraah_contracts::ServiceCategory;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use thiserror::Error;
use uuid::Uuid;

/// Minimum number of contiguous villages for an anchor high-density FPO cluster (Requirement 2).
pub const ANCHOR_CLUSTER_MIN_VILLAGES: usize = 6;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ClusterError {
    #[error("anchor cluster requires at least {required} contiguous villages, found {actual}")]
    InsufficientVillages { required: usize, actual: usize },
    #[error("cluster villages are not contiguous: {reachable} of {total} villages reachable in polygon graph")]
    NonContiguousPolygon { reachable: usize, total: usize },
    #[error("duplicate village code in cluster: {0}")]
    DuplicateVillageCode(String),
    #[error("shared FPO operations roster must be active")]
    InactiveFpoRoster,
    #[error("fixed seasonal overhead cannot be negative: {0} paise")]
    NegativeOverhead(i64),
    #[error("adjacency references unknown village code: {0}")]
    UnknownAdjacentVillage(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Village {
    pub village_id: Uuid,
    pub canonical_code: String,
    pub name: String,
    pub taluka: String,
    pub district: String,
    pub state: String,
    pub dataset_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FpoRoster {
    pub roster_id: Uuid,
    pub fpo_org_id: Uuid,
    pub fpo_name: String,
    pub lead_coordinator_id: Uuid,
    pub coordinator_ids: Vec<Uuid>,
    pub operating_hours_tz: String,
    pub active: bool,
}

/// Service zone representing a cluster polygon of villages under one shared FPO operations roster.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ServiceZone {
    pub zone_id: Uuid,
    pub cluster_code: String,
    pub name: String,
    pub roster: FpoRoster,
    pub villages: Vec<Village>,
    /// Undirected adjacency edges `(village_code_a, village_code_b)` proving contiguity.
    pub adjacencies: Vec<(String, String)>,
    pub active_categories: BTreeSet<ServiceCategory>,
    pub fixed_seasonal_overhead_paise: i64,
    pub active: bool,
    pub min_contiguous_villages: usize,
}

impl ServiceZone {
    /// Validates cluster invariants:
    /// - active shared FPO operations roster
    /// - non-negative integer paise fixed seasonal overhead
    /// - unique village codes
    /// - village count >= `min_contiguous_villages` (default 6 for high-density anchor clusters)
    /// - all villages form a single connected contiguous component
    pub fn validate(&self) -> Result<(), ClusterError> {
        if !self.roster.active {
            return Err(ClusterError::InactiveFpoRoster);
        }
        if self.fixed_seasonal_overhead_paise < 0 {
            return Err(ClusterError::NegativeOverhead(
                self.fixed_seasonal_overhead_paise,
            ));
        }
        if self.villages.len() < self.min_contiguous_villages {
            return Err(ClusterError::InsufficientVillages {
                required: self.min_contiguous_villages,
                actual: self.villages.len(),
            });
        }

        let mut village_codes = BTreeSet::new();
        for v in &self.villages {
            if !village_codes.insert(v.canonical_code.clone()) {
                return Err(ClusterError::DuplicateVillageCode(v.canonical_code.clone()));
            }
        }

        if self.villages.len() <= 1 {
            return Ok(());
        }

        let mut graph: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for code in &village_codes {
            graph.insert(code.clone(), Vec::new());
        }
        for (a, b) in &self.adjacencies {
            if !village_codes.contains(a) {
                return Err(ClusterError::UnknownAdjacentVillage(a.clone()));
            }
            if !village_codes.contains(b) {
                return Err(ClusterError::UnknownAdjacentVillage(b.clone()));
            }
            if a != b {
                graph.get_mut(a).expect("checked").push(b.clone());
                graph.get_mut(b).expect("checked").push(a.clone());
            }
        }

        // BFS from first village to verify polygon contiguity
        let start = self.villages[0].canonical_code.clone();
        let mut visited = BTreeSet::new();
        let mut queue = VecDeque::new();
        visited.insert(start.clone());
        queue.push_back(start);

        while let Some(curr) = queue.pop_front() {
            if let Some(neighbors) = graph.get(&curr) {
                for next in neighbors {
                    if visited.insert(next.clone()) {
                        queue.push_back(next.clone());
                    }
                }
            }
        }

        if visited.len() != village_codes.len() {
            return Err(ClusterError::NonContiguousPolygon {
                reachable: visited.len(),
                total: village_codes.len(),
            });
        }

        Ok(())
    }

    pub fn contains_village(&self, village_code: &str) -> bool {
        self.villages
            .iter()
            .any(|v| v.canonical_code == village_code)
    }

    pub fn supports_category(&self, category: ServiceCategory) -> bool {
        self.active_categories.contains(&category)
    }

    pub fn is_high_density_anchor(&self) -> bool {
        self.villages.len() >= ANCHOR_CLUSTER_MIN_VILLAGES && self.validate().is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_village(code: &str) -> Village {
        Village {
            village_id: Uuid::new_v4(),
            canonical_code: code.to_string(),
            name: format!("Village {code}"),
            taluka: "Khed".to_string(),
            district: "Pune".to_string(),
            state: "Maharashtra".to_string(),
            dataset_version: "lgd-2026.1".to_string(),
        }
    }

    fn sample_roster() -> FpoRoster {
        let lead = Uuid::new_v4();
        FpoRoster {
            roster_id: Uuid::new_v4(),
            fpo_org_id: Uuid::new_v4(),
            fpo_name: "Khed Sahyadri FPO".to_string(),
            lead_coordinator_id: lead,
            coordinator_ids: vec![lead, Uuid::new_v4()],
            operating_hours_tz: "Asia/Kolkata".to_string(),
            active: true,
        }
    }

    #[test]
    fn accepts_six_contiguous_villages_under_shared_fpo_roster() {
        let codes = [
            "KHED-01", "KHED-02", "KHED-03", "KHED-04", "KHED-05", "KHED-06",
        ];
        let zone = ServiceZone {
            zone_id: Uuid::new_v4(),
            cluster_code: "MH-PUNE-KHED-ANCHOR-01".to_string(),
            name: "Khed North 6-Village Anchor Cluster".to_string(),
            roster: sample_roster(),
            villages: codes.iter().map(|c| sample_village(c)).collect(),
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
        };

        assert!(zone.validate().is_ok());
        assert!(zone.is_high_density_anchor());
    }

    #[test]
    fn rejects_non_contiguous_village_polygon() {
        let codes = [
            "KHED-01", "KHED-02", "KHED-03", "KHED-04", "KHED-05", "KHED-06",
        ];
        let zone = ServiceZone {
            zone_id: Uuid::new_v4(),
            cluster_code: "MH-PUNE-KHED-SPLIT".to_string(),
            name: "Split Cluster".to_string(),
            roster: sample_roster(),
            villages: codes.iter().map(|c| sample_village(c)).collect(),
            adjacencies: vec![
                ("KHED-01".into(), "KHED-02".into()),
                ("KHED-02".into(), "KHED-03".into()),
                // KHED-04..06 disconnected from KHED-01..03
                ("KHED-04".into(), "KHED-05".into()),
                ("KHED-05".into(), "KHED-06".into()),
            ],
            active_categories: [ServiceCategory::Machinery].into_iter().collect(),
            fixed_seasonal_overhead_paise: 2_000_000,
            active: true,
            min_contiguous_villages: ANCHOR_CLUSTER_MIN_VILLAGES,
        };

        assert_eq!(
            zone.validate(),
            Err(ClusterError::NonContiguousPolygon {
                reachable: 3,
                total: 6
            })
        );
    }

    #[test]
    fn rejects_anchor_cluster_with_fewer_than_six_villages() {
        let codes = ["KHED-01", "KHED-02", "KHED-03"];
        let zone = ServiceZone {
            zone_id: Uuid::new_v4(),
            cluster_code: "MH-PUNE-KHED-SMALL".to_string(),
            name: "Sparse 3-Village Cluster".to_string(),
            roster: sample_roster(),
            villages: codes.iter().map(|c| sample_village(c)).collect(),
            adjacencies: vec![
                ("KHED-01".into(), "KHED-02".into()),
                ("KHED-02".into(), "KHED-03".into()),
            ],
            active_categories: [ServiceCategory::Machinery].into_iter().collect(),
            fixed_seasonal_overhead_paise: 2_000_000,
            active: true,
            min_contiguous_villages: ANCHOR_CLUSTER_MIN_VILLAGES,
        };

        assert_eq!(
            zone.validate(),
            Err(ClusterError::InsufficientVillages {
                required: 6,
                actual: 3
            })
        );
    }
}
