use std::fmt;
use std::str::FromStr;

use khetraah_contracts::DomainError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PlanStatus {
    Draft,
    Validated,
    PartiallyCommitted,
    Committed,
    Completed,
    Cancelled,
}

impl PlanStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "DRAFT",
            Self::Validated => "VALIDATED",
            Self::PartiallyCommitted => "PARTIALLY_COMMITTED",
            Self::Committed => "COMMITTED",
            Self::Completed => "COMPLETED",
            Self::Cancelled => "CANCELLED",
        }
    }
}

impl fmt::Display for PlanStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TaskState {
    Draft,
    NeedsDetail,
    ReadyToSearch,
    AwaitingFarmer,
    AwaitingProvider,
    Confirmed,
    InService,
    CompletionPending,
    Completed,
    Cancelled,
    NotAvailable,
    ReviewPending,
    NeedsCorrection,
}

impl TaskState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "DRAFT",
            Self::NeedsDetail => "NEEDS_DETAIL",
            Self::ReadyToSearch => "READY_TO_SEARCH",
            Self::AwaitingFarmer => "AWAITING_FARMER",
            Self::AwaitingProvider => "AWAITING_PROVIDER",
            Self::Confirmed => "CONFIRMED",
            Self::InService => "IN_SERVICE",
            Self::CompletionPending => "COMPLETION_PENDING",
            Self::Completed => "COMPLETED",
            Self::Cancelled => "CANCELLED",
            Self::NotAvailable => "NOT_AVAILABLE",
            Self::ReviewPending => "REVIEW_PENDING",
            Self::NeedsCorrection => "NEEDS_CORRECTION",
        }
    }

    pub fn validate_draft(self) -> Result<Self, DomainError> {
        match self {
            Self::Draft | Self::NeedsDetail => Ok(Self::ReadyToSearch),
            other => Err(DomainError::InvalidTransition(format!(
                "cannot validate_draft from task state {}",
                other.as_str()
            ))),
        }
    }
}

