use chrono::{DateTime, Duration, Utc};
use khetraah_contracts::{
    ConsentRecord, ConsentStatus, CreateLegalHoldRequest, DataDeletionRequest, DataExportBundle,
    DataExportRequest, DeletionPropagationReport, DpdpRetentionPolicy, GrantConsentRequest,
    LegalHoldRecord, LegalHoldSummary, ReleaseLegalHoldRequest, StoredArtifact, StoredArtifactKind,
    UpdateRetentionPolicyRequest, WithdrawConsentRequest, WithdrawConsentResponse,
};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::error::DomainError;

#[derive(Debug, Clone)]
pub struct PrivacyEngine {
    pub retention_policy: DpdpRetentionPolicy,
    pub consents: HashMap<Uuid, ConsentRecord>,
    pub legal_holds: HashMap<Uuid, LegalHoldRecord>,
    /// Explicit subsystems for deterministic deletion propagation:
    pub object_storage: HashMap<String, StoredArtifact>,
    pub search_index: HashMap<String, StoredArtifact>,
    pub cache_store: HashMap<String, StoredArtifact>,
}

impl PrivacyEngine {
    /// Parameterized DPDP retention policy starting with counsel-reviewed defaults:
    /// 30-day raw media, 30-day unverified drafts, 180-day transcripts.
    pub fn new(initial_policy: DpdpRetentionPolicy) -> Self {
        Self {
            retention_policy: initial_policy,
            consents: HashMap::new(),
            legal_holds: HashMap::new(),
            object_storage: HashMap::new(),
            search_index: HashMap::new(),
            cache_store: HashMap::new(),
        }
    }

    pub fn default_policy(now: DateTime<Utc>) -> DpdpRetentionPolicy {
        DpdpRetentionPolicy {
            policy_version: 1,
            raw_media_days: 30,
            unverified_drafts_days: 30,
            transcripts_days: 180,
            ai_checkpoint_ttl_hours: 24,
            audit_and_financial_days: 2555,
            updated_by: "counsel_dpdp_baseline".to_string(),
            reason: "MeitY DPDP Rules 2025 counsel-reviewed pilot retention baseline".to_string(),
            updated_at: now,
        }
    }

    pub fn update_retention_policy(
        &mut self,
        req: UpdateRetentionPolicyRequest,
        now: DateTime<Utc>,
    ) -> Result<DpdpRetentionPolicy, DomainError> {
        if req.raw_media_days == 0
            || req.unverified_drafts_days == 0
            || req.transcripts_days == 0
            || req.ai_checkpoint_ttl_hours == 0
            || req.audit_and_financial_days == 0
        {
            return Err(DomainError::Validation(
                "All DPDP retention durations must be greater than zero".to_string(),
            ));
        }
        if req.reason.trim().is_empty() {
            return Err(DomainError::Validation(
                "A reason is required to update DPDP retention policy".to_string(),
            ));
        }

        self.retention_policy = DpdpRetentionPolicy {
            policy_version: self.retention_policy.policy_version + 1,
            raw_media_days: req.raw_media_days,
            unverified_drafts_days: req.unverified_drafts_days,
            transcripts_days: req.transcripts_days,
            ai_checkpoint_ttl_hours: req.ai_checkpoint_ttl_hours,
            audit_and_financial_days: req.audit_and_financial_days,
            updated_by: req.actor_id,
            reason: req.reason,
            updated_at: now,
        };
        Ok(self.retention_policy.clone())
    }

    pub fn grant_consent(
        &mut self,
        req: GrantConsentRequest,
        now: DateTime<Utc>,
    ) -> Result<ConsentRecord, DomainError> {
        if req.subject_id.trim().is_empty()
            || req.purpose.trim().is_empty()
            || req.recipient.trim().is_empty()
        {
            return Err(DomainError::Validation(
                "subject_id, purpose, and recipient are required".to_string(),
            ));
        }
        if req.field_scope.is_empty() {
            return Err(DomainError::Validation(
                "field_scope must specify at least one minimal data field".to_string(),
            ));
        }
        if req.ttl_days == 0 {
            return Err(DomainError::Validation(
                "ttl_days must be greater than zero".to_string(),
            ));
        }

        let record = ConsentRecord {
            consent_id: Uuid::new_v4(),
            subject_id: req.subject_id,
            actor_id: req.actor_id,
            purpose: req.purpose,
            recipient: req.recipient,
            field_scope: req.field_scope,
            policy_version: req.policy_version,
            locale: req.locale,
            status: ConsentStatus::Active,
            granted_at: now,
            expires_at: now + Duration::days(req.ttl_days as i64),
            withdrawn_at: None,
            withdrawal_reason: None,
        };
        self.consents.insert(record.consent_id, record.clone());
        Ok(record)
    }

