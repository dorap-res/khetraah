use crate::compliance_types::{
    AiActionCheckRequest, AiActionCheckResponse, AiProposedActionKind, ApprovalStatus, Channel,
    CounselApprovalRecord, FeatureFlagEntry, FeatureFlagKey, GateKey, PartnerApprovalRecord,
    PartnerKind, RecordApprovalRequest, ServiceCategory, TenantBrandingConfig,
    UpdateFeatureFlagRequest,
};
use chrono::{DateTime, Duration, Utc};
use std::collections::HashMap;
use uuid::Uuid;

use crate::error::DomainError;

pub const DEFAULT_PILOT_REGION: &str = "MH-PUNE-KHED";
pub const SARVAM_PARTNER_ID: &str = "sarvam_ai";
pub const INDIA_CLOUD_PARTNER_ID: &str = "india_cloud_hosting";
pub const DEMO_LENDER_PARTNER_ID: &str = "demo_regulated_lender";

#[derive(Debug, Clone)]
pub struct ComplianceRegistry {
    pub approvals: HashMap<GateKey, CounselApprovalRecord>,
    pub partners: HashMap<String, PartnerApprovalRecord>,
    pub feature_flags: HashMap<FeatureFlagKey, FeatureFlagEntry>,
    pub tenant: TenantBrandingConfig,
}

impl ComplianceRegistry {
    /// Fail-closed blank registry: every gate is closed, no approvals or DPAs recorded.
    pub fn empty_fail_closed() -> Self {
        Self {
            approvals: HashMap::new(),
            partners: HashMap::new(),
            feature_flags: HashMap::new(),
            tenant: TenantBrandingConfig {
                tenant_brand_name: "Khed FPO Pilot Desk".to_string(),
                allowed_domain: "pilot.khed-fpo.internal".to_string(),
                invite_only: true,
                public_store_listing_enabled: false,
                trademark_clearance_approved: false,
                pilot_disclaimer:
                    "Invitation-only FPO pilot environment. Public brand and app-store release remain gated pending trademark and domain clearance."
                        .to_string(),
            },
        }
    }

