use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum MachineClaimState {
    Held,
    Confirmed,
    InService,
    Maintenance,
    Released,
    Expired,
}

impl MachineClaimState {
    pub fn is_active(&self) -> bool {
        matches!(
            self,
            MachineClaimState::Held
                | MachineClaimState::Confirmed
                | MachineClaimState::InService
                | MachineClaimState::Maintenance
        )
    }
}

/// Non-overlapping [start, end) interval claim for a machine including travel buffer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineClaim {
    pub id: Uuid,
    pub machine_id: String,
    pub booking_id: Option<Uuid>,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    pub state: MachineClaimState,
    pub expires_at: Option<DateTime<Utc>>,
}

impl MachineClaim {
    /// Half-open [start, end) overlap check. Touching boundaries do not overlap.
    pub fn overlaps(&self, start: DateTime<Utc>, end: DateTime<Utc>) -> bool {
        self.start < end && start < self.end
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QuoteLine {
    pub label: String,
    pub rate_paise: Option<i64>,
    pub quantity: Option<String>,
    pub basis: Option<String>,
    pub amount_paise: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineQuote {
    pub id: Uuid,
    pub revision: u32,
    pub provider_id: String,
    pub asset_id: String,
    pub operation: String,
    pub plot_label: String,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    pub travel_buffer_minutes: i64,
    pub lines: Vec<QuoteLine>,
    pub total_paise: i64,
    pub currency: String,
    pub price_type: String,
    pub terms_hash: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BookingStatus {
    AwaitingProvider,
    Confirmed,
    Cancelled,
    Completed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineBooking {
    pub id: Uuid,
    pub quote_id: Uuid,
    pub claim_id: Uuid,
    pub farmer_account_id: Uuid,
    pub provider_id: String,
    pub operation: String,
    pub plot_label: String,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    pub total_paise: i64,
    pub status: BookingStatus,
    pub provider_confirmed: bool,
    pub consent_id: String,
    pub version: u64,
    pub farmer_completed_ack: bool,
    pub provider_completed_ack: bool,
    pub breakdown_reason: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CreateMachineQuoteRequest {
    pub provider_id: String,
    pub operation: String,
    pub plot_label: String,
    pub start: DateTime<Utc>,
    pub hours: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConfirmMachineQuoteRequest {
    pub farmer_account_id: Uuid,
    pub expected_revision: u32,
    pub terms_hash: String,
    pub acknowledged_total_paise: i64,
    pub consent_id: String,
    pub idempotency_key: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum YantraError {
    #[error("machinery provider {0} is not verified or not found")]
    ProviderNotEligible(String),
    #[error("provider does not support operation {0}")]
    UnsupportedOperation(String),
    #[error("duration hours must be between 1 and 12")]
    InvalidDuration,
    #[error("quote {0} not found")]
    QuoteNotFound(Uuid),
    #[error("quote has expired")]
    QuoteExpired,
    #[error("quote terms or revision mismatch; re-review required")]
    TermsMismatch,
    #[error("requested machine slot conflicts with an active claim or travel buffer")]
    SlotConflict,
    #[error("idempotency key reused with different request parameters")]
    IdempotencyKeyReused,
    #[error("booking {0} not found")]
    BookingNotFound(Uuid),
    #[error("invalid booking state transition")]
    InvalidTransition,
}

pub fn build_machine_quote(
    provider: &crate::onboarding::MachineryProvider,
    req: &CreateMachineQuoteRequest,
    now: DateTime<Utc>,
) -> Result<MachineQuote, YantraError> {
    if req.hours == 0 || req.hours > 12 {
        return Err(YantraError::InvalidDuration);
    }
    if !provider
        .operations
        .iter()
        .any(|op| op.eq_ignore_ascii_case(&req.operation))
    {
        return Err(YantraError::UnsupportedOperation(req.operation.clone()));
    }
    let equipment_amount = provider.hourly_rate_paise * i64::from(req.hours);
    let total_paise = equipment_amount + provider.transport_fee_paise + provider.service_fee_paise;
    let id = Uuid::new_v4();
    let end = req.start + Duration::hours(i64::from(req.hours));
    let terms_hash = format!(
        "yantra-{}-{}-{}-{}",
        provider.id,
        req.operation,
        total_paise,
        req.start.timestamp()
    );

    Ok(MachineQuote {
        id,
        revision: 1,
        provider_id: provider.id.clone(),
        asset_id: provider.asset_id.clone(),
        operation: req.operation.to_uppercase(),
        plot_label: req.plot_label.clone(),
        start: req.start,
        end,
        travel_buffer_minutes: provider.travel_buffer_minutes,
        lines: vec![
            QuoteLine {
                label: "Equipment + operator".to_string(),
                rate_paise: Some(provider.hourly_rate_paise),
                quantity: Some(req.hours.to_string()),
                basis: Some("hour".to_string()),
                amount_paise: equipment_amount,
            },
            QuoteLine {
                label: "Transport".to_string(),
                rate_paise: None,
                quantity: None,
                basis: None,
                amount_paise: provider.transport_fee_paise,
            },
            QuoteLine {
                label: "Service fee".to_string(),
                rate_paise: None,
                quantity: None,
                basis: None,
                amount_paise: provider.service_fee_paise,
            },
        ],
        total_paise,
        currency: "INR".to_string(),
        price_type: "ESTIMATE".to_string(),
        terms_hash,
        expires_at: now + Duration::hours(2),
    })
}