    /// Checks whether an active, non-withdrawn, non-expired consent exists for sharing.
    pub fn verify_sharing_consent(
        &self,
        consent_id: Uuid,
        subject_id: &str,
        expected_purpose: &str,
        now: DateTime<Utc>,
    ) -> Result<&ConsentRecord, DomainError> {
        let Some(consent) = self.consents.get(&consent_id) else {
            return Err(DomainError::PrivacyViolation {
                code: "CONSENT_NOT_FOUND".to_string(),
                reason: "No valid consent record found for this action".to_string(),
            });
        };
        if consent.subject_id != subject_id {
            return Err(DomainError::PrivacyViolation {
                code: "CONSENT_SUBJECT_MISMATCH".to_string(),
                reason: "Consent belongs to a different subject".to_string(),
            });
        }
        if consent.purpose != expected_purpose {
            return Err(DomainError::PrivacyViolation {
                code: "CONSENT_PURPOSE_MISMATCH".to_string(),
                reason: format!(
                    "Consent purpose '{}' does not authorize '{}'",
                    consent.purpose, expected_purpose
                ),
            });
        }
        if consent.status == ConsentStatus::Withdrawn {
            return Err(DomainError::PrivacyViolation {
                code: "CONSENT_WITHDRAWN".to_string(),
                reason: "Consent has been withdrawn; new sharing is immediately blocked"
                    .to_string(),
            });
        }
        if consent.expires_at <= now {
            return Err(DomainError::PrivacyViolation {
                code: "CONSENT_EXPIRED".to_string(),
                reason: format!("Consent expired at {}", consent.expires_at),
            });
        }
        Ok(consent)
    }

    pub fn withdraw_consent(
        &mut self,
        consent_id: Uuid,
        req: WithdrawConsentRequest,
        now: DateTime<Utc>,
    ) -> Result<WithdrawConsentResponse, DomainError> {
        let subject_id = {
            let Some(consent) = self.consents.get_mut(&consent_id) else {
                return Err(DomainError::NotFound(format!(
                    "Consent {} not found",
                    consent_id
                )));
            };
            consent.status = ConsentStatus::Withdrawn;
            consent.withdrawn_at = Some(now);
            consent.withdrawal_reason = Some(req.reason);
            consent.subject_id.clone()
        };

        let consent = self.consents.get(&consent_id).unwrap().clone();
        let active_holds = self.active_legal_holds_for_subject(&subject_id);
        let notice = if active_holds.is_empty() {
            "Your consent has been withdrawn. All future third-party data sharing for this purpose is immediately blocked. A partner stop-sharing notice has been queued; we cannot guarantee erasure of copies already held by external third parties.".to_string()
        } else {
            format!(
                "Your consent has been withdrawn and all future third-party sharing is immediately blocked. {} active statutory/dispute legal hold(s) remain preserved as required by law.",
                active_holds.len()
            )
        };

        Ok(WithdrawConsentResponse {
            consent,
            future_sharing_blocked: true,
            partner_notification_queued: true,
            external_erasure_promised: false,
            active_legal_holds: active_holds,
            rights_event_id: Uuid::new_v4(),
            plain_language_notice: notice,
        })
    }

