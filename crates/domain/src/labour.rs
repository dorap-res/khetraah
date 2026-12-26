pub use crate::states::LabourAllocationState;

use crate::compliance_types::{
    CrewProfile, DispatchConfirmation, DispatchCrewRequest, GateKey, GrievanceRecord,
    OnboardCrewRequest, ServiceCategory, SubmitGrievanceRequest,
};
use chrono::{DateTime, Utc};
use std::collections::HashMap;
use uuid::Uuid;

use crate::compliance::ComplianceRegistry;
use crate::error::DomainError;
use crate::privacy::PrivacyEngine;

#[derive(Debug, Clone, Default)]
pub struct LabourEngine {
    pub crews: HashMap<Uuid, CrewProfile>,
    pub grievances: Vec<GrievanceRecord>,
}

impl LabourEngine {
    pub fn onboard_crew(
        &mut self,
        registry: &ComplianceRegistry,
        req: OnboardCrewRequest,
        now: DateTime<Utc>,
    ) -> Result<CrewProfile, DomainError> {
        // 1. Fail closed unless counsel-reviewed local labour terms are approved & unexpired.
        let terms_approval = registry.is_approval_active(GateKey::LocalLabourTerms, now)?;

        // 2. Adult verification (zero tolerance for child labour).
        if !req.all_workers_adult_verified {
            return Err(DomainError::LabourComplianceViolation {
                code: "ADULT_VERIFICATION_REQUIRED".to_string(),
                reason: "All crew workers must be verified adults before onboarding.".to_string(),
            });
        }

        // 3. Lawful wage check (integer paise).
        if req.statutory_min_wage_paise <= 0 || req.wage_paise < req.statutory_min_wage_paise {
            return Err(DomainError::LabourComplianceViolation {
                code: "UNLAWFUL_WAGE_BELOW_MINIMUM".to_string(),
                reason: format!(
                    "Quoted wage {} paise is below statutory minimum wage {} paise.",
                    req.wage_paise, req.statutory_min_wage_paise
                ),
            });
        }

        // 4. Prohibit continuous worker location surveillance.
        if req.continuous_location_surveillance {
            return Err(DomainError::LabourComplianceViolation {
                code: "WORKER_SURVEILLANCE_PROHIBITED".to_string(),
                reason: "Continuous worker location surveillance is prohibited; only job-level arrival confirmation is permitted.".to_string(),
            });
        }

        if req.capacity == 0 || req.crew_name.trim().is_empty() {
            return Err(DomainError::Validation(
                "crew_name and positive capacity are required".to_string(),
            ));
        }

        let profile = CrewProfile {
            crew_id: Uuid::new_v4(),
            crew_name: req.crew_name,
            region: req.region,
            capacity: req.capacity,
            wage_paise: req.wage_paise,
            statutory_min_wage_paise: req.statutory_min_wage_paise,
            all_workers_adult_verified: true,
            continuous_location_surveillance: false,
            labour_terms_version: if req.accepted_labour_terms_version.trim().is_empty() {
                terms_approval.document_ref.clone()
            } else {
                req.accepted_labour_terms_version
            },
            active: true,
            created_at: now,
        };
        self.crews.insert(profile.crew_id, profile.clone());
        Ok(profile)
    }

    pub fn dispatch_crew(
        &self,
        registry: &ComplianceRegistry,
        privacy: &PrivacyEngine,
        req: &DispatchCrewRequest,
        now: DateTime<Utc>,
    ) -> Result<DispatchConfirmation, DomainError> {
        // 1. Counsel labour terms & pilot DPDP notices must remain active.
        registry.is_approval_active(GateKey::LocalLabourTerms, now)?;
        registry.is_approval_active(GateKey::PilotDpdpNotices, now)?;

        // 2. Region/Category/Channel feature flag must be enabled.
        if !registry.is_feature_enabled(&req.region, ServiceCategory::Labour, req.channel) {
            return Err(DomainError::ComplianceGateClosed {
                gate: "LABOUR_FEATURE_FLAG".to_string(),
                reason: format!(
                    "Labour dispatch is disabled for region='{}', channel={:?}",
                    req.region, req.channel
                ),
            });
        }

        // 3. Farmer must acknowledge labour platform disclaimer and hold active consent.
        if !req.labour_disclaimer_acknowledged {
            return Err(DomainError::LabourComplianceViolation {
                code: "LABOUR_DISCLAIMER_REQUIRED".to_string(),
                reason: "Counsel-reviewed labour platform disclaimer must be acknowledged before booking.".to_string(),
            });
        }
        privacy.verify_sharing_consent(req.consent_id, &req.farmer_id, "LABOUR_BOOKING", now)?;

        // 4. Reject any continuous worker location surveillance request.
        if req.continuous_location_surveillance {
            return Err(DomainError::LabourComplianceViolation {
                code: "WORKER_SURVEILLANCE_PROHIBITED".to_string(),
                reason: "Continuous worker location surveillance is prohibited on dispatch."
                    .to_string(),
            });
        }

        let Some(crew) = self.crews.get(&req.crew_id) else {
            return Err(DomainError::NotFound(format!(
                "Crew {} not found",
                req.crew_id
            )));
        };
        if !crew.active {
            return Err(DomainError::LabourComplianceViolation {
                code: "CREW_INACTIVE".to_string(),
                reason: "Crew is not active for dispatch".to_string(),
            });
        }
        if req.workers_requested == 0 || req.workers_requested > crew.capacity {
            return Err(DomainError::Validation(format!(
                "Requested {} workers exceeds crew capacity {}",
                req.workers_requested, crew.capacity
            )));
        }

        let total_wage_paise = crew.wage_paise * (req.workers_requested as i64);

        Ok(DispatchConfirmation {
            dispatch_id: Uuid::new_v4(),
            crew_id: crew.crew_id,
            farmer_id: req.farmer_id.clone(),
            workers_allocated: req.workers_requested,
            wage_paise_per_worker: crew.wage_paise,
            total_wage_paise,
            surveillance_policy: "NO_CONTINUOUS_LOCATION_SURVEILLANCE".to_string(),
            status: "AWAITING_PROVIDER_ACCEPTANCE".to_string(),
            created_at: now,
        })
    }

    pub fn submit_grievance(
        &mut self,
        req: SubmitGrievanceRequest,
        now: DateTime<Utc>,
    ) -> Result<GrievanceRecord, DomainError> {
        if req.summary.trim().is_empty() {
            return Err(DomainError::Validation(
                "Grievance summary cannot be empty".to_string(),
            ));
        }
        let record = GrievanceRecord {
            grievance_id: Uuid::new_v4(),
            reporter_id: req.reporter_id,
            reporter_role: req.reporter_role,
            crew_id: req.crew_id,
            summary: req.summary,
            anti_retaliation_protected: true,
            retaliation_shield_notice:
                "Protected under non-retaliation policy: submitting a worker or service grievance cannot reduce dispatch eligibility or visibility."
                    .to_string(),
            status: "OPEN".to_string(),
            created_at: now,
        };
        self.grievances.push(record.clone());
        Ok(record)
    }
}
