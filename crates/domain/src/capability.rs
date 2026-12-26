use chrono::{DateTime, Utc};
use khetraah_contracts::{
    ApprovalRecord, CapabilityTarget, ChannelCapabilityConfig, ChannelId, ClusterCapabilities,
    ConnectorCapability, ConnectorId, ConnectorMode, PromotionRequest, SignOff,
};
use std::collections::BTreeMap;
use std::path::Path;
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum CapabilityError {
    #[error("unknown cluster: {0}")]
    UnknownCluster(String),
    #[error("missing written approval record required for PRODUCTION promotion of {target}")]
    MissingApprovalRecord { target: String },
    #[error("approval_reference must be non-empty for PRODUCTION promotion of {target}")]
    EmptyApprovalReference { target: String },
    #[error("compliance sign-off approver_id and reason are required for {target}")]
    InvalidComplianceSignOff { target: String },
    #[error("engineering sign-off approver_id and reason are required for {target}")]
    InvalidEngineeringSignOff { target: String },
    #[error("dual sign-off violation for {target}: compliance and engineering approvers must be distinct (got '{approver}')")]
    DualSignOffSameActor { target: String, approver: String },
    #[error(
        "contract test suite must pass with a valid run ID before promoting {target} to {mode}"
    )]
    ContractTestsNotPassed { target: String, mode: ConnectorMode },
    #[error("channel {channel} requires at least one allowed region before PRODUCTION activation")]
    MissingAllowedRegions { channel: ChannelId },
    #[error("WhatsApp requires written AI primary-use eligibility and template approval before PRODUCTION activation")]
    WhatsAppPolicyGateClosed,
    #[error("Arattai requires verified 48-hour service-window policy and template approval before PRODUCTION activation")]
    ArattaiPolicyGateClosed,
    #[error("config I/O or parse error: {0}")]
    ConfigError(String),
}

/// Tracks connector and channel capability flags per service cluster.
#[derive(Debug, Clone)]
pub struct CapabilityRegistry {
    clusters: BTreeMap<String, ClusterCapabilities>,
}