    pub fn place_legal_hold(
        &mut self,
        req: CreateLegalHoldRequest,
        now: DateTime<Utc>,
    ) -> Result<LegalHoldRecord, DomainError> {
        if req.subject_id.trim().is_empty()
            || req.resource_scope.trim().is_empty()
            || req.plain_language_explanation.trim().is_empty()
        {
            return Err(DomainError::Validation(
                "subject_id, resource_scope, and plain_language_explanation are required"
                    .to_string(),
            ));
        }

        let hold = LegalHoldRecord {
            hold_id: Uuid::new_v4(),
            subject_id: req.subject_id,
            resource_scope: req.resource_scope,
            legal_basis: req.legal_basis,
            plain_language_explanation: req.plain_language_explanation,
            active: true,
            placed_by: req.actor_id,
            placed_at: now,
            released_by: None,
            released_at: None,
        };
        self.legal_holds.insert(hold.hold_id, hold.clone());
        Ok(hold)
    }

    pub fn release_legal_hold(
        &mut self,
        hold_id: Uuid,
        req: ReleaseLegalHoldRequest,
        now: DateTime<Utc>,
    ) -> Result<LegalHoldRecord, DomainError> {
        let Some(hold) = self.legal_holds.get_mut(&hold_id) else {
            return Err(DomainError::NotFound(format!(
                "Legal hold {} not found",
                hold_id
            )));
        };
        hold.active = false;
        hold.released_by = Some(req.actor_id);
        hold.released_at = Some(now);
        Ok(hold.clone())
    }

    pub fn active_legal_holds_for_subject(&self, subject_id: &str) -> Vec<LegalHoldSummary> {
        self.legal_holds
            .values()
            .filter(|h| h.active && h.subject_id == subject_id)
            .map(|h| LegalHoldSummary {
                hold_id: h.hold_id,
                resource_scope: h.resource_scope.clone(),
                legal_basis: h.legal_basis.clone(),
                plain_language_explanation: h.plain_language_explanation.clone(),
            })
            .collect()
    }

    fn is_under_legal_hold(
        legal_holds: &HashMap<Uuid, LegalHoldRecord>,
        artifact: &StoredArtifact,
    ) -> bool {
        legal_holds.values().any(|h| {
            h.active
                && h.subject_id == artifact.subject_id
                && (h.resource_scope == "*" || h.resource_scope == artifact.resource_scope)
        })
    }

    fn purge_store(
        store: &mut HashMap<String, StoredArtifact>,
        legal_holds: &HashMap<Uuid, LegalHoldRecord>,
        subject_id: &str,
        preserve_audit_or_financial: bool,
        preserved_set: &mut HashSet<String>,
    ) -> Vec<String> {
        let matching_ids: Vec<String> = store
            .values()
            .filter(|a| a.subject_id == subject_id)
            .map(|a| a.artifact_id.clone())
            .collect();

        let mut purged = Vec::new();
        for id in matching_ids {
            let Some(artifact) = store.get(&id) else {
                continue;
            };
            if Self::is_under_legal_hold(legal_holds, artifact)
                || (preserve_audit_or_financial
                    && artifact.kind == StoredArtifactKind::AuditOrFinancial)
            {
                preserved_set.insert(id);
            } else {
                store.remove(&id);
                purged.push(id);
            }
        }
        purged.sort();
        purged
    }

    /// Registers a stored artifact across object storage, search index, and cache for lifecycle tracking.
    pub fn store_artifact(&mut self, artifact: StoredArtifact) {
        match artifact.kind {
            StoredArtifactKind::RawMedia => {
                self.object_storage
                    .insert(artifact.artifact_id.clone(), artifact.clone());
                self.cache_store
                    .insert(artifact.artifact_id.clone(), artifact);
            }
            StoredArtifactKind::UnverifiedDraft => {
                self.object_storage
                    .insert(artifact.artifact_id.clone(), artifact.clone());
                self.search_index
                    .insert(artifact.artifact_id.clone(), artifact.clone());
                self.cache_store
                    .insert(artifact.artifact_id.clone(), artifact);
            }
            StoredArtifactKind::Transcript => {
                self.search_index
                    .insert(artifact.artifact_id.clone(), artifact.clone());
                self.cache_store
                    .insert(artifact.artifact_id.clone(), artifact);
            }
            StoredArtifactKind::AuditOrFinancial => {
                self.object_storage
                    .insert(artifact.artifact_id.clone(), artifact);
            }
        }
    }