    /// Pre-seeded non-lending FPO pilot registry:
    /// - Pilot DPDP notices, Local Labour terms, Sarvam AI DPA, and India Cloud DPA are archived & approved.
    /// - RBI lending counsel, RBI regulated entity contract, and Trademark/Domain clearance remain PENDING (hard-closed).
    /// - Finance feature flags across all regions/channels remain hard-closed (`enabled: false`).
    pub fn pilot_non_lending_staged(now: DateTime<Utc>) -> Self {
        let mut reg = Self::empty_fail_closed();
        let valid_until = now + Duration::days(180);

        let seed_approvals = vec![
            CounselApprovalRecord {
                approval_id: Uuid::new_v4(),
                gate_key: GateKey::PilotDpdpNotices,
                status: ApprovalStatus::Approved,
                approver_name: "External Privacy Counsel".to_string(),
                approver_role: "DPDP_LEGAL_COUNSEL".to_string(),
                document_ref: "COUNSEL-DPDP-2026-01".to_string(),
                signed_at: Some(now - Duration::days(2)),
                expires_at: Some(valid_until),
                notes: Some("Pilot DPDP notices, consent scripts, and 30d/180d retention defaults approved.".to_string()),
            },
            CounselApprovalRecord {
                approval_id: Uuid::new_v4(),
                gate_key: GateKey::LocalLabourTerms,
                status: ApprovalStatus::Approved,
                approver_name: "Maharashtra Labour Counsel".to_string(),
                approver_role: "LABOUR_LEGAL_COUNSEL".to_string(),
                document_ref: "COUNSEL-LAB-2026-01".to_string(),
                signed_at: Some(now - Duration::days(2)),
                expires_at: Some(valid_until),
                notes: Some("Mazdoor platform role, adult/wage checks, anti-retaliation grievance, and no surveillance approved.".to_string()),
            },
            CounselApprovalRecord {
                approval_id: Uuid::new_v4(),
                gate_key: GateKey::RbiLendingCounsel,
                status: ApprovalStatus::Pending,
                approver_name: "Pending Banking Counsel".to_string(),
                approver_role: "RBI_LENDING_COUNSEL".to_string(),
                document_ref: "PENDING-RBI-LSP-2026".to_string(),
                signed_at: None,
                expires_at: None,
                notes: Some("Blocked pending RBI Digital Lending Directions 2025 signoff.".to_string()),
            },
            CounselApprovalRecord {
                approval_id: Uuid::new_v4(),
                gate_key: GateKey::RbiRegulatedEntityContract,
                status: ApprovalStatus::Pending,
                approver_name: "Pending Regulated Lender".to_string(),
                approver_role: "REGULATED_ENTITY".to_string(),
                document_ref: "PENDING-RE-CONTRACT".to_string(),
                signed_at: None,
                expires_at: None,
                notes: Some("No live regulated lender contract signed.".to_string()),
            },
            CounselApprovalRecord {
                approval_id: Uuid::new_v4(),
                gate_key: GateKey::TrademarkAndDomainClearance,
                status: ApprovalStatus::Pending,
                approver_name: "IP Counsel".to_string(),
                approver_role: "TRADEMARK_COUNSEL".to_string(),
                document_ref: "PENDING-TM-KHETRAAH".to_string(),
                signed_at: None,
                expires_at: None,
                notes: Some("Public KhetRaah branding and app-store listing remain disabled.".to_string()),
            },
        ];

        for a in seed_approvals {
            reg.approvals.insert(a.gate_key, a);
        }

        let seed_partners = vec![
            PartnerApprovalRecord {
                partner_id: SARVAM_PARTNER_ID.to_string(),
                partner_name: "Sarvam AI".to_string(),
                kind: PartnerKind::AiProcessor,
                status: ApprovalStatus::Approved,
                dpa_document_ref: Some("DPA-SARVAM-2026-01".to_string()),
                hosting_region: "ap-south-1".to_string(),
                dpdp_controls_validated: true,
                no_training_on_farmer_data: true,
                zero_retention_inference: true,
                signed_at: Some(now - Duration::days(1)),
                expires_at: Some(valid_until),
                revoked_reason: None,
            },
            PartnerApprovalRecord {
                partner_id: INDIA_CLOUD_PARTNER_ID.to_string(),
                partner_name: "India-Region Managed Cloud".to_string(),
                kind: PartnerKind::CloudHosting,
                status: ApprovalStatus::Approved,
                dpa_document_ref: Some("DPA-CLOUD-IN-2026-01".to_string()),
                hosting_region: "ap-south-1".to_string(),
                dpdp_controls_validated: true,
                no_training_on_farmer_data: true,
                zero_retention_inference: false,
                signed_at: Some(now - Duration::days(1)),
                expires_at: Some(valid_until),
                revoked_reason: None,
            },
            PartnerApprovalRecord {
                partner_id: DEMO_LENDER_PARTNER_ID.to_string(),
                partner_name: "Uncontracted Regulated Lender (Blocked)".to_string(),
                kind: PartnerKind::RegulatedLender,
                status: ApprovalStatus::Pending,
                dpa_document_ref: None,
                hosting_region: "ap-south-1".to_string(),
                dpdp_controls_validated: false,
                no_training_on_farmer_data: true,
                zero_retention_inference: false,
                signed_at: None,
                expires_at: None,
                revoked_reason: None,
            },
            PartnerApprovalRecord {
                partner_id: "soil_rules_mh_v1".to_string(),
                partner_name: "Maharashtra Approved Soil Rules v1".to_string(),
                kind: PartnerKind::DataSource,
                status: ApprovalStatus::Approved,
                dpa_document_ref: Some("SRC-SOIL-MH-2026-01".to_string()),
                hosting_region: "ap-south-1".to_string(),
                dpdp_controls_validated: true,
                no_training_on_farmer_data: true,
                zero_retention_inference: false,
                signed_at: Some(now - Duration::days(1)),
                expires_at: Some(valid_until),
                revoked_reason: None,
            },
        ];

        for p in seed_partners {
            reg.partners.insert(p.partner_id.clone(), p);
        }

        // Non-lending pilot flags enabled for invite-only PWA & FPO assisted channel in Khed cluster.
        // Finance flags are explicitly HARD-CLOSED across all channels.
        let initial_flags = vec![
            (
                ServiceCategory::Labour,
                Channel::Pwa,
                true,
                "Pilot non-lending launch",
            ),
            (
                ServiceCategory::Labour,
                Channel::FpoAssisted,
                true,
                "Pilot FPO assisted launch",
            ),
            (
                ServiceCategory::Machinery,
                Channel::Pwa,
                true,
                "Pilot non-lending launch",
            ),
            (
                ServiceCategory::Warehouse,
                Channel::Pwa,
                true,
                "Pilot storage intake without live lending",
            ),
            (
                ServiceCategory::Finance,
                Channel::Pwa,
                false,
                "Hard-closed pending RBI counsel & RE contract",
            ),
            (
                ServiceCategory::Finance,
                Channel::Telegram,
                false,
                "Hard-closed pending RBI counsel & RE contract",
            ),
            (
                ServiceCategory::Finance,
                Channel::Whatsapp,
                false,
                "Hard-closed pending RBI counsel & RE contract",
            ),
            (
                ServiceCategory::Finance,
                Channel::Arattai,
                false,
                "Hard-closed pending RBI counsel & RE contract",
            ),
            (
                ServiceCategory::Finance,
                Channel::FpoAssisted,
                false,
                "Hard-closed pending RBI counsel & RE contract",
            ),
        ];

        for (category, channel, enabled, reason) in initial_flags {
            let key = FeatureFlagKey {
                region: DEFAULT_PILOT_REGION.to_string(),
                category,
                channel,
            };
            reg.feature_flags.insert(
                key.clone(),
                FeatureFlagEntry {
                    key,
                    enabled,
                    updated_by: "system_bootstrap".to_string(),
                    reason: reason.to_string(),
                    updated_at: now,
                },
            );
        }

        reg
    }