impl CapabilityRegistry {
    /// Builds the day-one pilot cluster registry with all 8 connectors in `MANUAL_FALLBACK`,
    /// PWA and Telegram active in `PRODUCTION`, and WhatsApp & Arattai gated in `MANUAL_FALLBACK`.
    pub fn day_one_default(
        cluster_id: impl Into<String>,
        region: impl Into<String>,
        now: DateTime<Utc>,
    ) -> Self {
        let cluster_id = cluster_id.into();
        let region = region.into();

        let mut connectors = BTreeMap::new();
        for conn in ConnectorId::ALL {
            connectors.insert(
                conn,
                ConnectorCapability {
                    mode: ConnectorMode::ManualFallback,
                    approval: None,
                    fallback_reason: default_fallback_reason(conn).to_string(),
                },
            );
        }

        let mut channels = BTreeMap::new();
        channels.insert(
            ChannelId::Pwa,
            ChannelCapabilityConfig {
                mode: ConnectorMode::Production,
                allowed_regions: vec![region.clone()],
                allowed_accounts: vec!["*".to_string()],
                service_window_hours: None,
                ai_primary_use_eligibility_approved: true,
                templates_approved: true,
                service_window_policy_verified: true,
                approval: Some(ApprovalRecord {
                    approval_reference: "FIRST-PARTY-PWA-DAY1".to_string(),
                    compliance_signoff: SignOff {
                        approver_id: "compliance-lead".to_string(),
                        signed_at: now,
                        reason: "First-party canonical PWA approved for pilot.".to_string(),
                    },
                    engineering_signoff: SignOff {
                        approver_id: "eng-lead".to_string(),
                        signed_at: now,
                        reason: "PWA channel adapter verified.".to_string(),
                    },
                    contract_tests_passed: true,
                    contract_test_run_id: "pwa-baseline-001".to_string(),
                }),
            },
        );
        channels.insert(
            ChannelId::Telegram,
            ChannelCapabilityConfig {
                mode: ConnectorMode::Production,
                allowed_regions: vec![region.clone()],
                allowed_accounts: vec!["*".to_string()],
                service_window_hours: None,
                ai_primary_use_eligibility_approved: true,
                templates_approved: true,
                service_window_policy_verified: true,
                approval: Some(ApprovalRecord {
                    approval_reference: "TELEGRAM-BOT-API-PILOT-001".to_string(),
                    compliance_signoff: SignOff {
                        approver_id: "compliance-lead".to_string(),
                        signed_at: now,
                        reason: "Telegram Bot API approved with explicit account linking."
                            .to_string(),
                    },
                    engineering_signoff: SignOff {
                        approver_id: "eng-lead".to_string(),
                        signed_at: now,
                        reason: "TelegramChannelAdapter contract suite verified.".to_string(),
                    },
                    contract_tests_passed: true,
                    contract_test_run_id: "telegram-baseline-001".to_string(),
                }),
            },
        );
        channels.insert(
            ChannelId::WhatsApp,
            ChannelCapabilityConfig {
                mode: ConnectorMode::ManualFallback,
                allowed_regions: vec![],
                allowed_accounts: vec![],
                service_window_hours: Some(24),
                ai_primary_use_eligibility_approved: false,
                templates_approved: false,
                service_window_policy_verified: false,
                approval: None,
            },
        );
        channels.insert(
            ChannelId::Arattai,
            ChannelCapabilityConfig {
                mode: ConnectorMode::ManualFallback,
                allowed_regions: vec![],
                allowed_accounts: vec![],
                service_window_hours: Some(48),
                ai_primary_use_eligibility_approved: false,
                templates_approved: false,
                service_window_policy_verified: false,
                approval: None,
            },
        );

        let mut clusters = BTreeMap::new();
        clusters.insert(
            cluster_id.clone(),
            ClusterCapabilities {
                cluster_id,
                region,
                updated_at: now,
                connectors,
                channels,
            },
        );
        Self { clusters }
    }

    /// Loads a cluster capability JSON file and validates that any `PRODUCTION` entry
    /// satisfies dual sign-off and policy gates (fail-closed on tampered/unapproved config).
    pub fn from_json_file(path: &Path) -> Result<Self, CapabilityError> {
        let raw = std::fs::read_to_string(path)
            .map_err(|e| CapabilityError::ConfigError(format!("read {}: {e}", path.display())))?;
        Self::from_json_str(&raw)
    }

    pub fn from_json_str(raw: &str) -> Result<Self, CapabilityError> {
        let cluster: ClusterCapabilities = serde_json::from_str(raw)
            .map_err(|e| CapabilityError::ConfigError(format!("parse json: {e}")))?;

        // Validate every entry fail-closed on load so config files cannot bypass approvals.
        for (&conn, cap) in &cluster.connectors {
            if cap.mode == ConnectorMode::Production {
                validate_approval(&conn.to_string(), cap.approval.as_ref())?;
            }
        }
        for (&chan, cap) in &cluster.channels {
            if cap.mode == ConnectorMode::Production {
                validate_approval(&chan.to_string(), cap.approval.as_ref())?;
                validate_channel_gates(chan, cap)?;
            }
        }

        let mut clusters = BTreeMap::new();
        clusters.insert(cluster.cluster_id.clone(), cluster);
        Ok(Self { clusters })
    }

    pub fn get_cluster(&self, cluster_id: &str) -> Result<&ClusterCapabilities, CapabilityError> {
        self.clusters
            .get(cluster_id)
            .ok_or_else(|| CapabilityError::UnknownCluster(cluster_id.to_string()))
    }

    pub fn list_clusters(&self) -> Vec<&ClusterCapabilities> {
        self.clusters.values().collect()
    }

    pub fn connector_mode(&self, cluster_id: &str, connector: ConnectorId) -> ConnectorMode {
        self.clusters
            .get(cluster_id)
            .and_then(|c| c.connectors.get(&connector))
            .map(|cap| cap.mode)
            .unwrap_or(ConnectorMode::ManualFallback)
    }