    /// Propagates deletion across object storage, search index, and caches while preserving
    /// any records covered by active legal holds (with plain-language explanation).
    pub fn execute_deletion(&mut self, req: &DataDeletionRequest) -> DeletionPropagationReport {
        let active_holds = self.active_legal_holds_for_subject(&req.subject_id);
        let mut preserved_set = HashSet::new();

        let purged_object = Self::purge_store(
            &mut self.object_storage,
            &self.legal_holds,
            &req.subject_id,
            true,
            &mut preserved_set,
        );
        let purged_index = Self::purge_store(
            &mut self.search_index,
            &self.legal_holds,
            &req.subject_id,
            false,
            &mut preserved_set,
        );
        let purged_cache = Self::purge_store(
            &mut self.cache_store,
            &self.legal_holds,
            &req.subject_id,
            false,
            &mut preserved_set,
        );

        let mut preserved_ids: Vec<String> = preserved_set.into_iter().collect();
        preserved_ids.sort();

        let summary = if preserved_ids.is_empty() {
            format!(
                "Eligible recordings, drafts, and transcripts were purged across object storage ({}), search index ({}), and cache ({}) under active retention policy v{}.",
                purged_object.len(),
                purged_index.len(),
                purged_cache.len(),
                self.retention_policy.policy_version
            )
        } else {
            format!(
                "Eligible items were purged across object storage ({}), search index ({}), and cache ({}). {} item(s) were preserved due to active statutory/dispute legal holds or mandatory audit retention; see legal hold details for plain-language explanation.",
                purged_object.len(),
                purged_index.len(),
                purged_cache.len(),
                preserved_ids.len()
            )
        };

        DeletionPropagationReport {
            rights_case_id: Uuid::new_v4(),
            subject_id: req.subject_id.clone(),
            purged_object_storage_ids: purged_object,
            purged_search_index_ids: purged_index,
            purged_cache_ids: purged_cache,
            preserved_under_legal_hold_ids: preserved_ids,
            active_legal_holds: active_holds,
            external_erasure_promised: false,
            active_retention_policy: self.retention_policy.clone(),
            plain_language_summary: summary,
        }
    }

