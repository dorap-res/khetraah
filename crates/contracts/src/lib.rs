use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// RFC 9457-style problem response used across all API errors.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProblemDetails {
    #[serde(rename = "type")]
    pub problem_type: String,
    pub title: String,
    pub status: u16,
    pub code: String,
    pub detail: String,
    pub trace_id: String,
    pub retryable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next: Option<String>,
}

impl ProblemDetails {
    pub fn new(
        status: u16,
        code: impl Into<String>,
        title: impl Into<String>,
        detail: impl Into<String>,
        next: Option<String>,
    ) -> Self {
        let code_str = code.into();
        Self {
            problem_type: format!(
                "https://compliance.pilot.internal/problems/{}",
                code_str.to_lowercase().replace('_', "-")
            ),
            title: title.into(),
            status,
            code: code_str,
            detail: detail.into(),
            trace_id: format!("tr_{}", Uuid::new_v4().simple()),
            retryable: false,
            next,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GateKey {
    PilotDpdpNotices,
    LocalLabourTerms,
    RbiLendingCounsel,
    RbiRegulatedEntityContract,
    TrademarkAndDomainClearance,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ApprovalStatus {
    Pending,
    Approved,
    Expired,
    Revoked,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CounselApprovalRecord {
    pub approval_id: Uuid,
    pub gate_key: GateKey,
    pub status: ApprovalStatus,
    pub approver_name: String,
    pub approver_role: String,
    pub document_ref: String,
    pub signed_at: Option<DateTime<Utc>>,
    pub expires_at: Option<DateTime<Utc>>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PartnerKind {
    AiProcessor,
    CloudHosting,
    RegulatedLender,
    DataSource,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PartnerApprovalRecord {
    pub partner_id: String,
    pub partner_name: String,
    pub kind: PartnerKind,
    pub status: ApprovalStatus,
    pub dpa_document_ref: Option<String>,
    pub hosting_region: String,
    /// India cloud region alone does NOT satisfy MeitY DPDP Rules 2025;
    /// legal basis, notices, security controls, and breach reporting must be validated.
    pub dpdp_controls_validated: bool,
    pub no_training_on_farmer_data: bool,
    pub zero_retention_inference: bool,
    pub signed_at: Option<DateTime<Utc>>,
    pub expires_at: Option<DateTime<Utc>>,
    pub revoked_reason: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ServiceCategory {
    Labour,
    Machinery,
    Soil,
    Seed,
    Warehouse,
    Finance,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Channel {
    Pwa,
    Telegram,
    Whatsapp,
    Arattai,
    FpoAssisted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub struct FeatureFlagKey {
    pub region: String,
    pub category: ServiceCategory,
    pub channel: Channel,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FeatureFlagEntry {
    pub key: FeatureFlagKey,
    pub enabled: bool,
    pub updated_by: String,
    pub reason: String,
    pub updated_at: DateTime<Utc>,
}

/// Configurable tenant branding isolating the invite-only FPO pilot from unapproved public branding.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TenantBrandingConfig {
    pub tenant_brand_name: String,
    pub allowed_domain: String,
    pub invite_only: bool,
    pub public_store_listing_enabled: bool,
    pub trademark_clearance_approved: bool,
    pub pilot_disclaimer: String,
}

/// Parameterized DPDP retention policy (MeitY DPDP Rules 2025).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DpdpRetentionPolicy {
    pub policy_version: u64,
    pub raw_media_days: u32,
    pub unverified_drafts_days: u32,
    pub transcripts_days: u32,
    pub ai_checkpoint_ttl_hours: u32,
    pub audit_and_financial_days: u32,
    pub updated_by: String,
    pub reason: String,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UpdateRetentionPolicyRequest {
    #[serde(default)]
    pub actor_id: String,
    pub reason: String,
    pub raw_media_days: u32,
    pub unverified_drafts_days: u32,
    pub transcripts_days: u32,
    pub ai_checkpoint_ttl_hours: u32,
    pub audit_and_financial_days: u32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ConsentStatus {
    Active,
    Withdrawn,
    Expired,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ConsentRecord {
    pub consent_id: Uuid,
    pub subject_id: String,
    pub actor_id: String,
    pub purpose: String,
    pub recipient: String,
    pub field_scope: Vec<String>,
    pub policy_version: String,
    pub locale: String,
    pub status: ConsentStatus,
    pub granted_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    pub withdrawn_at: Option<DateTime<Utc>>,
    pub withdrawal_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrantConsentRequest {
    #[serde(default)]
    pub subject_id: String,
    #[serde(default)]
    pub actor_id: String,
    pub purpose: String,
    pub recipient: String,
    pub field_scope: Vec<String>,
    pub policy_version: String,
    pub locale: String,
    pub ttl_days: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WithdrawConsentRequest {
    #[serde(default)]
    pub actor_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WithdrawConsentResponse {
    pub consent: ConsentRecord,
    pub future_sharing_blocked: bool,
    pub partner_notification_queued: bool,
    /// Never promise erasure from external third parties.
    pub external_erasure_promised: bool,
    pub active_legal_holds: Vec<LegalHoldSummary>,
    pub rights_event_id: Uuid,
    pub plain_language_notice: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LegalHoldRecord {
    pub hold_id: Uuid,
    pub subject_id: String,
    pub resource_scope: String,
    pub legal_basis: String,
    pub plain_language_explanation: String,
    pub active: bool,
    pub placed_by: String,
    pub placed_at: DateTime<Utc>,
    pub released_by: Option<String>,
    pub released_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LegalHoldSummary {
    pub hold_id: Uuid,
    pub resource_scope: String,
    pub legal_basis: String,
    pub plain_language_explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateLegalHoldRequest {
    #[serde(default)]
    pub actor_id: String,
    pub subject_id: String,
    pub resource_scope: String,
    pub legal_basis: String,
    pub plain_language_explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseLegalHoldRequest {
    #[serde(default)]
    pub actor_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum StoredArtifactKind {
    RawMedia,
    UnverifiedDraft,
    Transcript,
    AuditOrFinancial,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StoredArtifact {
    pub artifact_id: String,
    pub subject_id: String,
    pub kind: StoredArtifactKind,
    pub resource_scope: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DataDeletionRequest {
    #[serde(default)]
    pub subject_id: String,
    #[serde(default)]
    pub actor_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DeletionPropagationReport {
    pub rights_case_id: Uuid,
    pub subject_id: String,
    pub purged_object_storage_ids: Vec<String>,
    pub purged_search_index_ids: Vec<String>,
    pub purged_cache_ids: Vec<String>,
    pub preserved_under_legal_hold_ids: Vec<String>,
    pub active_legal_holds: Vec<LegalHoldSummary>,
    pub external_erasure_promised: bool,
    pub active_retention_policy: DpdpRetentionPolicy,
    pub plain_language_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DataExportRequest {
    #[serde(default)]
    pub subject_id: String,
    #[serde(default)]
    pub actor_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DataExportBundle {
    pub export_id: Uuid,
    pub subject_id: String,
    pub generated_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    pub consents: Vec<ConsentRecord>,
    pub artifacts: Vec<StoredArtifact>,
    pub active_legal_holds: Vec<LegalHoldSummary>,
    pub retention_policy: DpdpRetentionPolicy,
}

// --- Finance contracts (FIN-01 through FIN-07 + Truthful Fallback) ---

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinanceGateContext {
    pub region: String,
    pub channel: Channel,
    pub partner_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinanceConsentRequest {
    pub context: FinanceGateContext,
    pub subject_id: String,
    pub receipt_id: String,
    pub field_scope: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinanceOfferQuery {
    pub region: String,
    pub channel: Channel,
    pub partner_id: String,
    pub receipt_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveReferralRequest {
    pub context: FinanceGateContext,
    pub subject_id: String,
    pub receipt_id: String,
    pub offer_id: String,
    pub consent_id: Uuid,
    pub acknowledge_offer_terms_hash: String,
    #[serde(default)]
    pub extra_fields: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReferralHandoffRequest {
    pub context: FinanceGateContext,
    pub subject_id: String,
    #[serde(default)]
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReferralWithdrawRequest {
    pub context: FinanceGateContext,
    pub actor_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HypotheticalEstimateRequest {
    pub commodity: String,
    pub declared_value_paise: i64,
    pub indicative_ltv_percent: u8,
    pub indicative_annual_rate_bps: u32,
    pub tenure_days: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HypotheticalEstimateResponse {
    pub is_hypothetical: bool,
    pub is_live_offer: bool,
    pub outbound_referral_sent: bool,
    pub commodity: String,
    pub declared_value_paise: i64,
    pub indicative_principal_paise: i64,
    pub indicative_interest_paise: i64,
    pub indicative_total_repayable_paise: i64,
    pub tenure_days: u32,
    pub disclaimer: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FinanceChecklistResponse {
    pub finance_gate_status: String,
    pub outbound_referral_enabled: bool,
    pub educational_checklist: Vec<String>,
    pub borrower_rights_notices: Vec<String>,
    pub official_manual_pathway: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualHandoffRequest {
    #[serde(default)]
    pub subject_id: String,
    pub warehouse_receipt_ref: Option<String>,
    pub commodity: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ManualHandoffReceipt {
    pub handoff_id: Uuid,
    pub submission_status: String,
    pub outbound_referral_sent: bool,
    pub lender_approval_claimed: bool,
    pub funds_handled_by_platform: bool,
    pub warehouse_receipt_ref: Option<String>,
    pub commodity: String,
    pub next_manual_steps: Vec<String>,
    pub disclaimer: String,
    pub created_at: DateTime<Utc>,
}

// --- Labour (Mazdoor) contracts ---

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnboardCrewRequest {
    #[serde(default)]
    pub actor_id: String,
    pub crew_name: String,
    pub region: String,
    pub capacity: u32,
    pub wage_paise: i64,
    pub statutory_min_wage_paise: i64,
    pub all_workers_adult_verified: bool,
    pub continuous_location_surveillance: bool,
    pub accepted_labour_terms_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CrewProfile {
    pub crew_id: Uuid,
    pub crew_name: String,
    pub region: String,
    pub capacity: u32,
    pub wage_paise: i64,
    pub statutory_min_wage_paise: i64,
    pub all_workers_adult_verified: bool,
    pub continuous_location_surveillance: bool,
    pub labour_terms_version: String,
    pub active: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DispatchCrewRequest {
    #[serde(default)]
    pub farmer_id: String,
    pub crew_id: Uuid,
    pub region: String,
    pub channel: Channel,
    pub workers_requested: u32,
    pub consent_id: Uuid,
    pub labour_disclaimer_acknowledged: bool,
    pub continuous_location_surveillance: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DispatchConfirmation {
    pub dispatch_id: Uuid,
    pub crew_id: Uuid,
    pub farmer_id: String,
    pub workers_allocated: u32,
    pub wage_paise_per_worker: i64,
    pub total_wage_paise: i64,
    pub surveillance_policy: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GrievanceReporterRole {
    Worker,
    Farmer,
    FpoAssisted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubmitGrievanceRequest {
    #[serde(default)]
    pub reporter_id: String,
    pub reporter_role: GrievanceReporterRole,
    pub crew_id: Option<Uuid>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GrievanceRecord {
    pub grievance_id: Uuid,
    pub reporter_id: String,
    pub reporter_role: GrievanceReporterRole,
    pub crew_id: Option<Uuid>,
    pub summary: String,
    pub anti_retaliation_protected: bool,
    pub retaliation_shield_notice: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

// --- Pilot Farmer Onboarding & AI Policy Guard ---

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnboardPilotFarmerRequest {
    pub farmer_id: String,
    pub region: String,
    pub channel: Channel,
    pub invite_code: String,
    pub dpdp_notice_acknowledged: bool,
    pub labour_terms_acknowledged: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OnboardPilotFarmerResponse {
    pub farmer_id: String,
    pub status: String,
    pub tenant_brand_name: String,
    pub dpdp_approval_ref: String,
    pub labour_approval_ref: String,
    pub sarvam_dpa_ref: String,
    pub cloud_dpa_ref: String,
    pub onboarded_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AiProposedActionKind {
    CreateTaskDraft,
    ExplainChecklist,
    AutomatedWageDecision,
    AutomatedLendingDecision,
    AutomatedAccessDecision,
    PromiseExternalErasure,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiActionCheckRequest {
    pub actor_model_id: String,
    pub action: AiProposedActionKind,
    pub subject_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AiActionCheckResponse {
    pub allowed: bool,
    pub proposal_only: bool,
    pub reason: String,
}

// --- Ops & Audit contracts ---

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateFeatureFlagRequest {
    #[serde(default)]
    pub actor_id: String,
    pub region: String,
    pub category: ServiceCategory,
    pub channel: Channel,
    pub enabled: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordApprovalRequest {
    #[serde(default)]
    pub actor_id: String,
    pub gate_key: GateKey,
    pub status: ApprovalStatus,
    pub approver_name: String,
    pub approver_role: String,
    pub document_ref: String,
    pub expires_at: Option<DateTime<Utc>>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RevokePartnerRequest {
    #[serde(default)]
    pub actor_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AuditEvent {
    pub event_id: Uuid,
    pub occurred_at: DateTime<Utc>,
    pub actor_id: String,
    pub action: String,
    pub resource_type: String,
    pub resource_id: String,
    pub outcome: String,
    pub reason: String,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ComplianceSnapshot {
    pub tenant: TenantBrandingConfig,
    pub retention_policy: DpdpRetentionPolicy,
    pub approvals: Vec<CounselApprovalRecord>,
    pub partners: Vec<PartnerApprovalRecord>,
    pub feature_flags: Vec<FeatureFlagEntry>,
    pub active_legal_holds: Vec<LegalHoldRecord>,
}

// --- Authentication & Role-Gated Session Contracts ---

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SessionRole {
    Farmer,
    Ops,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SessionIdentity {
    pub actor_id: String,
    pub display_name: String,
    pub location: String,
    pub role: SessionRole,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateSessionRequest {
    pub invite_code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SessionResponse {
    pub authenticated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session: Option<SessionIdentity>,
}