    pub fn is_approval_active(
        &self,
        gate_key: GateKey,
        now: DateTime<Utc>,
    ) -> Result<&CounselApprovalRecord, DomainError> {
        let Some(rec) = self.approvals.get(&gate_key) else {
            return Err(DomainError::ComplianceGateClosed {
                gate: format!("{:?}", gate_key).to_uppercase(),
                reason: format!(
                    "Missing required written approval record for {:?}",
                    gate_key
                ),
            });
        };

        if rec.status != ApprovalStatus::Approved {
            return Err(DomainError::ComplianceGateClosed {
                gate: format!("{:?}", gate_key).to_uppercase(),
                reason: format!(
                    "Approval for {:?} is {:?}, not APPROVED",
                    gate_key, rec.status
                ),
            });
        }

        if let Some(exp) = rec.expires_at {
            if exp <= now {
                return Err(DomainError::ComplianceGateClosed {
                    gate: format!("{:?}", gate_key).to_uppercase(),
                    reason: format!("Approval for {:?} expired at {}", gate_key, exp),
                });
            }
        } else {
            return Err(DomainError::ComplianceGateClosed {
                gate: format!("{:?}", gate_key).to_uppercase(),
                reason: format!(
                    "Approval for {:?} is missing an expiration timestamp",
                    gate_key
                ),
            });
        }

        Ok(rec)
    }