    pub fn channel_config(
        &self,
        cluster_id: &str,
        channel: ChannelId,
    ) -> Option<&ChannelCapabilityConfig> {
        self.clusters
            .get(cluster_id)
            .and_then(|c| c.channels.get(&channel))
    }

    /// Promotes or demotes a connector or channel mode for a cluster.
    /// Moving to `PRODUCTION` enforces full dual sign-off (compliance + engineering),
    /// written approval reference, passing contract tests, and channel-specific policy gates.
    pub fn apply_promotion(
        &mut self,
        req: PromotionRequest,
        now: DateTime<Utc>,
    ) -> Result<ClusterCapabilities, CapabilityError> {
        let cluster = self
            .clusters
            .get_mut(&req.cluster_id)
            .ok_or_else(|| CapabilityError::UnknownCluster(req.cluster_id.clone()))?;

        let target_name = match &req.target {
            CapabilityTarget::Connector { connector } => connector.to_string(),
            CapabilityTarget::Channel { channel } => channel.to_string(),
        };

        match req.target_mode {
            ConnectorMode::Production => {
                validate_approval(&target_name, req.approval.as_ref())?;
            }
            ConnectorMode::CertifiedSandbox => {
                let passed = req
                    .approval
                    .as_ref()
                    .map(|a| a.contract_tests_passed && !a.contract_test_run_id.trim().is_empty())
                    .unwrap_or(false);
                if !passed {
                    return Err(CapabilityError::ContractTestsNotPassed {
                        target: target_name,
                        mode: ConnectorMode::CertifiedSandbox,
                    });
                }
            }
            ConnectorMode::ManualFallback => {
                // Demoting to MANUAL_FALLBACK (kill-switch) is always permitted.
            }
        }

        match req.target {
            CapabilityTarget::Connector { connector } => {
                let entry =
                    cluster
                        .connectors
                        .entry(connector)
                        .or_insert_with(|| ConnectorCapability {
                            mode: ConnectorMode::ManualFallback,
                            approval: None,
                            fallback_reason: default_fallback_reason(connector).to_string(),
                        });
                entry.mode = req.target_mode;
                entry.approval = req.approval;
                if req.target_mode == ConnectorMode::ManualFallback && !req.reason.trim().is_empty()
                {
                    entry.fallback_reason = req.reason;
                }
            }
            CapabilityTarget::Channel { channel } => {
                let mut candidate =
                    cluster
                        .channels
                        .get(&channel)
                        .cloned()
                        .unwrap_or(ChannelCapabilityConfig {
                            mode: ConnectorMode::ManualFallback,
                            allowed_regions: vec![],
                            allowed_accounts: vec![],
                            service_window_hours: match channel {
                                ChannelId::WhatsApp => Some(24),
                                ChannelId::Arattai => Some(48),
                                ChannelId::Pwa | ChannelId::Telegram => None,
                            },
                            ai_primary_use_eligibility_approved: false,
                            templates_approved: false,
                            service_window_policy_verified: false,
                            approval: None,
                        });

                candidate.mode = req.target_mode;
                candidate.approval = req.approval;
                if !req.allowed_regions.is_empty() {
                    candidate.allowed_regions = req.allowed_regions;
                }
                if !req.allowed_accounts.is_empty() {
                    candidate.allowed_accounts = req.allowed_accounts;
                }
                if req.ai_primary_use_eligibility_approved {
                    candidate.ai_primary_use_eligibility_approved = true;
                }
                if req.templates_approved {
                    candidate.templates_approved = true;
                }
                if req.service_window_policy_verified {
                    candidate.service_window_policy_verified = true;
                }

                if req.target_mode == ConnectorMode::Production {
                    validate_channel_gates(channel, &candidate)?;
                }

                cluster.channels.insert(channel, candidate);
            }
        }

        cluster.updated_at = now;
        Ok(cluster.clone())
    }
}

