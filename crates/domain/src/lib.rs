//! KhetRaah v2.0 canonical domain primitives, explicit state machines, 17 domain modules,
//! and staged compliance gates.
//!
//! Invariant: AI utterances cannot become business commitments. All money is represented in
//! integer paise (INR), quantities use `NUMERIC(18,6)` exact `Decimal` arithmetic, and
//! every aggregate state transition requires explicit event enums and `expected_version`.

pub mod compliance;
pub mod compliance_types;
pub mod error;
pub mod finance;
pub mod labour;
pub mod modules;
pub mod primitives;
pub mod privacy;
pub mod problem;
pub mod states;

pub use modules::{
    case, consent, dispute, evidence, farm, identity, machinery, market, notification, payment,
    plan, policy, seed, soil, warehouse,
};
pub use primitives::{
    Currency, DomainError, EntityId, NonNegativePaise, Paise, PriceBasis, Quantity,
    RuntimeEnvironment, TimeWindow, Unit, ACRE_TO_HA_CONVERSION_VERSION,
};
pub use states::{
    BookingEvent, BookingState, FinanceEvent, FinanceReferralState, LabourAllocationState,
    MachineClaimState, OfficialReceiptState, PaymentEvent, PaymentState, PlanStatus, PlanTaskEvent,
    PlanTaskState, QuoteState, ReceiptEvent, RiskOverlay, SeedCheckState, SeedEvent, SoilEvent,
    SoilReportState, StorageIntakeEvent, StorageIntakeState, SupportCaseEvent, SupportCaseState,
    TransitionError,
};

use crate::compliance_types::{
    AuditEvent, ComplianceSnapshot, OnboardPilotFarmerRequest, OnboardPilotFarmerResponse,
    StoredArtifact, StoredArtifactKind,
};
use chrono::{DateTime, Utc};
use serde_json::json;
use uuid::Uuid;

use crate::compliance::{ComplianceRegistry, DEFAULT_PILOT_REGION};
use crate::error::DomainError as ComplianceError;
use crate::labour::LabourEngine;
use crate::privacy::PrivacyEngine;

#[derive(Debug, Clone)]
pub struct CompliancePlatform {
    pub registry: ComplianceRegistry,
    pub privacy: PrivacyEngine,
    pub labour: LabourEngine,
    pub audit_log: Vec<AuditEvent>,
}

impl CompliancePlatform {
    pub fn new_pilot_staged(now: DateTime<Utc>) -> Self {
        let registry = ComplianceRegistry::pilot_non_lending_staged(now);
        let mut privacy = PrivacyEngine::new(PrivacyEngine::default_policy(now));
        let mut labour = LabourEngine::default();

        // Seed one synthetic verified pilot crew for Khed FPO pilot exploration.
        let _ = labour.onboard_crew(
            &registry,
            crate::compliance_types::OnboardCrewRequest {
                actor_id: "fpo_ops_khed".to_string(),
                crew_name: "Khed Verified Harvest Crew A".to_string(),
                region: DEFAULT_PILOT_REGION.to_string(),
                capacity: 6,
                wage_paise: 50_000,
                statutory_min_wage_paise: 45_000,
                all_workers_adult_verified: true,
                continuous_location_surveillance: false,
                accepted_labour_terms_version: "COUNSEL-LAB-2026-01".to_string(),
            },
            now,
        );

        // Seed synthetic pilot farmer artifacts so deletion & legal hold propagation can be exercised.
        privacy.store_artifact(StoredArtifact {
            artifact_id: "media_voice_001".to_string(),
            subject_id: "farmer_pilot_001".to_string(),
            kind: StoredArtifactKind::RawMedia,
            resource_scope: "voice_recordings".to_string(),
            created_at: now,
        });
        privacy.store_artifact(StoredArtifact {
            artifact_id: "draft_plan_001".to_string(),
            subject_id: "farmer_pilot_001".to_string(),
            kind: StoredArtifactKind::UnverifiedDraft,
            resource_scope: "unverified_drafts".to_string(),
            created_at: now,
        });
        privacy.store_artifact(StoredArtifact {
            artifact_id: "transcript_001".to_string(),
            subject_id: "farmer_pilot_001".to_string(),
            kind: StoredArtifactKind::Transcript,
            resource_scope: "dispute_case_001".to_string(),
            created_at: now,
        });

        Self {
            registry,
            privacy,
            labour,
            audit_log: Vec::new(),
        }
    }