    pub fn is_partner_active(
        &self,
        partner_id: &str,
        expected_kind: Option<PartnerKind>,
        now: DateTime<Utc>,
    ) -> Result<&PartnerApprovalRecord, DomainError> {
        let Some(partner) = self.partners.get(partner_id) else {
            return Err(DomainError::ComplianceGateClosed {
                gate: "PARTNER_DPA".to_string(),
                reason: format!(
                    "Partner '{}' is not registered in the approval register",
                    partner_id
                ),
            });
        };

        if let Some(kind) = expected_kind {
            if partner.kind != kind {
                return Err(DomainError::ComplianceGateClosed {
                    gate: "PARTNER_KIND".to_string(),
                    reason: format!(
                        "Partner '{}' has kind {:?}, expected {:?}",
                        partner_id, partner.kind, kind
                    ),
                });
            }
        }

        if partner.status != ApprovalStatus::Approved {
            return Err(DomainError::ComplianceGateClosed {
                gate: "PARTNER_STATUS".to_string(),
                reason: format!(
                    "Partner '{}' is {:?}{}",
                    partner_id,
                    partner.status,
                    partner
                        .revoked_reason
                        .as_ref()
                        .map(|r| format!(" ({})", r))
                        .unwrap_or_default()
                ),
            });
        }

        if partner
            .dpa_document_ref
            .as_deref()
            .unwrap_or("")
            .trim()
            .is_empty()
        {
            return Err(DomainError::ComplianceGateClosed {
                gate: "PARTNER_DPA".to_string(),
                reason: format!(
                    "Partner '{}' is missing a signed DPA document reference",
                    partner_id
                ),
            });
        }

        // Guardrail: India cloud region alone does NOT satisfy MeitY DPDP Rules 2025.
        if !partner.dpdp_controls_validated {
            return Err(DomainError::ComplianceGateClosed {
                gate: "DPDP_CONTROLS".to_string(),
                reason: format!(
                    "Partner '{}' (region {}) has not completed MeitY DPDP Rules 2025 legal basis, notices, security controls, and breach reporting validation",
                    partner_id, partner.hosting_region
                ),
            });
        }

        if partner.kind == PartnerKind::AiProcessor && !partner.no_training_on_farmer_data {
            return Err(DomainError::ComplianceGateClosed {
                gate: "AI_PRIVACY_LIMITS".to_string(),
                reason: format!(
                    "AI processor '{}' does not enforce no_training_on_farmer_data",
                    partner_id
                ),
            });
        }

        if let Some(exp) = partner.expires_at {
            if exp <= now {
                return Err(DomainError::ComplianceGateClosed {
                    gate: "PARTNER_EXPIRED".to_string(),
                    reason: format!("Partner '{}' approval expired at {}", partner_id, exp),
                });
            }
        } else {
            return Err(DomainError::ComplianceGateClosed {
                gate: "PARTNER_EXPIRED".to_string(),
                reason: format!(
                    "Partner '{}' is missing an approval expiration timestamp",
                    partner_id
                ),
            });
        }

        Ok(partner)
    }

    pub fn is_feature_enabled(
        &self,
        region: &str,
        category: ServiceCategory,
        channel: Channel,
    ) -> bool {
        let key = FeatureFlagKey {
            region: region.to_string(),
            category,
            channel,
        };
        self.feature_flags
            .get(&key)
            .map(|entry| entry.enabled)
            .unwrap_or(false)
    }

    pub fn set_feature_flag(
        &mut self,
        req: UpdateFeatureFlagRequest,
        now: DateTime<Utc>,
    ) -> Result<FeatureFlagEntry, DomainError> {
        // Hard-closed guardrail: ops cannot enable live Finance flag until RBI counsel & RE contract are active.
        if req.category == ServiceCategory::Finance && req.enabled {
            self.is_approval_active(GateKey::RbiLendingCounsel, now)
                .map_err(|e| DomainError::FinanceGateClosed {
                    reason: format!(
                        "Cannot enable live Finance flag without RBI counsel signoff: {}",
                        e
                    ),
                })?;
            self.is_approval_active(GateKey::RbiRegulatedEntityContract, now).map_err(|e| {
                DomainError::FinanceGateClosed {
                    reason: format!("Cannot enable live Finance flag without signed regulated entity contract: {}", e),
                }
            })?;
        }

        let key = FeatureFlagKey {
            region: req.region,
            category: req.category,
            channel: req.channel,
        };
        let entry = FeatureFlagEntry {
            key: key.clone(),
            enabled: req.enabled,
            updated_by: req.actor_id,
            reason: req.reason,
            updated_at: now,
        };
        self.feature_flags.insert(key, entry.clone());
        Ok(entry)
    }

    pub fn record_approval(
        &mut self,
        req: RecordApprovalRequest,
        now: DateTime<Utc>,
    ) -> CounselApprovalRecord {
        let record = CounselApprovalRecord {
            approval_id: Uuid::new_v4(),
            gate_key: req.gate_key,
            status: req.status,
            approver_name: req.approver_name,
            approver_role: req.approver_role,
            document_ref: req.document_ref,
            signed_at: if req.status == ApprovalStatus::Approved {
                Some(now)
            } else {
                None
            },
            expires_at: req.expires_at,
            notes: req.notes,
        };
        self.approvals.insert(req.gate_key, record.clone());
        if req.gate_key == GateKey::TrademarkAndDomainClearance {
            self.tenant.trademark_clearance_approved = req.status == ApprovalStatus::Approved;
        }
        record
    }

    pub fn revoke_partner(
        &mut self,
        partner_id: &str,
        reason: String,
    ) -> Result<PartnerApprovalRecord, DomainError> {
        let Some(partner) = self.partners.get_mut(partner_id) else {
            return Err(DomainError::NotFound(format!(
                "Partner '{}' not found",
                partner_id
            )));
        };
        partner.status = ApprovalStatus::Revoked;
        partner.revoked_reason = Some(reason);
        Ok(partner.clone())
    }