impl FromStr for TaskState {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "DRAFT" => Ok(Self::Draft),
            "NEEDS_DETAIL" => Ok(Self::NeedsDetail),
            "READY_TO_SEARCH" => Ok(Self::ReadyToSearch),
            "AWAITING_FARMER" => Ok(Self::AwaitingFarmer),
            "AWAITING_PROVIDER" => Ok(Self::AwaitingProvider),
            "CONFIRMED" => Ok(Self::Confirmed),
            "IN_SERVICE" => Ok(Self::InService),
            "COMPLETION_PENDING" => Ok(Self::CompletionPending),
            "COMPLETED" => Ok(Self::Completed),
            "CANCELLED" => Ok(Self::Cancelled),
            "NOT_AVAILABLE" => Ok(Self::NotAvailable),
            "REVIEW_PENDING" => Ok(Self::ReviewPending),
            "NEEDS_CORRECTION" => Ok(Self::NeedsCorrection),
            _ => Err(DomainError::Validation(format!("unknown task state: {s}"))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RiskOverlay {
    None,
    SupplyRisk,
    PredecessorRisk,
    SourceStale,
    SourceUncertain,
    DeadlineRisk,
    BudgetRisk,
    SafetyReview,
}

impl RiskOverlay {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "NONE",
            Self::SupplyRisk => "SUPPLY_RISK",
            Self::PredecessorRisk => "PREDECESSOR_RISK",
            Self::SourceStale => "SOURCE_STALE",
            Self::SourceUncertain => "SOURCE_UNCERTAIN",
            Self::DeadlineRisk => "DEADLINE_RISK",
            Self::BudgetRisk => "BUDGET_RISK",
            Self::SafetyReview => "SAFETY_REVIEW",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BookingStatus {
    AwaitingProvider,
    Confirmed,
    Declined,
    Expired,
    InService,
    CompletionPending,
    Completed,
    Cancelled,
    RevisionPending,
    Disputed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BookingEvent {
    Accept,
    Decline,
    Expire,
    StartService,
    SubmitCompletion,
    AcknowledgeCompletion,
    ReportBreakdown,
    Cancel,
    RequestReschedule,
    OpenDispute,
}

impl BookingStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::AwaitingProvider => "AWAITING_PROVIDER",
            Self::Confirmed => "CONFIRMED",
            Self::Declined => "DECLINED",
            Self::Expired => "EXPIRED",
            Self::InService => "IN_SERVICE",
            Self::CompletionPending => "COMPLETION_PENDING",
            Self::Completed => "COMPLETED",
            Self::Cancelled => "CANCELLED",
            Self::RevisionPending => "REVISION_PENDING",
            Self::Disputed => "DISPUTED",
        }
    }

    pub fn transition(self, event: BookingEvent) -> Result<Self, DomainError> {
        match (self, event) {
            (Self::AwaitingProvider, BookingEvent::Accept) => Ok(Self::Confirmed),
            (Self::AwaitingProvider, BookingEvent::Decline) => Ok(Self::Declined),
            (Self::AwaitingProvider, BookingEvent::Expire) => Ok(Self::Expired),
            (Self::AwaitingProvider, BookingEvent::Cancel) => Ok(Self::Cancelled),
            (Self::Confirmed, BookingEvent::StartService) => Ok(Self::InService),
            (Self::Confirmed, BookingEvent::RequestReschedule) => Ok(Self::RevisionPending),
            (Self::Confirmed, BookingEvent::ReportBreakdown) => Ok(Self::Cancelled),
            (Self::Confirmed, BookingEvent::Cancel) => Ok(Self::Cancelled),
            (Self::InService, BookingEvent::SubmitCompletion) => Ok(Self::CompletionPending),
            (Self::InService, BookingEvent::ReportBreakdown) => Ok(Self::CompletionPending),
            (Self::CompletionPending, BookingEvent::AcknowledgeCompletion) => Ok(Self::Completed),
            (
                Self::Confirmed | Self::InService | Self::CompletionPending | Self::Completed,
                BookingEvent::OpenDispute,
            ) => Ok(Self::Disputed),
            (from, ev) => Err(DomainError::InvalidTransition(format!(
                "booking cannot apply {ev:?} from state {}",
                from.as_str()
            ))),
        }
    }
}

impl FromStr for BookingStatus {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "AWAITING_PROVIDER" => Ok(Self::AwaitingProvider),
            "CONFIRMED" => Ok(Self::Confirmed),
            "DECLINED" => Ok(Self::Declined),
            "EXPIRED" => Ok(Self::Expired),
            "IN_SERVICE" => Ok(Self::InService),
            "COMPLETION_PENDING" => Ok(Self::CompletionPending),
            "COMPLETED" => Ok(Self::Completed),
            "CANCELLED" => Ok(Self::Cancelled),
            "REVISION_PENDING" => Ok(Self::RevisionPending),
            "DISPUTED" => Ok(Self::Disputed),
            _ => Err(DomainError::Validation(format!(
                "unknown booking status: {s}"
            ))),
        }
    }
}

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
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Held => "HELD",
            Self::Confirmed => "CONFIRMED",
            Self::InService => "IN_SERVICE",
            Self::Maintenance => "MAINTENANCE",
            Self::Released => "RELEASED",
            Self::Expired => "EXPIRED",
        }
    }

    pub fn confirm(self) -> Result<Self, DomainError> {
        match self {
            Self::Held => Ok(Self::Confirmed),
            other => Err(DomainError::InvalidTransition(format!(
                "cannot confirm machine claim from {}",
                other.as_str()
            ))),
        }
    }

    pub fn expire(self) -> Result<Self, DomainError> {
        match self {
            Self::Held => Ok(Self::Expired),
            other => Err(DomainError::InvalidTransition(format!(
                "cannot expire machine claim from {}",
                other.as_str()
            ))),
        }
    }

    pub fn release(self) -> Result<Self, DomainError> {
        match self {
            Self::Held | Self::Confirmed | Self::InService => Ok(Self::Released),
            other => Err(DomainError::InvalidTransition(format!(
                "cannot release machine claim from {}",
                other.as_str()
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AllocationState {
    Active,
    Released,
}

impl AllocationState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Active => "ACTIVE",
            Self::Released => "RELEASED",
        }
    }

    /// Single-release transition guard: an allocation can only be released once.
    pub fn release(self) -> Result<Self, DomainError> {
        match self {
            Self::Active => Ok(Self::Released),
            Self::Released => Err(DomainError::InvalidTransition(
                "labour allocation already released".to_string(),
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn booking_state_machine_enforces_valid_transitions() {
        let s = BookingStatus::AwaitingProvider
            .transition(BookingEvent::Accept)
            .unwrap();
        assert_eq!(s, BookingStatus::Confirmed);

        let broken = s.transition(BookingEvent::ReportBreakdown).unwrap();
        assert_eq!(broken, BookingStatus::Cancelled);

        assert!(BookingStatus::Cancelled
            .transition(BookingEvent::Accept)
            .is_err());
    }

    #[test]
    fn labour_allocation_releases_exactly_once() {
        let released = AllocationState::Active.release().unwrap();
        assert_eq!(released, AllocationState::Released);
        assert!(released.release().is_err());
    }
}
