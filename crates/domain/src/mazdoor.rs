use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

use crate::yantra::{BookingStatus, QuoteLine};

/// Crew capacity ledger for a specific crew + calendar date.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CrewCapacitySlot {
    pub crew_id: String,
    pub work_date: NaiveDate,
    pub capacity: u32,
    pub reserved: u32,
}

impl CrewCapacitySlot {
    pub fn remaining(&self) -> u32 {
        self.capacity.saturating_sub(self.reserved)
    }

    pub fn try_reserve(&mut self, workers: u32) -> Result<(), MazdoorError> {
        if workers == 0 {
            return Err(MazdoorError::InvalidWorkerCount);
        }
        if self.reserved + workers > self.capacity {
            return Err(MazdoorError::InsufficientCapacity {
                requested: workers,
                available: self.remaining(),
            });
        }
        self.reserved += workers;
        Ok(())
    }

    pub fn release(&mut self, workers: u32) {
        self.reserved = self.reserved.saturating_sub(workers);
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LabourQuote {
    pub id: Uuid,
    pub revision: u32,
    pub crew_id: String,
    pub operation: String,
    pub plot_label: String,
    pub work_date: NaiveDate,
    pub worker_count: u32,
    pub lines: Vec<QuoteLine>,
    pub total_paise: i64,
    pub currency: String,
    pub price_type: String,
    pub terms_hash: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LabourBooking {
    pub id: Uuid,
    pub quote_id: Uuid,
    pub farmer_account_id: Uuid,
    pub crew_id: String,
    pub operation: String,
    pub plot_label: String,
    pub work_date: NaiveDate,
    pub worker_count: u32,
    pub total_paise: i64,
    pub status: BookingStatus,
    pub provider_confirmed: bool,
    pub allocation_released: bool,
    pub consent_id: String,
    pub version: u64,
    pub farmer_completed_ack: bool,
    pub provider_completed_ack: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CreateLabourQuoteRequest {
    pub crew_id: String,
    pub operation: String,
    pub plot_label: String,
    pub work_date: NaiveDate,
    pub worker_count: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConfirmLabourQuoteRequest {
    pub farmer_account_id: Uuid,
    pub expected_revision: u32,
    pub terms_hash: String,
    pub acknowledged_total_paise: i64,
    pub consent_id: String,
    pub idempotency_key: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum MazdoorError {
    #[error("crew {0} is not verified or not found")]
    CrewNotEligible(String),
    #[error("crew does not support operation {0}")]
    UnsupportedOperation(String),
    #[error("worker count must be at least 1")]
    InvalidWorkerCount,
    #[error("insufficient crew capacity: requested {requested}, available {available}")]
    InsufficientCapacity { requested: u32, available: u32 },
    #[error("quote {0} not found")]
    QuoteNotFound(Uuid),
    #[error("quote has expired")]
    QuoteExpired,
    #[error("quote terms or revision mismatch")]
    TermsMismatch,
    #[error("idempotency key reused with different request parameters")]
    IdempotencyKeyReused,
    #[error("booking {0} not found")]
    BookingNotFound(Uuid),
    #[error("invalid booking state transition")]
    InvalidTransition,
}

pub fn build_labour_quote(
    crew: &crate::onboarding::CrewLead,
    req: &CreateLabourQuoteRequest,
    now: DateTime<Utc>,
) -> Result<LabourQuote, MazdoorError> {
    if req.worker_count == 0 {
        return Err(MazdoorError::InvalidWorkerCount);
    }
    if req.worker_count > crew.adult_worker_capacity {
        return Err(MazdoorError::InsufficientCapacity {
            requested: req.worker_count,
            available: crew.adult_worker_capacity,
        });
    }
    if !crew
        .skills
        .iter()
        .any(|s| s.eq_ignore_ascii_case(&req.operation))
    {
        return Err(MazdoorError::UnsupportedOperation(req.operation.clone()));
    }

    let wage_amount = crew.daily_wage_paise * i64::from(req.worker_count);
    let total_paise = wage_amount + crew.transport_fee_paise + crew.service_fee_paise;
    let terms_hash = format!(
        "mazdoor-{}-{}-{}-{}",
        crew.id, req.operation, total_paise, req.work_date
    );

    Ok(LabourQuote {
        id: Uuid::new_v4(),
        revision: 1,
        crew_id: crew.id.clone(),
        operation: req.operation.to_uppercase(),
        plot_label: req.plot_label.clone(),
        work_date: req.work_date,
        worker_count: req.worker_count,
        lines: vec![
            QuoteLine {
                label: "Crew wages".to_string(),
                rate_paise: Some(crew.daily_wage_paise),
                quantity: Some(req.worker_count.to_string()),
                basis: Some("worker_day".to_string()),
                amount_paise: wage_amount,
            },
            QuoteLine {
                label: "Crew transport".to_string(),
                rate_paise: None,
                quantity: None,
                basis: None,
                amount_paise: crew.transport_fee_paise,
            },
            QuoteLine {
                label: "Service fee".to_string(),
                rate_paise: None,
                quantity: None,
                basis: None,
                amount_paise: crew.service_fee_paise,
            },
        ],
        total_paise,
        currency: "INR".to_string(),
        price_type: "FIXED".to_string(),
        terms_hash,
        expires_at: now + Duration::hours(2),
    })
}
