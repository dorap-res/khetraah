//! ID-02 scoped delegation and OPS-07 authorization.
//! FPO coordinators view aggregated cluster metrics and assigned tasks only,
//! with NO unauthorized farmer PII/data export (PRD L330, L186).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum AuthorizationError {
    #[error("delegation grant is expired or revoked")]
    DelegationExpiredOrRevoked,
    #[error("actor is not authorized for cluster {0}")]
    CrossClusterAccessDenied(Uuid),
    #[error("task {0} is outside coordinator's delegated task scope")]
    TaskNotAssigned(Uuid),
    #[error("ID-02/OPS-07 guardrail: unauthorized farmer PII export is strictly prohibited for FPO coordinators")]
    FarmerDataExportForbidden,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ActorRole {
    FpoCoordinator,
    ProductFinanceAuditor,
    SystemAdmin,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DelegationGrant {
    pub grant_id: Uuid,
    pub coordinator_id: Uuid,
    pub zone_id: Uuid,
    pub assigned_task_ids: BTreeSet<Uuid>,
    pub expires_at: DateTime<Utc>,
    pub revoked_at: Option<DateTime<Utc>>,
}

impl DelegationGrant {
    pub fn is_active(&self, now: DateTime<Utc>) -> bool {
        self.revoked_at.is_none() && self.expires_at > now
    }
}

#[derive(Debug, Clone)]
pub struct ActorContext {
    pub actor_id: Uuid,
    pub role: ActorRole,
    pub delegation: Option<DelegationGrant>,
}

impl ActorContext {
    /// Checks whether the actor can view aggregated OPS-07 cluster metrics and subscription status.
    pub fn authorize_cluster_dashboard(
        &self,
        zone_id: Uuid,
        now: DateTime<Utc>,
    ) -> Result<(), AuthorizationError> {
        match self.role {
            ActorRole::ProductFinanceAuditor | ActorRole::SystemAdmin => Ok(()),
            ActorRole::FpoCoordinator => {
                let grant = self
                    .delegation
                    .as_ref()
                    .ok_or(AuthorizationError::DelegationExpiredOrRevoked)?;
                if !grant.is_active(now) {
                    return Err(AuthorizationError::DelegationExpiredOrRevoked);
                }
                if grant.zone_id != zone_id {
                    return Err(AuthorizationError::CrossClusterAccessDenied(zone_id));
                }
                Ok(())
            }
        }
    }

    /// Checks whether the actor can inspect a specific task's details.
    pub fn authorize_assigned_task(
        &self,
        zone_id: Uuid,
        task_id: Uuid,
        now: DateTime<Utc>,
    ) -> Result<(), AuthorizationError> {
        self.authorize_cluster_dashboard(zone_id, now)?;
        if self.role == ActorRole::FpoCoordinator {
            let grant = self
                .delegation
                .as_ref()
                .ok_or(AuthorizationError::DelegationExpiredOrRevoked)?;
            if !grant.assigned_task_ids.contains(&task_id) {
                return Err(AuthorizationError::TaskNotAssigned(task_id));
            }
        }
        Ok(())
    }

    /// Enforces OPS-07/ID-02 guardrail: FPO coordinators can NEVER bulk-export farmer PII.
    pub fn authorize_farmer_pii_export(&self) -> Result<(), AuthorizationError> {
        match self.role {
            ActorRole::FpoCoordinator => Err(AuthorizationError::FarmerDataExportForbidden),
            ActorRole::ProductFinanceAuditor => Err(AuthorizationError::FarmerDataExportForbidden),
            ActorRole::SystemAdmin => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;

    #[test]
    fn fpo_coordinator_scoped_to_own_cluster_and_assigned_tasks_no_pii_export() {
        let now = Utc::now();
        let own_zone = Uuid::new_v4();
        let other_zone = Uuid::new_v4();
        let assigned_task = Uuid::new_v4();
        let unassigned_task = Uuid::new_v4();
        let coord_id = Uuid::new_v4();

        let actor = ActorContext {
            actor_id: coord_id,
            role: ActorRole::FpoCoordinator,
            delegation: Some(DelegationGrant {
                grant_id: Uuid::new_v4(),
                coordinator_id: coord_id,
                zone_id: own_zone,
                assigned_task_ids: [assigned_task].into_iter().collect(),
                expires_at: now + Duration::days(30),
                revoked_at: None,
            }),
        };

        assert!(actor.authorize_cluster_dashboard(own_zone, now).is_ok());
        assert_eq!(
            actor.authorize_cluster_dashboard(other_zone, now),
            Err(AuthorizationError::CrossClusterAccessDenied(other_zone))
        );
        assert!(actor
            .authorize_assigned_task(own_zone, assigned_task, now)
            .is_ok());
        assert_eq!(
            actor.authorize_assigned_task(own_zone, unassigned_task, now),
            Err(AuthorizationError::TaskNotAssigned(unassigned_task))
        );
        assert_eq!(
            actor.authorize_farmer_pii_export(),
            Err(AuthorizationError::FarmerDataExportForbidden)
        );
    }
}