fn validate_approval(
    target: &str,
    approval: Option<&ApprovalRecord>,
) -> Result<(), CapabilityError> {
    let approval = approval.ok_or_else(|| CapabilityError::MissingApprovalRecord {
        target: target.to_string(),
    })?;

    if approval.approval_reference.trim().is_empty() {
        return Err(CapabilityError::EmptyApprovalReference {
            target: target.to_string(),
        });
    }
    if approval.compliance_signoff.approver_id.trim().is_empty()
        || approval.compliance_signoff.reason.trim().is_empty()
    {
        return Err(CapabilityError::InvalidComplianceSignOff {
            target: target.to_string(),
        });
    }
    if approval.engineering_signoff.approver_id.trim().is_empty()
        || approval.engineering_signoff.reason.trim().is_empty()
    {
        return Err(CapabilityError::InvalidEngineeringSignOff {
            target: target.to_string(),
        });
    }
    if approval
        .compliance_signoff
        .approver_id
        .trim()
        .eq_ignore_ascii_case(approval.engineering_signoff.approver_id.trim())
    {
        return Err(CapabilityError::DualSignOffSameActor {
            target: target.to_string(),
            approver: approval.compliance_signoff.approver_id.clone(),
        });
    }
    if !approval.contract_tests_passed || approval.contract_test_run_id.trim().is_empty() {
        return Err(CapabilityError::ContractTestsNotPassed {
            target: target.to_string(),
            mode: ConnectorMode::Production,
        });
    }
    Ok(())
}

fn validate_channel_gates(
    channel: ChannelId,
    cfg: &ChannelCapabilityConfig,
) -> Result<(), CapabilityError> {
    if cfg.allowed_regions.is_empty() {
        return Err(CapabilityError::MissingAllowedRegions { channel });
    }
    match channel {
        ChannelId::WhatsApp => {
            if !cfg.ai_primary_use_eligibility_approved || !cfg.templates_approved {
                return Err(CapabilityError::WhatsAppPolicyGateClosed);
            }
        }
        ChannelId::Arattai => {
            if !cfg.service_window_policy_verified || !cfg.templates_approved {
                return Err(CapabilityError::ArattaiPolicyGateClosed);
            }
        }
        ChannelId::Pwa | ChannelId::Telegram => {}
    }
    Ok(())
}