    pub fn new_empty_fail_closed(now: DateTime<Utc>) -> Self {
        Self {
            registry: ComplianceRegistry::empty_fail_closed(),
            privacy: PrivacyEngine::new(PrivacyEngine::default_policy(now)),
            labour: LabourEngine::default(),
            audit_log: Vec::new(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_audit(
        &mut self,
        now: DateTime<Utc>,
        actor_id: impl Into<String>,
        action: impl Into<String>,
        resource_type: impl Into<String>,
        resource_id: impl Into<String>,
        outcome: impl Into<String>,
        reason: impl Into<String>,
        metadata: serde_json::Value,
    ) -> AuditEvent {
        let evt = AuditEvent {
            event_id: Uuid::new_v4(),
            occurred_at: now,
            actor_id: actor_id.into(),
            action: action.into(),
            resource_type: resource_type.into(),
            resource_id: resource_id.into(),
            outcome: outcome.into(),
            reason: reason.into(),
            metadata,
        };
        self.audit_log.push(evt.clone());
        evt
    }

    pub fn onboard_pilot_farmer(
        &mut self,
        req: &OnboardPilotFarmerRequest,
        now: DateTime<Utc>,
    ) -> Result<OnboardPilotFarmerResponse, ComplianceError> {
        if self.registry.tenant.invite_only && req.invite_code.trim().is_empty() {
            return Err(ComplianceError::Validation(
                "An FPO invitation code is required for invite-only pilot onboarding.".to_string(),
            ));
        }
        if !req.dpdp_notice_acknowledged || !req.labour_terms_acknowledged {
            return Err(ComplianceError::Validation(
                "Farmer must acknowledge counsel-reviewed DPDP privacy notice and labour platform terms."
                    .to_string(),
            ));
        }

        let (dpdp_ref, labour_ref, sarvam_ref, cloud_ref) =
            self.registry.check_pilot_onboarding_readiness(now)?;

        self.record_audit(
            now,
            &req.farmer_id,
            "pilot.farmer_onboarded",
            "FARMER",
            &req.farmer_id,
            "ALLOWED",
            "All pilot DPDP, labour, Sarvam AI DPA, and India Cloud DPA signoffs active",
            json!({
                "region": req.region,
                "channel": req.channel,
                "dpdp_ref": dpdp_ref,
                "labour_ref": labour_ref,
                "sarvam_dpa_ref": sarvam_ref,
                "cloud_dpa_ref": cloud_ref
            }),
        );

        Ok(OnboardPilotFarmerResponse {
            farmer_id: req.farmer_id.clone(),
            status: "ONBOARDED_PILOT".to_string(),
            tenant_brand_name: self.registry.tenant.tenant_brand_name.clone(),
            dpdp_approval_ref: dpdp_ref,
            labour_approval_ref: labour_ref,
            sarvam_dpa_ref: sarvam_ref,
            cloud_dpa_ref: cloud_ref,
            onboarded_at: now,
        })
    }

    pub fn compliance_snapshot(&self) -> ComplianceSnapshot {
        let mut approvals: Vec<_> = self.registry.approvals.values().cloned().collect();
        approvals.sort_by_key(|a| format!("{:?}", a.gate_key));

        let mut partners: Vec<_> = self.registry.partners.values().cloned().collect();
        partners.sort_by(|a, b| a.partner_id.cmp(&b.partner_id));

        let mut feature_flags: Vec<_> = self.registry.feature_flags.values().cloned().collect();
        feature_flags.sort_by(|a, b| {
            format!("{}:{:?}:{:?}", a.key.region, a.key.category, a.key.channel).cmp(&format!(
                "{}:{:?}:{:?}",
                b.key.region, b.key.category, b.key.channel
            ))
        });

        let active_legal_holds = self
            .privacy
            .legal_holds
            .values()
            .filter(|h| h.active)
            .cloned()
            .collect();

        ComplianceSnapshot {
            tenant: self.registry.tenant.clone(),
            retention_policy: self.privacy.retention_policy.clone(),
            approvals,
            partners,
            feature_flags,
            active_legal_holds,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::compliance_types::{
        AiActionCheckRequest, AiProposedActionKind, Channel, CreateLegalHoldRequest,
        DataDeletionRequest, FinanceGateContext, GrantConsentRequest, HypotheticalEstimateRequest,
        ManualHandoffRequest, OnboardCrewRequest, ServiceCategory, TenantBrandingConfig,
        UpdateFeatureFlagRequest, UpdateRetentionPolicyRequest, WithdrawConsentRequest,
    };
    use crate::error::DomainError;
    use chrono::Duration;

    #[test]
    fn empty_registry_fails_closed_for_pilot_and_finance() {
        let now = Utc::now();
        let mut platform = CompliancePlatform::new_empty_fail_closed(now);

        let onboard = platform.onboard_pilot_farmer(
            &OnboardPilotFarmerRequest {
                farmer_id: "f1".to_string(),
                region: DEFAULT_PILOT_REGION.to_string(),
                channel: Channel::Pwa,
                invite_code: "KHED-001".to_string(),
                dpdp_notice_acknowledged: true,
                labour_terms_acknowledged: true,
            },
            now,
        );
        assert!(matches!(
            onboard,
            Err(DomainError::ComplianceGateClosed { .. })
        ));

        let fin = finance::enforce_live_finance_gate(
            &platform.registry,
            &FinanceGateContext {
                region: DEFAULT_PILOT_REGION.to_string(),
                channel: Channel::Pwa,
                partner_id: "demo_regulated_lender".to_string(),
            },
            "FIN-04",
            now,
        );
        assert!(matches!(fin, Err(DomainError::FinanceGateClosed { .. })));
    }

    #[test]
    fn india_region_alone_without_dpdp_controls_fails_closed() {
        let now = Utc::now();
        let mut platform = CompliancePlatform::new_pilot_staged(now);
        platform
            .registry
            .partners
            .get_mut(compliance::INDIA_CLOUD_PARTNER_ID)
            .unwrap()
            .dpdp_controls_validated = false;

        let res = platform.registry.check_pilot_onboarding_readiness(now);
        assert!(matches!(res, Err(DomainError::ComplianceGateClosed { .. })));
    }

    #[test]
    fn cannot_enable_finance_flag_without_rbi_counsel_and_re_contract() {
        let now = Utc::now();
        let mut platform = CompliancePlatform::new_pilot_staged(now);
        let res = platform.registry.set_feature_flag(
            UpdateFeatureFlagRequest {
                actor_id: "ops_admin".to_string(),
                region: DEFAULT_PILOT_REGION.to_string(),
                category: ServiceCategory::Finance,
                channel: Channel::Pwa,
                enabled: true,
                reason: "Attempting premature launch".to_string(),
            },
            now,
        );
        assert!(matches!(res, Err(DomainError::FinanceGateClosed { .. })));
    }

    #[test]
    fn truthful_finance_fallback_never_submits_and_rejects_credentials() {
        let now = Utc::now();
        let est = finance::calculate_hypothetical_estimate(&HypotheticalEstimateRequest {
            commodity: "WHEAT".to_string(),
            declared_value_paise: 10_000_000,
            indicative_ltv_percent: 70,
            indicative_annual_rate_bps: 1000,
            tenure_days: 180,
        })
        .unwrap();
        assert!(est.is_hypothetical);
        assert!(!est.is_live_offer);
        assert!(!est.outbound_referral_sent);
        assert_eq!(est.indicative_principal_paise, 7_000_000);

        let receipt = finance::create_manual_handoff_receipt(
            &ManualHandoffRequest {
                subject_id: "f1".to_string(),
                warehouse_receipt_ref: Some("WDRA-2026-009".to_string()),
                commodity: "WHEAT".to_string(),
                notes: Some("Will visit district bank branch".to_string()),
            },
            now,
        )
        .unwrap();
        assert_eq!(receipt.submission_status, "NOT_SUBMITTED");
        assert!(!receipt.outbound_referral_sent);
        assert!(!receipt.lender_approval_claimed);

        let bad = finance::create_manual_handoff_receipt(
            &ManualHandoffRequest {
                subject_id: "f1".to_string(),
                warehouse_receipt_ref: None,
                commodity: "WHEAT".to_string(),
                notes: Some("my otp:123456".to_string()),
            },
            now,
        );
        assert!(matches!(
            bad,
            Err(DomainError::ForbiddenCredentialField { .. })
        ));
    }

    #[test]
    fn consent_withdrawal_blocks_sharing_and_deletion_preserves_legal_holds() {
        let now = Utc::now();
        let mut platform = CompliancePlatform::new_pilot_staged(now);

        // Update retention window at runtime without redeployment
        let updated = platform
            .privacy
            .update_retention_policy(
                UpdateRetentionPolicyRequest {
                    actor_id: "ops_dpo".to_string(),
                    reason: "Counsel tightened raw audio retention".to_string(),
                    raw_media_days: 15,
                    unverified_drafts_days: 30,
                    transcripts_days: 180,
                    ai_checkpoint_ttl_hours: 12,
                    audit_and_financial_days: 2555,
                },
                now,
            )
            .unwrap();
        assert_eq!(updated.raw_media_days, 15);
        assert_eq!(updated.policy_version, 2);

        // Grant then withdraw consent
        let consent = platform
            .privacy
            .grant_consent(
                GrantConsentRequest {
                    subject_id: "farmer_pilot_001".to_string(),
                    actor_id: "farmer_pilot_001".to_string(),
                    purpose: "LABOUR_BOOKING".to_string(),
                    recipient: "crew_a".to_string(),
                    field_scope: vec!["coarse_village".to_string()],
                    policy_version: "COUNSEL-DPDP-2026-01".to_string(),
                    locale: "mr-IN".to_string(),
                    ttl_days: 30,
                },
                now,
            )
            .unwrap();

        let withdraw = platform
            .privacy
            .withdraw_consent(
                consent.consent_id,
                WithdrawConsentRequest {
                    actor_id: "farmer_pilot_001".to_string(),
                    reason: "No longer want partner sharing".to_string(),
                },
                now,
            )
            .unwrap();
        assert!(withdraw.future_sharing_blocked);
        assert!(!withdraw.external_erasure_promised);

        // Sharing must now be blocked
        let check = platform.privacy.verify_sharing_consent(
            consent.consent_id,
            "farmer_pilot_001",
            "LABOUR_BOOKING",
            now,
        );
        assert!(matches!(check, Err(DomainError::PrivacyViolation { .. })));

        // Place legal hold on dispute transcript
        platform
            .privacy
            .place_legal_hold(
                CreateLegalHoldRequest {
                    actor_id: "ops_legal".to_string(),
                    subject_id: "farmer_pilot_001".to_string(),
                    resource_scope: "dispute_case_001".to_string(),
                    legal_basis: "Active wage dispute evidence".to_string(),
                    plain_language_explanation:
                        "Transcript is preserved until your open wage dispute is resolved."
                            .to_string(),
                },
                now,
            )
            .unwrap();

        // Execute deletion propagation across object storage, index, and cache
        let report = platform.privacy.execute_deletion(&DataDeletionRequest {
            subject_id: "farmer_pilot_001".to_string(),
            actor_id: "farmer_pilot_001".to_string(),
            reason: "Farmer requested erasure".to_string(),
        });

        assert!(report
            .purged_object_storage_ids
            .contains(&"media_voice_001".to_string()));
        assert!(report
            .purged_object_storage_ids
            .contains(&"draft_plan_001".to_string()));
        assert!(report
            .purged_search_index_ids
            .contains(&"draft_plan_001".to_string()));
        assert!(report
            .purged_cache_ids
            .contains(&"media_voice_001".to_string()));
        assert!(report
            .preserved_under_legal_hold_ids
            .contains(&"transcript_001".to_string()));
        assert_eq!(report.active_legal_holds.len(), 1);
        assert!(!report.external_erasure_promised);
    }

    #[test]
    fn labour_gate_enforces_adult_wage_surveillance_and_expiry() {
        let now = Utc::now();
        let mut platform = CompliancePlatform::new_pilot_staged(now);

        // Reject under-minimum wage
        let low_wage = platform.labour.onboard_crew(
            &platform.registry,
            OnboardCrewRequest {
                actor_id: "ops".to_string(),
                crew_name: "Bad Wage Crew".to_string(),
                region: DEFAULT_PILOT_REGION.to_string(),
                capacity: 4,
                wage_paise: 30_000,
                statutory_min_wage_paise: 45_000,
                all_workers_adult_verified: true,
                continuous_location_surveillance: false,
                accepted_labour_terms_version: "COUNSEL-LAB-2026-01".to_string(),
            },
            now,
        );
        assert!(matches!(
            low_wage,
            Err(DomainError::LabourComplianceViolation { .. })
        ));

        // Reject continuous worker location surveillance
        let surveillance = platform.labour.onboard_crew(
            &platform.registry,
            OnboardCrewRequest {
                actor_id: "ops".to_string(),
                crew_name: "Tracked Crew".to_string(),
                region: DEFAULT_PILOT_REGION.to_string(),
                capacity: 4,
                wage_paise: 50_000,
                statutory_min_wage_paise: 45_000,
                all_workers_adult_verified: true,
                continuous_location_surveillance: true,
                accepted_labour_terms_version: "COUNSEL-LAB-2026-01".to_string(),
            },
            now,
        );
        assert!(matches!(
            surveillance,
            Err(DomainError::LabourComplianceViolation { .. })
        ));

        // Expired counsel signoff blocks onboarding
        let future = now + Duration::days(365);
        let expired = platform.labour.onboard_crew(
            &platform.registry,
            OnboardCrewRequest {
                actor_id: "ops".to_string(),
                crew_name: "Late Crew".to_string(),
                region: DEFAULT_PILOT_REGION.to_string(),
                capacity: 4,
                wage_paise: 50_000,
                statutory_min_wage_paise: 45_000,
                all_workers_adult_verified: true,
                continuous_location_surveillance: false,
                accepted_labour_terms_version: "COUNSEL-LAB-2026-01".to_string(),
            },
            future,
        );
        assert!(matches!(
            expired,
            Err(DomainError::ComplianceGateClosed { .. })
        ));
    }

    #[test]
    fn tenant_branding_blocks_public_khetraah_without_trademark_clearance() {
        let now = Utc::now();
        let mut platform = CompliancePlatform::new_pilot_staged(now);

        let blocked = platform.registry.update_tenant_branding(
            TenantBrandingConfig {
                tenant_brand_name: "KhetRaah Official".to_string(),
                allowed_domain: "khetraah.in".to_string(),
                invite_only: false,
                public_store_listing_enabled: true,
                trademark_clearance_approved: false,
                pilot_disclaimer: String::new(),
            },
            now,
        );
        assert!(matches!(
            blocked,
            Err(DomainError::ComplianceGateClosed { .. })
        ));
    }

    #[test]
    fn ai_policy_blocks_automated_wage_lending_access_and_external_erasure() {
        for action in [
            AiProposedActionKind::AutomatedWageDecision,
            AiProposedActionKind::AutomatedLendingDecision,
            AiProposedActionKind::AutomatedAccessDecision,
            AiProposedActionKind::PromiseExternalErasure,
        ] {
            let res = ComplianceRegistry::evaluate_ai_action_policy(&AiActionCheckRequest {
                actor_model_id: "sarvam-105b".to_string(),
                action,
                subject_id: "farmer_001".to_string(),
            });
            assert!(matches!(res, Err(DomainError::AiPolicyBlocked { .. })));
        }

        let allowed = ComplianceRegistry::evaluate_ai_action_policy(&AiActionCheckRequest {
            actor_model_id: "sarvam-105b".to_string(),
            action: AiProposedActionKind::CreateTaskDraft,
            subject_id: "farmer_001".to_string(),
        })
        .unwrap();
        assert!(allowed.allowed && allowed.proposal_only);
    }
}
