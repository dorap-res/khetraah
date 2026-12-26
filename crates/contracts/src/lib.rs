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