fn default_fallback_reason(connector: ConnectorId) -> &'static str {
    match connector {
        ConnectorId::FarmsChc => {
            "No written FARMS API permission; route to local contracted providers or FPO manual referral."
        }
        ConnectorId::SoilCard => {
            "Soil Health Card requires qualified agronomist/FPO manual review; no automated dosage."
        }
        ConnectorId::SathiSeed => {
            "SATHI public tag trace grants no automated API access; return SOURCE_UNAVAILABLE with manual referral."
        }
        ConnectorId::WdraWarehouse => {
            "No live WDRA/repository API contract; treat unverified capacity as INQUIRY_ONLY and never issue local receipts."
        }
        ConnectorId::RegulatedLender => {
            "Regulated lender contracts and RBI Digital Lending Directions counsel sign-off pending; block live referrals."
        }
        ConnectorId::Psp => {
            "No contracted PSP merchant agreement yet; use two-party cash acknowledgement and FPO manual reconciliation."
        }
        ConnectorId::Otp => {
            "No contracted OTP provider yet; allow guest or FPO-assisted onboarding for non-sensitive actions only."
        }
        ConnectorId::WeatherRouting => {
            "No approved weather/routing API; rely on provider-confirmed distance and explicit stale/unknown labels."
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_approval() -> ApprovalRecord {
        ApprovalRecord {
            approval_reference: "PARTNER-SIGNED-2026-001".to_string(),
            compliance_signoff: SignOff {
                approver_id: "priya.compliance".to_string(),
                signed_at: Utc::now(),
                reason: "Written partner agreement verified.".to_string(),
            },
            engineering_signoff: SignOff {
                approver_id: "rohan.eng".to_string(),
                signed_at: Utc::now(),
                reason: "Contract tests passed in staging.".to_string(),
            },
            contract_tests_passed: true,
            contract_test_run_id: "ct-run-2026-12-26".to_string(),
        }
    }

    #[test]
    fn day_one_defaults_all_eight_connectors_to_manual_fallback() {
        let reg =
            CapabilityRegistry::day_one_default("khed-pune-mh", "IN-MH-PUNE-KHED", Utc::now());
        for conn in ConnectorId::ALL {
            assert_eq!(
                reg.connector_mode("khed-pune-mh", conn),
                ConnectorMode::ManualFallback
            );
        }
        assert_eq!(
            reg.channel_config("khed-pune-mh", ChannelId::Pwa)
                .unwrap()
                .mode,
            ConnectorMode::Production
        );
        assert_eq!(
            reg.channel_config("khed-pune-mh", ChannelId::Telegram)
                .unwrap()
                .mode,
            ConnectorMode::Production
        );
        assert_eq!(
            reg.channel_config("khed-pune-mh", ChannelId::WhatsApp)
                .unwrap()
                .mode,
            ConnectorMode::ManualFallback
        );
        assert_eq!(
            reg.channel_config("khed-pune-mh", ChannelId::Arattai)
                .unwrap()
                .mode,
            ConnectorMode::ManualFallback
        );
    }

    #[test]
    fn promotion_without_approval_fails_for_farms_sathi_wdra_whatsapp_arattai() {
        let mut reg =
            CapabilityRegistry::day_one_default("khed-pune-mh", "IN-MH-PUNE-KHED", Utc::now());
        let targets = vec![
            CapabilityTarget::Connector {
                connector: ConnectorId::FarmsChc,
            },
            CapabilityTarget::Connector {
                connector: ConnectorId::SathiSeed,
            },
            CapabilityTarget::Connector {
                connector: ConnectorId::WdraWarehouse,
            },
            CapabilityTarget::Channel {
                channel: ChannelId::WhatsApp,
            },
            CapabilityTarget::Channel {
                channel: ChannelId::Arattai,
            },
        ];

        for target in targets {
            let err = reg
                .apply_promotion(
                    PromotionRequest {
                        cluster_id: "khed-pune-mh".to_string(),
                        target,
                        target_mode: ConnectorMode::Production,
                        approval: None,
                        allowed_regions: vec!["IN-MH-PUNE-KHED".to_string()],
                        allowed_accounts: vec!["*".to_string()],
                        ai_primary_use_eligibility_approved: true,
                        templates_approved: true,
                        service_window_policy_verified: true,
                        reason: "Attempt without approval".to_string(),
                    },
                    Utc::now(),
                )
                .unwrap_err();
            assert!(matches!(err, CapabilityError::MissingApprovalRecord { .. }));
        }
    }

    #[test]
    fn dual_signoff_rejects_same_approver() {
        let mut reg =
            CapabilityRegistry::day_one_default("khed-pune-mh", "IN-MH-PUNE-KHED", Utc::now());
        let mut approval = valid_approval();
        approval.engineering_signoff.approver_id = approval.compliance_signoff.approver_id.clone();

        let err = reg
            .apply_promotion(
                PromotionRequest {
                    cluster_id: "khed-pune-mh".to_string(),
                    target: CapabilityTarget::Connector {
                        connector: ConnectorId::SathiSeed,
                    },
                    target_mode: ConnectorMode::Production,
                    approval: Some(approval),
                    allowed_regions: vec![],
                    allowed_accounts: vec![],
                    ai_primary_use_eligibility_approved: false,
                    templates_approved: false,
                    service_window_policy_verified: false,
                    reason: "Self approval attempt".to_string(),
                },
                Utc::now(),
            )
            .unwrap_err();
        assert!(matches!(err, CapabilityError::DualSignOffSameActor { .. }));
    }

    #[test]
    fn whatsapp_and_arattai_enforce_channel_specific_policy_gates() {
        let mut reg =
            CapabilityRegistry::day_one_default("khed-pune-mh", "IN-MH-PUNE-KHED", Utc::now());

        // WhatsApp fails without AI primary-use eligibility + templates
        let wa_err = reg
            .apply_promotion(
                PromotionRequest {
                    cluster_id: "khed-pune-mh".to_string(),
                    target: CapabilityTarget::Channel {
                        channel: ChannelId::WhatsApp,
                    },
                    target_mode: ConnectorMode::Production,
                    approval: Some(valid_approval()),
                    allowed_regions: vec!["IN-MH-PUNE-KHED".to_string()],
                    allowed_accounts: vec!["acct_pilot_1".to_string()],
                    ai_primary_use_eligibility_approved: false,
                    templates_approved: true,
                    service_window_policy_verified: true,
                    reason: "Enable WA without AI eligibility".to_string(),
                },
                Utc::now(),
            )
            .unwrap_err();
        assert_eq!(wa_err, CapabilityError::WhatsAppPolicyGateClosed);

        // Arattai fails without 48h service-window policy + templates
        let ar_err = reg
            .apply_promotion(
                PromotionRequest {
                    cluster_id: "khed-pune-mh".to_string(),
                    target: CapabilityTarget::Channel {
                        channel: ChannelId::Arattai,
                    },
                    target_mode: ConnectorMode::Production,
                    approval: Some(valid_approval()),
                    allowed_regions: vec!["IN-MH-PUNE-KHED".to_string()],
                    allowed_accounts: vec!["acct_pilot_1".to_string()],
                    ai_primary_use_eligibility_approved: false,
                    templates_approved: true,
                    service_window_policy_verified: false,
                    reason: "Enable Arattai without 48h window check".to_string(),
                },
                Utc::now(),
            )
            .unwrap_err();
        assert_eq!(ar_err, CapabilityError::ArattaiPolicyGateClosed);
    }

    #[test]
    fn approved_connector_flips_to_production_without_code_changes() {
        let mut reg =
            CapabilityRegistry::day_one_default("khed-pune-mh", "IN-MH-PUNE-KHED", Utc::now());
        let updated = reg
            .apply_promotion(
                PromotionRequest {
                    cluster_id: "khed-pune-mh".to_string(),
                    target: CapabilityTarget::Connector {
                        connector: ConnectorId::FarmsChc,
                    },
                    target_mode: ConnectorMode::Production,
                    approval: Some(valid_approval()),
                    allowed_regions: vec![],
                    allowed_accounts: vec![],
                    ai_primary_use_eligibility_approved: false,
                    templates_approved: false,
                    service_window_policy_verified: false,
                    reason: "Signed FARMS partner pilot agreement".to_string(),
                },
                Utc::now(),
            )
            .expect("promotion with dual sign-off should succeed");

        assert_eq!(
            updated.connectors.get(&ConnectorId::FarmsChc).unwrap().mode,
            ConnectorMode::Production
        );
    }

    #[test]
    fn default_json_config_loads_and_validates_fail_closed() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../config/capabilities.default.json");
        let reg = CapabilityRegistry::from_json_file(&path)
            .expect("config/capabilities.default.json should parse and validate");
        for conn in ConnectorId::ALL {
            assert_eq!(
                reg.connector_mode("khed-pune-mh", conn),
                ConnectorMode::ManualFallback
            );
        }
        assert_eq!(
            reg.channel_config("khed-pune-mh", ChannelId::Pwa)
                .unwrap()
                .mode,
            ConnectorMode::Production
        );
        assert_eq!(
            reg.channel_config("khed-pune-mh", ChannelId::Telegram)
                .unwrap()
                .mode,
            ConnectorMode::Production
        );
        assert_eq!(
            reg.channel_config("khed-pune-mh", ChannelId::WhatsApp)
                .unwrap()
                .mode,
            ConnectorMode::ManualFallback
        );
        assert_eq!(
            reg.channel_config("khed-pune-mh", ChannelId::Arattai)
                .unwrap()
                .mode,
            ConnectorMode::ManualFallback
        );
    }
}