    pub fn export_subject_data(
        &self,
        req: &DataExportRequest,
        now: DateTime<Utc>,
    ) -> DataExportBundle {
        let consents = self
            .consents
            .values()
            .filter(|c| c.subject_id == req.subject_id)
            .cloned()
            .collect();

        let mut seen = HashSet::new();
        let mut artifacts = Vec::new();
        for store in [&self.object_storage, &self.search_index, &self.cache_store] {
            for a in store.values().filter(|a| a.subject_id == req.subject_id) {
                if seen.insert(a.artifact_id.clone()) {
                    artifacts.push(a.clone());
                }
            }
        }

        DataExportBundle {
            export_id: Uuid::new_v4(),
            subject_id: req.subject_id.clone(),
            generated_at: now,
            expires_at: now + Duration::hours(24),
            consents,
            artifacts,
            active_legal_holds: self.active_legal_holds_for_subject(&req.subject_id),
            retention_policy: self.retention_policy.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_artifact(
        id: &str,
        subject_id: &str,
        kind: StoredArtifactKind,
        resource_scope: &str,
        now: DateTime<Utc>,
    ) -> StoredArtifact {
        StoredArtifact {
            artifact_id: id.to_string(),
            subject_id: subject_id.to_string(),
            kind,
            resource_scope: resource_scope.to_string(),
            created_at: now,
        }
    }

    fn deletion_request(subject_id: &str) -> DataDeletionRequest {
        DataDeletionRequest {
            subject_id: subject_id.to_string(),
            actor_id: subject_id.to_string(),
            reason: "Subject requested erasure".to_string(),
        }
    }

    #[test]
    fn preserves_audit_or_financial_only_in_object_storage() {
        let now = Utc::now();
        let mut engine = PrivacyEngine::new(PrivacyEngine::default_policy(now));

        engine.store_artifact(make_artifact(
            "audit_obj_001",
            "farmer_1",
            StoredArtifactKind::AuditOrFinancial,
            "ledger",
            now,
        ));
        engine.store_artifact(make_artifact(
            "media_001",
            "farmer_1",
            StoredArtifactKind::RawMedia,
            "voice",
            now,
        ));

        // Direct insertion into search_index and cache_store should not trigger AuditOrFinancial preservation.
        let direct_idx = make_artifact(
            "audit_idx_direct",
            "farmer_1",
            StoredArtifactKind::AuditOrFinancial,
            "ledger",
            now,
        );
        let direct_cache = make_artifact(
            "audit_cache_direct",
            "farmer_1",
            StoredArtifactKind::AuditOrFinancial,
            "ledger",
            now,
        );
        engine
            .search_index
            .insert(direct_idx.artifact_id.clone(), direct_idx);
        engine
            .cache_store
            .insert(direct_cache.artifact_id.clone(), direct_cache);

        let report = engine.execute_deletion(&deletion_request("farmer_1"));

        assert_eq!(report.purged_object_storage_ids, vec!["media_001"]);
        assert_eq!(report.purged_search_index_ids, vec!["audit_idx_direct"]);
        assert_eq!(
            report.purged_cache_ids,
            vec!["audit_cache_direct", "media_001"]
        );
        assert_eq!(report.preserved_under_legal_hold_ids, vec!["audit_obj_001"]);
        assert!(engine.object_storage.contains_key("audit_obj_001"));
        assert!(!engine.search_index.contains_key("audit_idx_direct"));
        assert!(!engine.cache_store.contains_key("audit_cache_direct"));
    }

    #[test]
    fn scoped_legal_hold_preserves_across_all_stores_and_deduplicates_ids() {
        let now = Utc::now();
        let mut engine = PrivacyEngine::new(PrivacyEngine::default_policy(now));

        // UnverifiedDraft is stored in object_storage, search_index, and cache_store.
        engine.store_artifact(make_artifact(
            "draft_held",
            "farmer_1",
            StoredArtifactKind::UnverifiedDraft,
            "dispute_42",
            now,
        ));
        engine.store_artifact(make_artifact(
            "draft_free",
            "farmer_1",
            StoredArtifactKind::UnverifiedDraft,
            "general_drafts",
            now,
        ));

        engine
            .place_legal_hold(
                CreateLegalHoldRequest {
                    actor_id: "ops_legal".to_string(),
                    subject_id: "farmer_1".to_string(),
                    resource_scope: "dispute_42".to_string(),
                    legal_basis: "Active dispute".to_string(),
                    plain_language_explanation: "Preserved during dispute".to_string(),
                },
                now,
            )
            .unwrap();

        let report = engine.execute_deletion(&deletion_request("farmer_1"));

        assert_eq!(report.purged_object_storage_ids, vec!["draft_free"]);
        assert_eq!(report.purged_search_index_ids, vec!["draft_free"]);
        assert_eq!(report.purged_cache_ids, vec!["draft_free"]);
        assert_eq!(report.preserved_under_legal_hold_ids, vec!["draft_held"]);
        assert!(engine.object_storage.contains_key("draft_held"));
        assert!(engine.search_index.contains_key("draft_held"));
        assert!(engine.cache_store.contains_key("draft_held"));
    }

    #[test]
    fn wildcard_legal_hold_preserves_all_stores_for_subject_only() {
        let now = Utc::now();
        let mut engine = PrivacyEngine::new(PrivacyEngine::default_policy(now));

        engine.store_artifact(make_artifact(
            "media_1",
            "farmer_1",
            StoredArtifactKind::RawMedia,
            "voice",
            now,
        ));
        engine.store_artifact(make_artifact(
            "transcript_1",
            "farmer_1",
            StoredArtifactKind::Transcript,
            "call_logs",
            now,
        ));
        engine.store_artifact(make_artifact(
            "other_subject_draft",
            "farmer_2",
            StoredArtifactKind::UnverifiedDraft,
            "drafts",
            now,
        ));

        engine
            .place_legal_hold(
                CreateLegalHoldRequest {
                    actor_id: "ops_legal".to_string(),
                    subject_id: "farmer_1".to_string(),
                    resource_scope: "*".to_string(),
                    legal_basis: "Statutory investigation".to_string(),
                    plain_language_explanation: "All records preserved".to_string(),
                },
                now,
            )
            .unwrap();

        let report = engine.execute_deletion(&deletion_request("farmer_1"));

        assert!(report.purged_object_storage_ids.is_empty());
        assert!(report.purged_search_index_ids.is_empty());
        assert!(report.purged_cache_ids.is_empty());
        assert_eq!(
            report.preserved_under_legal_hold_ids,
            vec!["media_1", "transcript_1"]
        );
        // Other subject's artifacts remain untouched.
        assert!(engine.object_storage.contains_key("other_subject_draft"));
        assert!(engine.search_index.contains_key("other_subject_draft"));
        assert!(engine.cache_store.contains_key("other_subject_draft"));
    }

    #[test]
    fn released_legal_hold_allows_subsequent_deletion() {
        let now = Utc::now();
        let mut engine = PrivacyEngine::new(PrivacyEngine::default_policy(now));

        engine.store_artifact(make_artifact(
            "draft_dispute",
            "farmer_1",
            StoredArtifactKind::UnverifiedDraft,
            "dispute_99",
            now,
        ));

        let hold = engine
            .place_legal_hold(
                CreateLegalHoldRequest {
                    actor_id: "ops_legal".to_string(),
                    subject_id: "farmer_1".to_string(),
                    resource_scope: "dispute_99".to_string(),
                    legal_basis: "Dispute".to_string(),
                    plain_language_explanation: "Held for dispute".to_string(),
                },
                now,
            )
            .unwrap();

        let first_report = engine.execute_deletion(&deletion_request("farmer_1"));
        assert!(first_report.purged_object_storage_ids.is_empty());
        assert_eq!(
            first_report.preserved_under_legal_hold_ids,
            vec!["draft_dispute"]
        );

        engine
            .release_legal_hold(
                hold.hold_id,
                ReleaseLegalHoldRequest {
                    actor_id: "ops_legal".to_string(),
                    reason: "Dispute resolved".to_string(),
                },
                now + Duration::hours(1),
            )
            .unwrap();

        let second_report = engine.execute_deletion(&deletion_request("farmer_1"));
        assert_eq!(
            second_report.purged_object_storage_ids,
            vec!["draft_dispute"]
        );
        assert_eq!(second_report.purged_search_index_ids, vec!["draft_dispute"]);
        assert_eq!(second_report.purged_cache_ids, vec!["draft_dispute"]);
        assert!(second_report.preserved_under_legal_hold_ids.is_empty());
        assert!(engine.object_storage.is_empty());
        assert!(engine.search_index.is_empty());
        assert!(engine.cache_store.is_empty());
    }

    #[test]
    fn deletion_report_returns_sorted_purged_and_preserved_ids() {
        let now = Utc::now();
        let mut engine = PrivacyEngine::new(PrivacyEngine::default_policy(now));

        for id in ["z_draft", "a_draft", "m_draft"] {
            engine.store_artifact(make_artifact(
                id,
                "farmer_1",
                StoredArtifactKind::UnverifiedDraft,
                "free_scope",
                now,
            ));
        }
        for id in ["z_held", "a_held", "m_held"] {
            engine.store_artifact(make_artifact(
                id,
                "farmer_1",
                StoredArtifactKind::UnverifiedDraft,
                "held_scope",
                now,
            ));
        }

        engine
            .place_legal_hold(
                CreateLegalHoldRequest {
                    actor_id: "ops_legal".to_string(),
                    subject_id: "farmer_1".to_string(),
                    resource_scope: "held_scope".to_string(),
                    legal_basis: "Hold".to_string(),
                    plain_language_explanation: "Held".to_string(),
                },
                now,
            )
            .unwrap();

        let report = engine.execute_deletion(&deletion_request("farmer_1"));

        let expected_purged = vec!["a_draft", "m_draft", "z_draft"];
        assert_eq!(report.purged_object_storage_ids, expected_purged);
        assert_eq!(report.purged_search_index_ids, expected_purged);
        assert_eq!(report.purged_cache_ids, expected_purged);
        assert_eq!(
            report.preserved_under_legal_hold_ids,
            vec!["a_held", "m_held", "z_held"]
        );
    }
}
