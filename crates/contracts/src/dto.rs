use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthResponse {
    pub status: String,
    pub service: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateConsentRequest {
    pub subject_account_id: Uuid,
    pub actor_account_id: Uuid,
    pub purpose: String,
    pub recipient_ref: String,
    pub field_scope: Vec<String>,
    pub policy_version: String,
    pub locale: String,
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConsentResponse {
    pub consent_id: Uuid,
    pub event_kind: String,
    pub purpose: String,
    pub scope_hash: String,
    pub issued_at: DateTime<Utc>,
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfirmQuoteRequest {
    pub actor_account_id: Uuid,
    pub expected_revision: i32,
    pub terms_hash: String,
    pub acknowledged_total_paise: i64,
    pub plan_revision: i32,
    pub confirm_scope: String,
    pub consent_id: Uuid,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConfirmQuoteResponse {
    pub booking_id: Uuid,
    pub status: String,
    pub hold_expires_at: DateTime<Utc>,
    pub version: i64,
    pub provider_confirmed: bool,
    pub next: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookingActionRequest {
    pub actor_ref: String,
    pub expected_version: i64,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookingActionResponse {
    pub booking_id: Uuid,
    pub status: String,
    pub provider_confirmed: bool,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuoteLineDto {
    pub kind: String,
    pub rate_paise: Option<i64>,
    pub quantity: Option<Decimal>,
    pub basis: Option<String>,
    pub amount_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuoteResponse {
    pub quote_id: Uuid,
    pub external_key: Option<String>,
    pub revision: i32,
    pub task_id: Uuid,
    pub provider_id: Uuid,
    pub state: String,
    pub price_type: String,
    pub window_start: DateTime<Utc>,
    pub window_end: DateTime<Utc>,
    pub lines: Vec<QuoteLineDto>,
    pub total_paise: i64,
    pub currency: String,
    pub terms_version: String,
    pub terms_hash: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanCostSummary {
    pub forecast_paise: i64,
    pub committed_paise: i64,
    pub actual_paid_paise: i64,
    pub budget_paise: i64,
    pub forecast_is_estimate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanTaskSummary {
    pub task_id: Uuid,
    pub external_key: String,
    pub skill: String,
    pub operation: String,
    pub state: String,
    pub risk: String,
    pub current_booking_id: Option<Uuid>,
    pub quote_delta_paise: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProposedRevisionSummary {
    pub revision_id: Uuid,
    pub revision_number: i32,
    pub forecast_paise: i64,
    pub committed_paise: i64,
    pub requires_explicit_confirmation: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanSummaryResponse {
    pub plan_id: Uuid,
    pub revision: i32,
    pub status: String,
    pub cost: PlanCostSummary,
    pub tasks: Vec<PlanTaskSummary>,
    pub proposed_revision: Option<ProposedRevisionSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InboundEventRequest {
    pub provider: String,
    pub external_id: String,
    pub event_type: String,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InboundEventAck {
    pub event_id: Uuid,
    pub status: String,
    pub deduplicated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SoilEvaluateRequest {
    pub sample_plot: String,
    pub crop_declared: String,
    pub nitrogen_qualifier: Option<String>,
    pub phosphorus_literal: String,
    pub phosphorus_unit: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SoilEvaluateResponse {
    pub state: String,
    pub dose_released: bool,
    pub recommendation_dose: Option<String>,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeedEvaluateRequest {
    pub lot_label: String,
    pub declared_germination_percent: Option<u8>,
    pub authorized_source_mode: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeedEvaluateResponse {
    pub state: String,
    pub seed_genuine_claim: bool,
    pub physical_authenticity: String,
    pub next: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WarehouseEvaluateRequest {
    pub declared_value: Decimal,
    pub declared_unit: String,
    pub capacity_freshness: String,
    pub official_receipt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WarehouseEvaluateResponse {
    pub normalized_kg: Decimal,
    pub action: String,
    pub receipt_verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinanceReferralRequest {
    pub regulated_partner_approved: bool,
    pub verified_receipt: bool,
    pub has_valid_consent: bool,
    pub has_kfs_and_offer: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FinanceReferralResponse {
    pub action: String,
    pub outbound_referrals: u32,
    pub finance_claim: Option<String>,
}
