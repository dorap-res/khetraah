use chrono::{DateTime, Utc};
use khetraah_domain::{
    BookingState, Currency, FinanceReferralState, OfficialReceiptState, PaymentState, PlanStatus,
    PlanTaskState, PriceBasis, QuoteState, RiskOverlay, SeedCheckState, SoilReportState,
    StorageIntakeState, SupportCaseState, Unit,
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CursorPage<T> {
    pub items: Vec<T>,
    pub next_cursor: Option<String>,
    pub limit: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MeasuredQuantityDto {
    pub value: String,
    pub unit: Unit,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TimeWindowDto {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
}

// --- 1. Auth & Identity ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct OtpRequest {
    pub contact: String,
    pub channel: String,
    pub purpose: String,
    pub locale: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct OtpChallengeResponse {
    pub challenge_id: String,
    pub expires_at: DateTime<Utc>,
    pub attempts_remaining: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct OtpVerifyRequest {
    pub challenge_id: String,
    pub code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SessionResponse {
    pub session_id: String,
    pub account_id: String,
    pub auth_level: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ProfileResponse {
    pub account_id: String,
    pub status: String,
    pub locale: String,
    pub timezone: String,
    pub display_name: Option<String>,
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct UpdateProfileRequest {
    pub locale: Option<String>,
    pub timezone: Option<String>,
    pub display_name: Option<String>,
    pub expected_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct IdentityLinkRequest {
    pub channel: String,
    pub external_subject: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct IdentityLinkVerifyRequest {
    pub challenge_code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct IdentityLinkResponse {
    pub link_id: String,
    pub channel: String,
    pub verified: bool,
    pub expires_at: Option<DateTime<Utc>>,
}

// --- 2. Consents & Privacy ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateConsentRequest {
    pub purpose: String,
    pub recipient_ref: String,
    pub field_list: Vec<String>,
    pub policy_version: String,
    pub locale: String,
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ConsentResponse {
    pub consent_id: String,
    pub purpose: String,
    pub recipient_ref: String,
    pub field_list: Vec<String>,
    pub scope_hash: String,
    pub policy_version: String,
    pub status: String,
    pub issued_at: DateTime<Utc>,
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct WithdrawConsentRequest {
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PrivacyRequestCreate {
    pub request_type: String,
    pub details: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PrivacyRequestResponse {
    pub request_id: String,
    pub request_type: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

// --- 3. Farms, Plots, Seasons ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateFarmRequest {
    pub label: String,
    pub village_id: Option<String>,
    pub location_precision: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct FarmResponse {
    pub id: String,
    pub label: String,
    pub location_precision: String,
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreatePlotRequest {
    pub farm_id: String,
    pub label: String,
    pub area_original: MeasuredQuantityDto,
    pub location_precision: String,
    pub precise_location_consent_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct UpdatePlotRequest {
    pub label: Option<String>,
    pub area_original: Option<MeasuredQuantityDto>,
    pub expected_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PlotResponse {
    pub id: String,
    pub farm_id: String,
    pub label: String,
    pub area_original: MeasuredQuantityDto,
    pub normalized_area_ha: String,
    pub conversion_version: String,
    pub location_precision: String,
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateSeasonRequest {
    pub plot_id: String,
    pub season_code: String,
    pub crop_declared: String,
    pub budget_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SeasonResponse {
    pub id: String,
    pub plot_id: String,
    pub season_code: String,
    pub crop_declared: String,
    pub budget_paise: i64,
    pub row_version: i64,
}

// --- 4. Conversations & Jobs ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SendMessageRequest {
    pub client_event_id: String,
    pub kind: String,
    pub text: Option<String>,
    pub attachment_ref: Option<String>,
    pub locale: String,
    pub plan_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct QueuedJobResponse {
    pub job_id: String,
    pub state: String,
    pub poll_after_ms: u32,
    pub business_action_executed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct JobStatusResponse {
    pub job_id: String,
    pub state: String,
    pub attempts: u32,
    pub result: Option<serde_json::Value>,
}

// --- 5. Media ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MediaInitRequest {
    pub mime_type: String,
    pub size_bytes: u64,
    pub sha256_hash: String,
    pub purpose: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MediaInitResponse {
    pub media_id: String,
    pub upload_url: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MediaCompleteRequest {
    pub sha256_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MediaResponse {
    pub media_id: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub scan_status: String,
    pub purpose: String,
}

// --- 6. Plans, Revisions & Tasks ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreatePlanRequest {
    pub plot_id: String,
    pub season_id: String,
    pub budget_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateTaskRequest {
    pub skill: String,
    pub operation: String,
    pub window: Option<TimeWindowDto>,
    pub latest_finish: Option<DateTime<Utc>>,
    pub quantity: Option<MeasuredQuantityDto>,
    pub expected_plan_revision: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PlanCostSummary {
    pub forecast_paise: i64,
    pub committed_paise: i64,
    pub actual_paid_paise: i64,
    pub budget_paise: i64,
    pub forecast_is_estimate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PlanTaskSummary {
    pub task_id: String,
    pub skill: String,
    pub operation: String,
    pub state: PlanTaskState,
    pub risk: RiskOverlay,
    pub next: Option<String>,
    pub quote_delta_paise: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ProposedRevisionSummary {
    pub id: String,
    pub requires_explicit_confirmation: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PlanResponse {
    pub plan_id: String,
    pub revision: u32,
    pub status: PlanStatus,
    pub cost: PlanCostSummary,
    pub tasks: Vec<PlanTaskSummary>,
    pub proposed_revision: Option<ProposedRevisionSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct AcceptPlanRevisionRequest {
    pub snapshot_hash: String,
    pub expected_version: i64,
}

// --- 7. Options, Quotes & Bookings ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SearchOptionsRequest {
    pub window: Option<TimeWindowDto>,
    pub sort_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct QuoteLineDto {
    pub label: String,
    pub rate_paise: Option<i64>,
    pub quantity: Option<String>,
    pub basis: Option<PriceBasis>,
    pub amount_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct AvailabilitySnapshotDto {
    pub source: String,
    pub observed_at: DateTime<Utc>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct QuoteResponse {
    pub quote_id: String,
    pub revision: u32,
    pub task_id: String,
    pub provider_ref: String,
    pub state: QuoteState,
    pub lines: Vec<QuoteLineDto>,
    pub total_paise: i64,
    pub currency: Currency,
    pub price_type: String,
    pub terms_version: String,
    pub terms_hash: String,
    pub expires_at: DateTime<Utc>,
    pub availability: AvailabilitySnapshotDto,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ConfirmQuoteRequest {
    pub expected_revision: u32,
    pub terms_hash: String,
    pub acknowledged_total_paise: i64,
    pub plan_revision: u32,
    pub confirm_scope: String,
    pub consent_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct BookingResponse {
    pub booking_id: String,
    pub status: BookingState,
    pub hold_expires_at: Option<DateTime<Utc>>,
    pub version: i64,
    pub provider_confirmed: bool,
    pub next: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct BookingActionRequest {
    pub expected_version: i64,
    pub reason: Option<String>,
    pub job_code: Option<String>,
    pub actual_quantity: Option<MeasuredQuantityDto>,
    pub evidence_media_id: Option<String>,
    pub proposed_window: Option<TimeWindowDto>,
}

// --- 8. Providers & Batches ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateCrewRequest {
    pub name: String,
    pub skills: Vec<String>,
    pub default_capacity: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CrewResponse {
    pub crew_id: String,
    pub name: String,
    pub default_capacity: u32,
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateMachineRequest {
    pub asset_code: String,
    pub operation_kind: String,
    pub implement_details: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MachineResponse {
    pub machine_id: String,
    pub asset_code: String,
    pub operation_kind: String,
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct UpsertAvailabilityRequest {
    pub resource_id: String,
    pub resource_kind: String,
    pub window: TimeWindowDto,
    pub capacity: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct AvailabilitySlotResponse {
    pub slot_id: String,
    pub window: TimeWindowDto,
    pub capacity: u32,
    pub reserved: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateMaintenanceRequest {
    pub machine_id: String,
    pub window: TimeWindowDto,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MaintenanceResponse {
    pub maintenance_id: String,
    pub machine_id: String,
    pub window: TimeWindowDto,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateRateCardRequest {
    pub operation: String,
    pub basis: PriceBasis,
    pub rate_paise: i64,
    pub transport_fee_paise: i64,
    pub service_fee_paise: i64,
    pub policy_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct RateCardResponse {
    pub rate_card_id: String,
    pub operation: String,
    pub basis: PriceBasis,
    pub rate_paise: i64,
    pub policy_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateBatchRequest {
    pub equipment_id: String,
    pub operation: String,
    pub allocation_mode: String,
    pub total_dispatch_fee_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct BatchResponse {
    pub batch_id: String,
    pub equipment_id: String,
    pub status: String,
    pub total_dispatch_fee_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ProposeBatchMemberRequest {
    pub sequence_order: u8,
    pub allocated_fee_paise: i64,
}

// --- 9. Soil & Seed ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateSoilReportRequest {
    pub plot_id: String,
    pub media_id: String,
    pub crop_declared: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SoilReportResponse {
    pub report_id: String,
    pub plot_id: String,
    pub state: SoilReportState,
    pub recommendation_released: bool,
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SoilCorrectionRequest {
    pub parameter_code: String,
    pub literal_value: String,
    pub unit: Option<String>,
    pub expected_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SoilReviewDecisionRequest {
    pub decision: String,
    pub source_reference: String,
    pub reason: String,
    pub expected_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateSeedCheckRequest {
    pub media_id: Option<String>,
    pub lot_number: Option<String>,
    pub tag_identifier: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SeedCheckResponse {
    pub check_id: String,
    pub status: SeedCheckState,
    pub authoritative_match: bool,
    pub physical_authenticity: String,
    pub next: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SeedReviewRequest {
    pub reason: String,
    pub expected_version: i64,
}

// --- 10. Warehouse, Receipts & Finance ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct WarehouseOptionDto {
    pub warehouse_id: String,
    pub name: String,
    pub capacity_fresh: bool,
    pub available_kg: String,
    pub action_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateIntakeRequest {
    pub warehouse_id: String,
    pub commodity: String,
    pub declared_quantity: MeasuredQuantityDto,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct IntakeResponse {
    pub intake_id: String,
    pub warehouse_id: String,
    pub state: StorageIntakeState,
    pub normalized_declared_kg: String,
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct IntakeActionRequest {
    pub expected_version: i64,
    pub measured_weight_kg: Option<String>,
    pub assay_grade: Option<String>,
    pub decision: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct OfficialReceiptResponse {
    pub receipt_id: String,
    pub repository_id: String,
    pub receipt_ref: String,
    pub state: OfficialReceiptState,
    pub lien_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct LenderOfferResponse {
    pub offer_id: String,
    pub offer_version: u32,
    pub regulated_entity_name: String,
    pub kfs_hash: String,
    pub apr_bps: u32,
    pub max_amount_paise: i64,
    pub valid_until: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateReferralRequest {
    pub receipt_id: String,
    pub offer_id: String,
    pub offer_version: u32,
    pub consent_id: String,
    pub recipient_ref: String,
    pub acknowledge_offer_terms_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ReferralResponse {
    pub referral_id: String,
    pub status: FinanceReferralState,
    pub partner_confirmed: bool,
    pub funds_handled_by_platform: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct WithdrawReferralRequest {
    pub reason: String,
    pub expected_version: i64,
}

// --- 11. Payments, Support, Ops, Webhooks, Health ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PaymentCheckoutRequest {
    pub invoice_id: String,
    pub amount_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PaymentResponse {
    pub payment_id: String,
    pub invoice_id: String,
    pub amount_paise: i64,
    pub currency: Currency,
    pub state: PaymentState,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct RefundRequest {
    pub amount_paise: i64,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CashAckRequest {
    pub invoice_id: String,
    pub amount_paise: i64,
    pub party_role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CreateSupportCaseRequest {
    pub task_id: Option<String>,
    pub severity: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SupportCaseResponse {
    pub case_id: String,
    pub state: SupportCaseState,
    pub severity: String,
    pub sla_due_at: DateTime<Utc>,
    pub row_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SupportActionRequest {
    pub expected_version: i64,
    pub assignee_id: Option<String>,
    pub decision: Option<String>,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct OpsDecisionRequest {
    pub target_id: String,
    pub decision: String,
    pub reason: String,
    pub expected_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct OpsDecisionResponse {
    pub audit_id: String,
    pub target_id: String,
    pub decision: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct WebhookAckResponse {
    pub inbound_event_id: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct HealthResponse {
    pub status: String,
    pub service: String,
    pub environment: String,
    pub database: String,
}

// --- 12. Internal AI & Scoped Read Tools ---
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct InternalAiRequest {
    pub request_id: String,
    pub account_id: String,
    pub locale: String,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct InternalAiResponse {
    pub request_id: String,
    pub proposal_only: bool,
    pub business_action_executed: bool,
    pub result: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct InternalToolRequest {
    pub account_id: String,
    pub purpose: String,
    pub arguments: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct InternalToolResponse {
    pub tool_name: String,
    pub read_only: bool,
    pub data: serde_json::Value,
}
