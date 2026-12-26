use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Monetary values are strictly integer paise (1 INR = 100 paise). No floats.
pub type Paise = i64;

/// Exact conversion factor from KhetRaah Engineering Buildbook Section 3.2:
/// 1 acre = 0.40468564224 ha.
pub const ACRE_TO_HA_NUMERATOR: i128 = 40_468_564_224;
pub const ACRE_TO_HA_DENOMINATOR: i128 = 100_000_000_000;

/// Baseline variable cost in PRD Section 13.2:
/// AI + messaging (INR 8) + Field support (INR 22) = INR 30 (3000 paise) per completed order.
pub const BASELINE_AI_AND_SUPPORT_PAISE: Paise = 3_000;

/// Baseline fixed cluster ops cost in PRD Section 13.2: INR 20,000 / season.
pub const BASELINE_FIXED_CLUSTER_COST_PAISE: Paise = 2_000_000;

/// Target lean fixed cluster cost: strictly below INR 10,000 / season (1,000,000 paise).
pub const TARGET_MAX_LEAN_FIXED_COST_PAISE: Paise = 1_000_000;

/// Default per-session AI/STT/TTS/OCR cost cap: INR 15 (1,500 paise).
pub const DEFAULT_SESSION_AI_CAP_PAISE: Paise = 1_500;

