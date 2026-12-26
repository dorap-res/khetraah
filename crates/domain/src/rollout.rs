use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::error::{DomainError, DomainResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ServiceCategory {
    /// Machinery rental (`Yantra`) — launched first in pilot clusters.
    Yantra,
    /// Farm labour (`Mazdoor`) — gated by feature flag until machinery economics turn positive.
    Mazdoor,
}

impl ServiceCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Yantra => "YANTRA",
            Self::Mazdoor => "MAZDOOR",
        }
    }

    pub fn parse(s: &str) -> DomainResult<Self> {
        match s {
            "YANTRA" => Ok(Self::Yantra),
            "MAZDOOR" => Ok(Self::Mazdoor),
            other => Err(DomainError::Storage(format!(
                "unknown service category '{other}'"
            ))),
        }
    }
}

/// Per-cluster rollout and safety controls.
/// - Initial rollout enables `Yantra` + `MAC-08` batching while keeping `Mazdoor` gated.
/// - `mac08_batching_enabled` acts as an instant per-cluster kill switch if delays, travel
///   costs, or cancellations harm farmers or providers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClusterFeatureFlags {
    pub cluster_id: String,
    pub yantra_enabled: bool,
    pub mazdoor_enabled: bool,
    pub mac08_batching_enabled: bool,
    pub kill_switch_reason: Option<String>,
    pub updated_by: String,
    pub updated_at: DateTime<Utc>,
}

impl ClusterFeatureFlags {
    pub fn machinery_first_default(cluster_id: impl Into<String>, now: DateTime<Utc>) -> Self {
        Self {
            cluster_id: cluster_id.into(),
            yantra_enabled: true,
            mazdoor_enabled: false,
            mac08_batching_enabled: true,
            kill_switch_reason: None,
            updated_by: "system-default".to_string(),
            updated_at: now,
        }
    }

    pub fn ensure_batching_allowed(&self) -> DomainResult<()> {
        if !self.yantra_enabled {
            return Err(DomainError::CategoryGated {
                cluster_id: self.cluster_id.clone(),
                category: ServiceCategory::Yantra.as_str().to_string(),
                reason: "Yantra machinery category is disabled for this cluster".to_string(),
            });
        }
        if !self.mac08_batching_enabled {
            return Err(DomainError::BatchingDisabledForCluster {
                cluster_id: self.cluster_id.clone(),
            });
        }
        Ok(())
    }

    pub fn ensure_category_allowed(&self, category: ServiceCategory) -> DomainResult<()> {
        match category {
            ServiceCategory::Yantra if self.yantra_enabled => Ok(()),
            ServiceCategory::Mazdoor if self.mazdoor_enabled => Ok(()),
            ServiceCategory::Yantra => Err(DomainError::CategoryGated {
                cluster_id: self.cluster_id.clone(),
                category: category.as_str().to_string(),
                reason: "Yantra is disabled for this cluster".to_string(),
            }),
            ServiceCategory::Mazdoor => Err(DomainError::CategoryGated {
                cluster_id: self.cluster_id.clone(),
                category: category.as_str().to_string(),
                reason: "Mazdoor is feature-flag gated until machinery seasonal contribution turns positive".to_string(),
            }),
        }
    }
}

/// Validates whether `Mazdoor` (labour) may be unlocked in a cluster.
/// Requirement 1 & Acceptance Criterion 4:
/// Pilot machinery clusters must achieve positive seasonal contribution toward fixed overhead
/// before enabling lower-ticket categories (`Mazdoor`) or expanding to G5.
pub fn validate_mazdoor_unlock(
    cluster_id: &str,
    machinery_seasonal_contribution_paise: i64,
) -> DomainResult<()> {
    if machinery_seasonal_contribution_paise <= 0 {
        return Err(DomainError::CategoryGated {
            cluster_id: cluster_id.to_string(),
            category: ServiceCategory::Mazdoor.as_str().to_string(),
            reason: format!(
                "machinery seasonal contribution ({machinery_seasonal_contribution_paise} paise) must be positive before enabling Mazdoor"
            ),
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_cluster_flags_enable_yantra_and_gate_mazdoor() {
        let flags = ClusterFeatureFlags::machinery_first_default("khed-pune", Utc::now());
        assert!(flags.ensure_batching_allowed().is_ok());
        assert!(flags
            .ensure_category_allowed(ServiceCategory::Yantra)
            .is_ok());
        assert!(matches!(
            flags.ensure_category_allowed(ServiceCategory::Mazdoor),
            Err(DomainError::CategoryGated { .. })
        ));
    }

    #[test]
    fn kill_switch_blocks_batching() {
        let mut flags = ClusterFeatureFlags::machinery_first_default("khed-pune", Utc::now());
        flags.mac08_batching_enabled = false;
        flags.kill_switch_reason = Some("elevated cancellations".to_string());
        assert!(matches!(
            flags.ensure_batching_allowed(),
            Err(DomainError::BatchingDisabledForCluster { .. })
        ));
    }

    #[test]
    fn mazdoor_unlock_requires_positive_machinery_contribution() {
        assert!(validate_mazdoor_unlock("khed-pune", 0).is_err());
        assert!(validate_mazdoor_unlock("khed-pune", -10_000).is_err());
        assert!(validate_mazdoor_unlock("khed-pune", 1).is_ok());
    }
}