    /// Validates that all non-lending pilot prerequisites are archived and active before onboarding a farmer.
    pub fn check_pilot_onboarding_readiness(
        &self,
        now: DateTime<Utc>,
    ) -> Result<(String, String, String, String), DomainError> {
        let dpdp = self.is_approval_active(GateKey::PilotDpdpNotices, now)?;
        let labour = self.is_approval_active(GateKey::LocalLabourTerms, now)?;
        let sarvam =
            self.is_partner_active(SARVAM_PARTNER_ID, Some(PartnerKind::AiProcessor), now)?;
        let cloud =
            self.is_partner_active(INDIA_CLOUD_PARTNER_ID, Some(PartnerKind::CloudHosting), now)?;

        if !cloud.hosting_region.starts_with("ap-south") && !cloud.hosting_region.contains("india")
        {
            return Err(DomainError::ComplianceGateClosed {
                gate: "INDIA_CLOUD_REGION".to_string(),
                reason: format!(
                    "Cloud hosting region '{}' is not an approved India region",
                    cloud.hosting_region
                ),
            });
        }

        Ok((
            dpdp.document_ref.clone(),
            labour.document_ref.clone(),
            sarvam.dpa_document_ref.clone().unwrap_or_default(),
            cloud.dpa_document_ref.clone().unwrap_or_default(),
        ))
    }

    /// Enforces Requirement 6: public brand name "KhetRaah" or public app-store listing
    /// cannot be enabled until trademark and domain clearance is approved and unexpired.
    pub fn update_tenant_branding(
        &mut self,
        mut new_config: TenantBrandingConfig,
        now: DateTime<Utc>,
    ) -> Result<TenantBrandingConfig, DomainError> {
        let uses_public_brand = new_config
            .tenant_brand_name
            .to_lowercase()
            .contains("khetraah");
        let requests_public_release =
            !new_config.invite_only || new_config.public_store_listing_enabled || uses_public_brand;

        if requests_public_release {
            self.is_approval_active(GateKey::TrademarkAndDomainClearance, now)
                .map_err(|_| DomainError::ComplianceGateClosed {
                    gate: "TRADEMARK_AND_DOMAIN_CLEARANCE".to_string(),
                    reason: "Public KhetRaah branding, open marketing, and app-store listings are blocked until trademark and domain clearance is approved.".to_string(),
                })?;
            new_config.trademark_clearance_approved = true;
        } else {
            new_config.trademark_clearance_approved = self
                .is_approval_active(GateKey::TrademarkAndDomainClearance, now)
                .is_ok();
        }

        self.tenant = new_config.clone();
        Ok(new_config)
    }

    /// Guardrail: AI models may never make automated wage, lending, or access decisions,
    /// nor promise erasure from external third parties.
    pub fn evaluate_ai_action_policy(
        req: &AiActionCheckRequest,
    ) -> Result<AiActionCheckResponse, DomainError> {
        match req.action {
            AiProposedActionKind::AutomatedWageDecision => Err(DomainError::AiPolicyBlocked {
                reason: "AI models are prohibited from making automated wage decisions.".to_string(),
            }),
            AiProposedActionKind::AutomatedLendingDecision => Err(DomainError::AiPolicyBlocked {
                reason: "AI models are prohibited from making automated lending or underwriting decisions.".to_string(),
            }),
            AiProposedActionKind::AutomatedAccessDecision => Err(DomainError::AiPolicyBlocked {
                reason: "AI models are prohibited from making automated user or provider access decisions.".to_string(),
            }),
            AiProposedActionKind::PromiseExternalErasure => Err(DomainError::AiPolicyBlocked {
                reason: "AI models are prohibited from promising data erasure from external third parties.".to_string(),
            }),
            AiProposedActionKind::CreateTaskDraft | AiProposedActionKind::ExplainChecklist => {
                Ok(AiActionCheckResponse {
                    allowed: true,
                    proposal_only: true,
                    reason: format!(
                        "Proposal-only action {:?} by model '{}' permitted; business writes require explicit user confirmation.",
                        req.action, req.actor_model_id
                    ),
                })
            }
        }
    }
}