/// Default maximum AI tool calls per turn (Buildbook L364).
pub const MAX_TOOLS_PER_TURN: u8 = 3;
pub const MAX_TOOLS_MULTI_INTENT: u8 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ServiceKind {
    Machinery,
    Labour,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RateBasis {
    Hour,
    WorkerDay,
    Acre,
    Job,
    Fixed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PriceType {
    Estimate,
    Fixed,
    Capped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum IntakeChannel {
    DeterministicForm,
    VoiceExplicit,
    FpoAssisted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum WorkOrderState {
    Draft,
    AwaitingFarmer,
    AwaitingProvider,
    Confirmed,
    InService,
    CompletionPending,
    Completed,
    Cancelled,
    Disputed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StructuredIntakeRequest {
    pub idempotency_key: String,
    pub cluster_id: String,
    pub farmer_id: String,
    pub plot_id: String,
    pub plot_label: String,
    /// Original area in hundredths of an acre (e.g., 200 = 2.00 acres) for exact integer math.
    pub area_acres_centi: u32,
    pub service_kind: ServiceKind,
    /// e.g. "ROTAVATOR", "CULTIVATOR", "MANUAL_CLEANUP", "WEEDING", "HARVEST"
    pub operation: String,
    pub preferred_window_start: DateTime<Utc>,
    pub latest_finish: DateTime<Utc>,
    /// Quantity in whole units (hours for machinery, worker-days for labour).
    pub quantity: u32,
    pub rate_basis: RateBasis,
    pub locale: String,
    pub preferred_payment_method: PaymentMethod,
    /// Optional FPO associate attribution when created as an assisted draft (ID-02).
    pub assisted_by_fpo_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuoteLine {
    pub label: String,
    pub rate_paise: Paise,
    pub quantity: u32,
    pub basis: RateBasis,
    pub amount_paise: Paise,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuoteBreakdown {
    pub quote_id: Uuid,
    pub price_type: PriceType,
    pub lines: Vec<QuoteLine>,
    pub subtotal_paise: Paise,
    pub transport_paise: Paise,
    pub platform_fee_paise: Paise,
    pub total_paise: Paise,
    pub currency: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkRequestRecord {
    pub request_id: Uuid,
    pub cluster_id: String,
    pub farmer_id: String,
    pub plot_id: String,
    pub plot_label: String,
    pub area_acres_display: String,
    pub area_ha_display: String,
    pub service_kind: ServiceKind,
    pub operation: String,
    pub preferred_window_start: DateTime<Utc>,
    pub latest_finish: DateTime<Utc>,
    pub quantity: u32,
    pub rate_basis: RateBasis,
    pub state: WorkOrderState,
    pub intake_channel: IntakeChannel,
    pub preferred_payment_method: PaymentMethod,
    pub quote: QuoteBreakdown,
    pub assisted_by_fpo_id: Option<String>,
    /// True if farmer has explicitly confirmed; FPO associates can NEVER set this to true.
    pub farmer_confirmed: bool,
    pub python_ai_invoked: bool,
    pub ai_cost_paise: Paise,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StructuredIntakeResponse {
    pub record: WorkRequestRecord,
    pub idempotent_replay: bool,
    pub python_ai_calls_made: u32,
    pub stt_tts_calls_made: u32,
}

// ---------------------------------------------------------------------------
// Requirement 2: Explicit-Action AI / STT / TTS / OCR Gating & Cost Caps
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ExplicitAiAction {
    TapSpeak,
    UploadSoilCard,
    UploadSeedPack,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AiServiceKind {
    SarvamStt,
    SarvamTts,
    SarvamLlm,
    DocumentAiOcr,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiGateRequest {
    pub session_id: String,
    pub cluster_id: String,
    pub farmer_id: String,
    /// Must be Some(ExplicitAiAction) triggered by an explicit user tap/upload.
    pub explicit_action: Option<ExplicitAiAction>,
    pub service_kind: AiServiceKind,
    pub locale: String,
    pub input_text_or_ref: String,
    pub estimated_cost_paise: Paise,
    pub requested_tool_calls: u8,
    pub multi_intent: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionBudgetStatus {
    pub session_id: String,
    pub cap_paise: Paise,
    pub spent_paise: Paise,
    pub remaining_paise: Paise,
    pub tool_calls_used: u8,
    pub max_tool_calls: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiGateResponse {
    pub allowed: bool,
    pub proposal_only: bool,
    pub business_action_executed: bool,
    pub service_kind: AiServiceKind,
    pub explicit_action: ExplicitAiAction,
    pub charged_paise: Paise,
    pub budget: SessionBudgetStatus,
    pub readback_summary: String,
    pub critical_slots_requiring_confirmation: Vec<String>,
    pub fallback_hint: Option<String>,
}

// ---------------------------------------------------------------------------
// Requirement 3: Lean FPO-Hosted Ops Desk & Role Guardrails
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ActorRole {
    Farmer,
    AuthorizedDelegate,
    Provider,
    FpoFieldAssociate,
    OpsSupport,
    FinanceOps,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TicketSeverity {
    /// Safety, fraud, wrongful booking, personal data exposure — immediate escalation
    S0Safety = 0,
    /// Confirmed machinery breakdown or crew no-show with imminent deadline (<15 min)
    S1Breakdown = 1,
    /// Quote/actual mismatch or wage dispute (1 working hour)
    S1Dispute = 2,
    /// Soil unit/source mismatch or seed complaint (same working day)
    S1Evidence = 3,
    /// Routine support, onboarding, or account request (1 working day)
    S2Routine = 4,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TicketStatus {
    Open,
    Acknowledged,
    Escalated,
    Resolved,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpoOpsTicket {
    pub ticket_id: Uuid,
    pub cluster_id: String,
    pub related_request_id: Option<Uuid>,
    pub severity: TicketSeverity,
    pub status: TicketStatus,
    pub title: String,
    pub summary: String,
    pub assigned_fpo_associate: String,
    pub escalated_to_oncall: bool,
    pub created_at: DateTime<Utc>,
    pub deadline_at: DateTime<Utc>,
    pub acknowledged_at: Option<DateTime<Utc>>,
    pub support_minutes_logged: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateFpoTicketRequest {
    pub cluster_id: String,
    pub related_request_id: Option<Uuid>,
    pub severity: TicketSeverity,
    pub title: String,
    pub summary: String,
    pub assigned_fpo_associate: String,
    pub deadline_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcknowledgeTicketRequest {
    pub actor_id: String,
    pub actor_role: ActorRole,
    pub support_minutes: u32,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpoAssistedDraftRequest {
    pub fpo_associate_id: String,
    pub actor_role: ActorRole,
    pub farmer_id: String,
    /// Guardrail: FPO associate attempting to impersonate farmer consent MUST be rejected.
    pub attempt_confirm_as_farmer: bool,
    /// Guardrail: FPO associate attempting to access farmer finance/lender data MUST be rejected.
    pub request_farmer_finance_history: bool,
    /// Guardrail: FPO associate attempting to submit farmer password/PIN MUST be rejected.
    pub includes_farmer_credential: bool,
    pub intake: StructuredIntakeRequest,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpoAssistedDraftResponse {
    pub draft: WorkRequestRecord,
    pub attributed_to_fpo: String,
    pub farmer_consent_required: bool,
    pub readback_required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpoClusterCostModel {
    pub cluster_id: String,
    pub fpo_partner_name: String,
    pub seasonal_stipend_paise: Paise,
    pub revenue_share_bps: u32, // basis points, e.g. 500 = 5%
    pub shared_infra_and_compliance_paise: Paise,
    pub total_fixed_cluster_cost_paise: Paise,
    pub meets_lean_fixed_cost_target: bool,
}

// ---------------------------------------------------------------------------
// Requirement 4: Dual-Acknowledged Cash Settlement, PSP & Provider Fee Invoicing
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PaymentMethod {
    CashDualAck,
    ContractedPsp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SettlementParty {
    Farmer,
    Provider,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CashSettlementStatus {
    AwaitingCounterpartyAck,
    ReconciledCash,
    AmountMismatchDisputed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CashAckRequest {
    pub idempotency_key: String,
    pub cluster_id: String,
    pub work_request_id: Uuid,
    pub provider_id: String,
    pub party: SettlementParty,
    pub actor_id: String,
    pub actor_role: ActorRole,
    pub paid_amount_paise: Paise,
    pub agreed_platform_fee_paise: Paise,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LedgerLine {
    pub account: String,
    pub debit_paise: Paise,
    pub credit_paise: Paise,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LedgerJournalEntry {
    pub entry_id: Uuid,
    pub work_request_id: Uuid,
    pub payment_method: PaymentMethod,
    pub digital_transfer_claimed: bool,
    pub funds_held_by_platform: bool,
    pub lines: Vec<LedgerLine>,
    pub total_debit_paise: Paise,
    pub total_credit_paise: Paise,
    pub balanced: bool,
    pub recorded_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CashSettlementRecord {
    pub work_request_id: Uuid,
    pub cluster_id: String,
    pub provider_id: String,
    pub status: CashSettlementStatus,
    pub farmer_ack_paise: Option<Paise>,
    pub provider_ack_paise: Option<Paise>,
    pub agreed_platform_fee_paise: Paise,
    pub digital_transfer_claimed: bool,
    pub funds_held_by_platform: bool,
    pub psp_fee_paise: Paise,
    pub journal_entry: Option<LedgerJournalEntry>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PspCheckoutRequest {
    pub idempotency_key: String,
    pub cluster_id: String,
    pub work_request_id: Uuid,
    pub provider_id: String,
    pub amount_paise: Paise,
    pub platform_fee_paise: Paise,
    /// Contracted PSP transaction fee (default INR 9 = 900 paise).
    pub psp_fee_paise: Paise,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PspCheckoutResponse {
    pub work_request_id: Uuid,
    pub psp_reference: String,
    pub status: String,
    pub amount_paise: Paise,
    pub psp_fee_paise: Paise,
    pub funds_held_by_platform: bool,
    pub journal_entry: LedgerJournalEntry,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerateProviderInvoicesRequest {
    pub cluster_id: String,
    pub billing_period_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderFeeInvoice {
    pub invoice_id: Uuid,
    pub cluster_id: String,
    pub provider_id: String,
    pub billing_period_label: String,
    pub cash_settled_order_ids: Vec<Uuid>,
    pub order_count: usize,
    pub total_platform_fee_paise: Paise,
    pub psp_fees_saved_paise: Paise,
    pub status: String,
    pub funds_held_by_platform: bool,
    pub issued_at: DateTime<Utc>,
}

// ---------------------------------------------------------------------------
// Requirement 5: PRD Section 13.3 Telemetry & Cluster Unit Economics
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TelemetryEventKind {
    StructuredFormOrderCompleted,
    VoiceAssistedOrderCompleted,
    FpoAssistedOrderCompleted,
    FailedOrIneligibleRequest,
    AiInvocation,
    SupportCaseHandled,
    VoiceReadbackEvaluated,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryEvent {
    pub event_id: Uuid,
    pub cluster_id: String,
    pub kind: TelemetryEventKind,
    pub ai_cost_paise: Paise,
    pub messaging_cost_paise: Paise,
    pub support_minutes: u32,
    pub support_cost_paise: Paise,
    pub psp_fee_paise: Paise,
    pub platform_revenue_paise: Paise,
    pub cancellation_reserve_paise: Paise,
    pub payment_method: Option<PaymentMethod>,
    /// For VoiceReadbackEvaluated: total critical slots and exact matches.
    pub critical_slots_total: u32,
    pub critical_slots_correct: u32,
    /// For SupportCaseHandled: whether acknowledged within 1 working day.
    pub sla_acknowledged_within_one_day: Option<bool>,
    pub recorded_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClusterTelemetrySummary {
    pub cluster_id: String,
    pub completed_orders: u64,
    pub failed_or_ineligible_requests: u64,
    pub structured_form_orders: u64,
    pub voice_fallback_orders: u64,
    pub fpo_assisted_orders: u64,
    pub cash_settled_orders: u64,
    pub psp_settled_orders: u64,
    pub cash_share_percent_x100: u64,
    pub voice_fallback_rate_percent_x100: u64,
    pub total_revenue_paise: Paise,
    pub total_ai_cost_paise: Paise,
    pub total_messaging_cost_paise: Paise,
    pub total_support_minutes: u64,
    pub total_support_cost_paise: Paise,
    pub total_psp_fee_paise: Paise,
    pub total_cancellation_reserve_paise: Paise,
    pub total_variable_cost_paise: Paise,
    pub ai_messaging_support_per_completed_paise: Paise,
    pub variable_cost_reduction_vs_baseline_percent_x100: i64,
    pub avg_support_minutes_per_case_x100: u64,
    pub voice_critical_slot_accuracy_percent_x100: u64,
    pub complaint_sla_ack_percent_x100: u64,
    pub contribution_before_fixed_paise: Paise,
    pub fixed_cluster_cost_paise: Paise,
    pub net_cluster_margin_paise: Paise,
    pub g5_economics_gate_passed: bool,
    pub cost_model: FpoClusterCostModel,
}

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
    pub subject_id: String,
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
    pub actor_id: String,
    pub subject_id: String,
    pub resource_scope: String,
    pub legal_basis: String,
    pub plain_language_explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseLegalHoldRequest {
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
    pub subject_id: String,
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
    pub subject_id: String,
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
    pub actor_id: String,
    pub region: String,
    pub category: ServiceCategory,
    pub channel: Channel,
    pub enabled: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordApprovalRequest {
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
