use chrono::{DateTime, Utc};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::common::{DecimalString, QuantityMeasurement, UuidV7};
use crate::enums::{
    AvailabilityStatus, BookingState, CropSeason, Currency, DecisionGateScope, DependencyKind,
    DependencySource, FinanceReferralState, JobState, LocationPrecision, PaymentState,
    PhysicalAuthenticity, PlanStatus, PlanTaskState, PriceType, QuantityUnit, QuoteLineKind,
    QuoteState, ReceiptStatus, RiskOverlay, SeedLookupState, SkillDomain, SoilReportState,
    StorageIntakeState, SupportCaseState,
};

// ---------------------------------------------------------------------------
// Core Commercial & Planning Contracts (Requirements 2 & 4)
// ---------------------------------------------------------------------------

/// Standardized quote line carrying BOTH typed `kind` and human-readable `label`.
/// Currency amounts are always integer INR `paise` and quantities are exact decimal strings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct QuoteLine {
    pub kind: QuoteLineKind,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub rate_paise: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub quantity: Option<DecimalString>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub basis: Option<QuantityUnit>,
    pub amount_paise: i64,
}

/// Explicit evidence decision gate matching `KhetRaah_Golden_Scenario_KR-001.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DecisionGate {
    pub required_evidence_task: String,
    pub blocks_decision: String,
    pub source: DependencySource,
    pub scope: DecisionGateScope,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct TimeWindow {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct QuoteScope {
    pub operation: String,
    pub quantity: QuantityMeasurement,
    pub window: TimeWindow,
    pub timezone: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct AvailabilitySnapshot {
    pub source: String,
    pub observed_at: DateTime<Utc>,
    pub status: AvailabilityStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct QuoteSnapshot {
    pub quote_id: String,
    pub revision: u32,
    pub task_id: String,
    pub provider_ref: String,
    pub state: QuoteState,
    pub scope: QuoteScope,
    pub lines: Vec<QuoteLine>,
    pub total_paise: i64,
    pub currency: Currency,
    pub price_type: PriceType,
    pub terms_version: String,
    pub terms_hash: String,
    pub expires_at: DateTime<Utc>,
    pub availability: AvailabilitySnapshot,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ConfirmQuoteRequest {
    pub expected_revision: u32,
    pub terms_hash: String,
    pub acknowledged_total_paise: i64,
    pub plan_revision: u32,
    pub confirm_scope: String,
    pub consent_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ConfirmQuoteResponse {
    pub booking_id: String,
    pub status: BookingState,
    pub hold_expires_at: DateTime<Utc>,
    pub version: i64,
    pub provider_confirmed: bool,
    pub next: String,
}

// ---------------------------------------------------------------------------
// Explicit Booking Transition Commands (No generic PATCH status)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct BookingCommandRequest {
    pub expected_version: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub evidence_refs: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub actual_quantity: Option<QuantityMeasurement>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub proposed_window: Option<TimeWindow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct BookingTransitionResponse {
    pub booking_id: String,
    pub status: BookingState,
    pub version: i64,
    pub updated_at: DateTime<Utc>,
}

// ---------------------------------------------------------------------------
// Auth, Profile, Identity Links, Consents & Privacy (Groups 1–3)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct OtpRequest {
    pub contact: String,
    pub purpose: String,
    pub locale: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct OtpChallengeResponse {
    pub challenge_id: UuidV7,
    pub expires_at: DateTime<Utc>,
    pub remaining_attempts: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct OtpVerifyRequest {
    pub challenge_id: UuidV7,
    pub otp_code: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SessionResponse {
    pub session_id: UuidV7,
    pub account_id: UuidV7,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ProfileResponse {
    pub account_id: UuidV7,
    pub locale: String,
    pub voice_enabled: bool,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct UpdateProfileRequest {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub locale: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub voice_enabled: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct IdentityLinkRequest {
    pub channel: String,
    pub external_subject_token: String,
    pub purpose: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct IdentityLinkResponse {
    pub link_id: UuidV7,
    pub channel: String,
    pub verified: bool,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct IdentityLinkVerifyRequest {
    pub challenge_code: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ConsentGrantRequest {
    pub purpose: String,
    pub recipient_ref: String,
    pub field_scope: Vec<String>,
    pub policy_version: String,
    pub locale: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ConsentEventResponse {
    pub consent_id: UuidV7,
    pub purpose: String,
    pub recipient_ref: String,
    pub field_scope: Vec<String>,
    pub policy_version: String,
    pub active: bool,
    pub issued_at: DateTime<Utc>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub withdrawn_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PrivacyRightsRequest {
    pub request_type: String,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PrivacyRightsResponse {
    pub rights_case_id: UuidV7,
    pub request_type: String,
    pub status: String,
}

// ---------------------------------------------------------------------------
// Farms, Plots, Seasons (Group 4)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreateFarmRequest {
    pub village_code: String,
    pub location_precision: LocationPrecision,
    pub operator_is_owner: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct FarmResponse {
    pub farm_id: UuidV7,
    pub village_code: String,
    pub location_precision: LocationPrecision,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreatePlotRequest {
    pub farm_id: UuidV7,
    pub label: String,
    pub area_original: QuantityMeasurement,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct UpdatePlotRequest {
    pub expected_version: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub area_original: Option<QuantityMeasurement>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PlotResponse {
    pub plot_id: UuidV7,
    pub farm_id: UuidV7,
    pub label: String,
    pub area_original: QuantityMeasurement,
    pub area_ha: DecimalString,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreateSeasonRequest {
    pub plot_id: UuidV7,
    pub season: CropSeason,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub crop_declared: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub budget_paise: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SeasonResponse {
    pub season_id: UuidV7,
    pub plot_id: UuidV7,
    pub season: CropSeason,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub crop_declared: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub budget_paise: Option<i64>,
}

// ---------------------------------------------------------------------------
// Conversations, Jobs & Media (Groups 5–6)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PostMessageRequest {
    pub client_event_id: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub attachment_ref: Option<String>,
    pub locale: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub plan_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct AsyncJobAcceptedResponse {
    pub job_id: String,
    pub state: JobState,
    pub poll_after_ms: u32,
    pub business_action_executed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct MediaInitRequest {
    pub purpose: String,
    pub mime_type: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct MediaInitResponse {
    pub media_id: UuidV7,
    pub upload_url: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct MediaCompleteRequest {
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct MediaResponse {
    pub media_id: UuidV7,
    pub scan_status: String,
    pub mime_type: String,
    pub purpose: String,
}

// ---------------------------------------------------------------------------
// Work Plans, Revisions & Task Options (Groups 7–8)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PlanCostSummary {
    pub forecast_paise: i64,
    pub committed_paise: i64,
    pub actual_paid_paise: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub budget_paise: Option<i64>,
    pub forecast_is_estimate: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PlanTaskSummary {
    pub task_id: String,
    #[serde(rename = "type")]
    pub task_type: SkillDomain,
    pub state: PlanTaskState,
    pub risk: RiskOverlay,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub next: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub quote_delta_paise: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ProposedRevisionRef {
    pub id: String,
    pub requires_explicit_confirmation: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PlanResponse {
    pub plan_id: String,
    pub revision: u32,
    pub status: PlanStatus,
    pub cost: PlanCostSummary,
    pub tasks: Vec<PlanTaskSummary>,
    #[serde(default)]
    pub decision_gates: Vec<DecisionGate>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub proposed_revision: Option<ProposedRevisionRef>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreatePlanRequest {
    pub plot_id: UuidV7,
    pub season_id: UuidV7,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub budget_paise: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct AddPlanTaskRequest {
    pub skill: SkillDomain,
    pub operation: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub desired_start: Option<DateTime<Utc>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub desired_end: Option<DateTime<Utc>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub latest_finish: Option<DateTime<Utc>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub quantity: Option<QuantityMeasurement>,
    #[serde(default)]
    pub dependencies: Vec<TaskDependencyInput>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct TaskDependencyInput {
    pub predecessor: String,
    pub kind: DependencyKind,
    pub source: DependencySource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct AcceptPlanRevisionRequest {
    pub expected_revision: u32,
    pub revision_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct TaskOptionsQuery {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub max_radius_km: Option<DecimalString>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub sort_by: Option<String>,
}

// ---------------------------------------------------------------------------
// Provider Resources & Route Batches (Groups 11–12)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ProviderResourceRequest {
    pub organisation_id: UuidV7,
    pub name: String,
    pub category: SkillDomain,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub capacity: Option<u32>,
    pub service_zone_code: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ProviderResourceResponse {
    pub resource_id: UuidV7,
    pub organisation_id: UuidV7,
    pub name: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct AvailabilitySlotRequest {
    pub resource_id: UuidV7,
    pub window: TimeWindow,
    pub capacity: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct MaintenanceBlockRequest {
    pub machine_id: UuidV7,
    pub window: TimeWindow,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct RateCardRequest {
    pub organisation_id: UuidV7,
    pub operation: String,
    pub basis: QuantityUnit,
    pub rate_paise: i64,
    pub minimum_paise: Option<i64>,
    pub effective_from: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreateBatchRequest {
    pub asset_id: UuidV7,
    pub task_ids: Vec<String>,
    pub total_dispatch_fee_paise: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct BatchResponse {
    pub batch_id: UuidV7,
    pub asset_id: UuidV7,
    pub total_dispatch_fee_paise: i64,
    pub member_count: u8,
    pub status: String,
}

// ---------------------------------------------------------------------------
// Soil & Seed Evidence (Groups 13–14)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreateSoilReportRequest {
    pub plot_id: UuidV7,
    pub media_id: UuidV7,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub crop_declared: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SoilReportResponse {
    pub report_id: UuidV7,
    pub plot_id: UuidV7,
    pub state: SoilReportState,
    pub dose_released: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SoilCorrectionRequest {
    pub field_key: String,
    pub corrected_literal: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub corrected_unit: Option<String>,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SoilReviewDecisionRequest {
    pub decision: SoilReportState,
    pub reason: String,
    pub source_version_id: Option<UuidV7>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct BoundingBox {
    pub page: u32,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ExtractedLabelField {
    pub key: String,
    pub literal: String,
    pub confidence: f64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub region: Option<BoundingBox>,
    pub confirmed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SeedSourceAttempt {
    pub kind: String,
    pub status: String,
    pub attempted_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreateSeedCheckRequest {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub media_id: Option<UuidV7>,
    pub lot_label: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub declared_germination_percent: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SeedCheckResponse {
    pub check_id: String,
    pub status: SeedLookupState,
    pub label_fields: Vec<ExtractedLabelField>,
    pub authoritative_match: bool,
    pub physical_authenticity: PhysicalAuthenticity,
    pub source: SeedSourceAttempt,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub next: Option<String>,
}

// ---------------------------------------------------------------------------
// Warehouses, Receipts, Finance & Payments (Groups 15–17)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct WarehouseOptionResponse {
    pub warehouse_id: UuidV7,
    pub name: String,
    pub capacity_fresh: bool,
    pub inquiry_only: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreateIntakeRequest {
    pub warehouse_id: UuidV7,
    pub commodity: String,
    pub declared_quantity: QuantityMeasurement,
    pub requested_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct IntakeOrderResponse {
    pub intake_id: UuidV7,
    pub warehouse_id: UuidV7,
    pub state: StorageIntakeState,
    pub declared_quantity: QuantityMeasurement,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub measured_kg: Option<DecimalString>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct OfficialReceiptResponse {
    pub receipt_id: UuidV7,
    pub repository_id: String,
    pub receipt_ref: String,
    pub status: ReceiptStatus,
    pub verified_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct LenderOfferResponse {
    pub offer_id: String,
    pub offer_version: u32,
    pub regulated_entity_ref: String,
    pub amount_paise: i64,
    pub tenor_days: u32,
    pub apr_bps: u32,
    pub kfs_hash: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreateReferralRequest {
    pub receipt_id: String,
    pub offer_id: String,
    pub offer_version: u32,
    pub consent_id: String,
    pub recipient_ref: String,
    pub acknowledge_offer_terms_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ReferralResponse {
    pub referral_id: String,
    pub status: FinanceReferralState,
    pub partner_confirmed: bool,
    pub funds_handled_by_platform: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PaymentCheckoutRequest {
    pub invoice_id: UuidV7,
    pub amount_paise: i64,
    pub currency: Currency,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct PaymentResponse {
    pub payment_id: UuidV7,
    pub invoice_id: UuidV7,
    pub amount_paise: i64,
    pub currency: Currency,
    pub status: PaymentState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct RefundRequest {
    pub amount_paise: i64,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CashAckRequest {
    pub invoice_id: UuidV7,
    pub amount_paise: i64,
    pub actor_role: String,
}

// ---------------------------------------------------------------------------
// Support, Ops, Webhooks, Health & Internal AI (Groups 18–22)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CreateSupportCaseRequest {
    pub subject: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub booking_id: Option<UuidV7>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SupportCaseResponse {
    pub case_id: UuidV7,
    pub status: SupportCaseState,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct SupportActionRequest {
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub assignee_id: Option<UuidV7>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct OpsDecisionRequest {
    pub target_id: String,
    pub decision: String,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct OpsAuditEntry {
    pub audit_id: UuidV7,
    pub actor_ref: String,
    pub action: String,
    pub occurred_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct WebhookAckResponse {
    pub inbound_event_id: UuidV7,
    pub deduplicated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct HealthStatusResponse {
    pub status: String,
    pub dependencies: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct InternalAiRequest {
    pub request_id: UuidV7,
    pub account_id: UuidV7,
    pub locale: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub media_ref: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct InternalToolRequest {
    pub request_id: UuidV7,
    pub account_id: UuidV7,
    pub purpose: String,
    pub arguments: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct InternalToolResponse {
    pub tool_name: String,
    pub read_only: bool,
    pub data: serde_json::Value,
}
