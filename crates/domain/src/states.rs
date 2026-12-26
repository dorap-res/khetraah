use serde::{Deserialize, Serialize};
use thiserror::Error;
use utoipa::ToSchema;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum TransitionError {
    #[error("invalid state transition from {from} on event {event}")]
    InvalidTransition { from: String, event: String },
    #[error("optimistic concurrency conflict: expected version {expected}, actual {actual}")]
    VersionConflict { expected: i64, actual: i64 },
}

fn check_version(expected: i64, current: i64) -> Result<i64, TransitionError> {
    if expected != current {
        return Err(TransitionError::VersionConflict {
            expected,
            actual: current,
        });
    }
    Ok(current + 1)
}

// ============================================================================
// Risk Overlay (coexists with confirmed state; never auto-cancels)
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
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
    UnknownEnd,
}

// ============================================================================
// Plan & Plan Task State Machine
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PlanStatus {
    Draft,
    Proposed,
    PartiallyCommitted,
    AllCommitted,
    Completed,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PlanTaskState {
    Draft,
    NeedsDetail,
    ReadyToSearch,
    AwaitingFarmer,
    NotAvailable,
    AwaitingProvider,
    Confirmed,
    InService,
    CompletionPending,
    Completed,
    Cancelled,
    ReviewPending,
    Disputed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PlanTaskEvent {
    ValidateDraft,
    OptionsAvailable,
    NoOptionsAvailable,
    FarmerConfirmedQuote,
    ProviderAccepted,
    ProviderDeclinedOrExpired,
    StartService,
    SubmitWorkEvidence,
    BothPartiesAcknowledged,
    Cancel,
    OpenDispute,
}

impl PlanTaskState {
    pub fn transition(
        self,
        event: PlanTaskEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::Draft | Self::NeedsDetail, PlanTaskEvent::ValidateDraft) => Self::ReadyToSearch,
            (Self::ReadyToSearch, PlanTaskEvent::OptionsAvailable) => Self::AwaitingFarmer,
            (Self::ReadyToSearch, PlanTaskEvent::NoOptionsAvailable) => Self::NotAvailable,
            (Self::AwaitingFarmer, PlanTaskEvent::FarmerConfirmedQuote) => Self::AwaitingProvider,
            (Self::AwaitingProvider, PlanTaskEvent::ProviderAccepted) => Self::Confirmed,
            (Self::AwaitingProvider, PlanTaskEvent::ProviderDeclinedOrExpired) => {
                Self::AwaitingFarmer
            }
            (Self::Confirmed, PlanTaskEvent::StartService) => Self::InService,
            (Self::InService, PlanTaskEvent::SubmitWorkEvidence) => Self::CompletionPending,
            (Self::CompletionPending, PlanTaskEvent::BothPartiesAcknowledged) => Self::Completed,
            (Self::Confirmed | Self::InService | Self::AwaitingProvider, PlanTaskEvent::Cancel) => {
                Self::Cancelled
            }
            (
                Self::Confirmed | Self::InService | Self::CompletionPending,
                PlanTaskEvent::OpenDispute,
            ) => Self::Disputed,
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

// ============================================================================
// Booking State Machine (Buildbook Section 3)
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BookingState {
    Quoted,
    Held,
    AwaitProvider,
    Confirmed,
    Expired,
    Declined,
    RevisionPending,
    InService,
    CompletionPending,
    Completed,
    Cancelled,
    Disputed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BookingEvent {
    ConfirmQuote,
    Accept,
    Expire,
    Decline,
    Reschedule,
    BreakdownCancel,
    BreakdownPartialCompletion,
    ArriveStart,
    SubmitWorkEvidence,
    AcknowledgeBothParties,
    Dispute,
}

impl BookingState {
    pub fn transition(
        self,
        event: BookingEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::Quoted, BookingEvent::ConfirmQuote) => Self::AwaitProvider,
            (Self::Held, BookingEvent::ConfirmQuote) => Self::AwaitProvider,
            (Self::AwaitProvider, BookingEvent::Accept) => Self::Confirmed,
            (Self::AwaitProvider, BookingEvent::Expire) => Self::Expired,
            (Self::AwaitProvider, BookingEvent::Decline) => Self::Declined,
            (Self::Confirmed, BookingEvent::Reschedule) => Self::RevisionPending,
            (Self::Confirmed | Self::InService, BookingEvent::BreakdownCancel) => Self::Cancelled,
            (Self::InService, BookingEvent::BreakdownPartialCompletion) => Self::CompletionPending,
            (Self::Confirmed, BookingEvent::ArriveStart) => Self::InService,
            (Self::InService, BookingEvent::SubmitWorkEvidence) => Self::CompletionPending,
            (Self::CompletionPending, BookingEvent::AcknowledgeBothParties) => Self::Completed,
            (
                Self::Confirmed | Self::InService | Self::CompletionPending,
                BookingEvent::Dispute,
            ) => Self::Disputed,
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

// ============================================================================
// Capacity & Quote Enums
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum MachineClaimState {
    Held,
    Confirmed,
    InService,
    Maintenance,
    Released,
    Expired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LabourAllocationState {
    Held,
    Active,
    Released,
    Expired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum QuoteState {
    Offered,
    Held,
    Accepted,
    Expired,
    Superseded,
    Declined,
}

// ============================================================================
// Soil Report State Machine
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SoilReportState {
    Uploaded,
    Scanned,
    Extracted,
    NeedsCorrection,
    ReviewPending,
    Approved,
    Incomplete,
    Rejected,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SoilEvent {
    ScanClean,
    ScanFailed,
    ExtractionCompleted,
    AmbiguousUnitDetected,
    SubmitForReview,
    Approve,
    MarkIncomplete,
    Reject,
}

impl SoilReportState {
    pub fn transition(
        self,
        event: SoilEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::Uploaded, SoilEvent::ScanClean) => Self::Scanned,
            (Self::Uploaded | Self::Scanned, SoilEvent::ScanFailed) => Self::Failed,
            (Self::Scanned, SoilEvent::ExtractionCompleted) => Self::Extracted,
            (Self::Scanned | Self::Extracted, SoilEvent::AmbiguousUnitDetected) => {
                Self::NeedsCorrection
            }
            (Self::Extracted | Self::NeedsCorrection, SoilEvent::SubmitForReview) => {
                Self::ReviewPending
            }
            (Self::ReviewPending, SoilEvent::Approve) => Self::Approved,
            (Self::ReviewPending, SoilEvent::MarkIncomplete) => Self::Incomplete,
            (Self::ReviewPending, SoilEvent::Reject) => Self::Rejected,
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

// ============================================================================
// Seed Check State Machine (no "GENUINE" state ever exists)
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SeedCheckState {
    Extracted,
    LookupPending,
    MatchFound,
    Mismatch,
    NoRecord,
    SourceUnavailable,
    Unreadable,
    ReviewPending,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SeedEvent {
    StartLookup,
    RecordMatch,
    RecordMismatch,
    RecordNotFound,
    MarkSourceUnavailable,
    MarkUnreadable,
    EscalateReview,
}

impl SeedCheckState {
    pub fn transition(
        self,
        event: SeedEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::Extracted | Self::SourceUnavailable, SeedEvent::StartLookup) => {
                Self::LookupPending
            }
            (Self::LookupPending, SeedEvent::RecordMatch) => Self::MatchFound,
            (Self::LookupPending, SeedEvent::RecordMismatch) => Self::Mismatch,
            (Self::LookupPending, SeedEvent::RecordNotFound) => Self::NoRecord,
            (Self::LookupPending, SeedEvent::MarkSourceUnavailable) => Self::SourceUnavailable,
            (Self::Extracted | Self::LookupPending, SeedEvent::MarkUnreadable) => Self::Unreadable,
            (
                Self::Mismatch | Self::NoRecord | Self::SourceUnavailable | Self::Unreadable,
                SeedEvent::EscalateReview,
            ) => Self::ReviewPending,
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

// ============================================================================
// Storage Intake & Official Receipt State Machines
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum StorageIntakeState {
    Requested,
    AppointmentConfirmed,
    Arrived,
    Assayed,
    DepositAccepted,
    DepositRejected,
    Stored,
    Released,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum StorageIntakeEvent {
    ConfirmAppointment,
    MarkArrived,
    RecordAssay,
    AcceptDeposit,
    RejectDeposit,
    MarkStored,
    Release,
}

impl StorageIntakeState {
    pub fn transition(
        self,
        event: StorageIntakeEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::Requested, StorageIntakeEvent::ConfirmAppointment) => Self::AppointmentConfirmed,
            (Self::AppointmentConfirmed, StorageIntakeEvent::MarkArrived) => Self::Arrived,
            (Self::Arrived, StorageIntakeEvent::RecordAssay) => Self::Assayed,
            (Self::Assayed, StorageIntakeEvent::AcceptDeposit) => Self::DepositAccepted,
            (Self::Assayed, StorageIntakeEvent::RejectDeposit) => Self::DepositRejected,
            (Self::DepositAccepted, StorageIntakeEvent::MarkStored) => Self::Stored,
            (Self::Stored, StorageIntakeEvent::Release) => Self::Released,
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OfficialReceiptState {
    ReceiptPending,
    SourceIssued,
    Verified,
    Pledged,
    Unpledged,
    Invalid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReceiptEvent {
    RecordSourceIssued,
    VerifyFromRepository,
    MarkPledged,
    MarkUnpledged,
    Invalidate,
}

impl OfficialReceiptState {
    pub fn transition(
        self,
        event: ReceiptEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::ReceiptPending, ReceiptEvent::RecordSourceIssued) => Self::SourceIssued,
            (Self::ReceiptPending | Self::SourceIssued, ReceiptEvent::VerifyFromRepository) => {
                Self::Verified
            }
            (Self::Verified | Self::Unpledged, ReceiptEvent::MarkPledged) => Self::Pledged,
            (Self::Pledged, ReceiptEvent::MarkUnpledged) => Self::Unpledged,
            (
                Self::ReceiptPending | Self::SourceIssued | Self::Verified | Self::Unpledged,
                ReceiptEvent::Invalidate,
            ) => Self::Invalid,
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

// ============================================================================
// Finance Referral State Machine
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FinanceReferralState {
    Draft,
    Consented,
    SubmissionPending,
    Submitted,
    DeliveryUnknown,
    PartnerReview,
    MoreInfo,
    Sanctioned,
    Declined,
    WithdrawalRequested,
    Disbursed,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FinanceEvent {
    RecordConsent,
    QueueSubmission,
    MarkSubmitted,
    MarkDeliveryUnknown,
    EnterPartnerReview,
    RequestMoreInfo,
    PartnerSanctioned,
    PartnerDeclined,
    RequestWithdrawal,
    PartnerDisbursed,
    Close,
}

impl FinanceReferralState {
    pub fn transition(
        self,
        event: FinanceEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::Draft, FinanceEvent::RecordConsent) => Self::Consented,
            (Self::Consented, FinanceEvent::QueueSubmission) => Self::SubmissionPending,
            (Self::SubmissionPending | Self::DeliveryUnknown, FinanceEvent::MarkSubmitted) => {
                Self::Submitted
            }
            (Self::SubmissionPending, FinanceEvent::MarkDeliveryUnknown) => Self::DeliveryUnknown,
            (Self::Submitted | Self::MoreInfo, FinanceEvent::EnterPartnerReview) => {
                Self::PartnerReview
            }
            (Self::PartnerReview, FinanceEvent::RequestMoreInfo) => Self::MoreInfo,
            (Self::PartnerReview, FinanceEvent::PartnerSanctioned) => Self::Sanctioned,
            (Self::PartnerReview, FinanceEvent::PartnerDeclined) => Self::Declined,
            (
                Self::Submitted | Self::PartnerReview | Self::MoreInfo,
                FinanceEvent::RequestWithdrawal,
            ) => Self::WithdrawalRequested,
            (Self::Sanctioned, FinanceEvent::PartnerDisbursed) => Self::Disbursed,
            (Self::Declined | Self::WithdrawalRequested | Self::Disbursed, FinanceEvent::Close) => {
                Self::Closed
            }
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

// ============================================================================
// Payment State Machine
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PaymentState {
    Created,
    Pending,
    Paid,
    Failed,
    Expired,
    RefundPending,
    Refunded,
    RefundFailed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PaymentEvent {
    StartCheckout,
    PspConfirmedPaid,
    PspFailed,
    Expire,
    InitiateRefund,
    PspConfirmedRefund,
    PspRefundFailed,
}

impl PaymentState {
    pub fn transition(
        self,
        event: PaymentEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::Created, PaymentEvent::StartCheckout) => Self::Pending,
            (Self::Pending, PaymentEvent::PspConfirmedPaid) => Self::Paid,
            (Self::Pending, PaymentEvent::PspFailed) => Self::Failed,
            (Self::Created | Self::Pending, PaymentEvent::Expire) => Self::Expired,
            (Self::Paid, PaymentEvent::InitiateRefund) => Self::RefundPending,
            (Self::RefundPending, PaymentEvent::PspConfirmedRefund) => Self::Refunded,
            (Self::RefundPending, PaymentEvent::PspRefundFailed) => Self::RefundFailed,
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

// ============================================================================
// Support Case State Machine
// ============================================================================
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SupportCaseState {
    Open,
    Assigned,
    Review,
    WaitingParty,
    Resolved,
    Appealed,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SupportCaseEvent {
    Assign,
    StartReview,
    WaitForParty,
    Resolve,
    Appeal,
    Close,
}

impl SupportCaseState {
    pub fn transition(
        self,
        event: SupportCaseEvent,
        expected_version: i64,
        current_version: i64,
    ) -> Result<(Self, i64), TransitionError> {
        let next_ver = check_version(expected_version, current_version)?;
        let next_state = match (self, event) {
            (Self::Open, SupportCaseEvent::Assign) => Self::Assigned,
            (
                Self::Assigned | Self::WaitingParty | Self::Appealed,
                SupportCaseEvent::StartReview,
            ) => Self::Review,
            (Self::Review | Self::Assigned, SupportCaseEvent::WaitForParty) => Self::WaitingParty,
            (Self::Review | Self::WaitingParty, SupportCaseEvent::Resolve) => Self::Resolved,
            (Self::Resolved, SupportCaseEvent::Appeal) => Self::Appealed,
            (Self::Resolved | Self::Appealed, SupportCaseEvent::Close) => Self::Closed,
            _ => {
                return Err(TransitionError::InvalidTransition {
                    from: format!("{self:?}"),
                    event: format!("{event:?}"),
                });
            }
        };
        Ok((next_state, next_ver))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn booking_state_machine_enforces_explicit_transitions_and_versions() {
        let (s1, v1) = BookingState::Quoted
            .transition(BookingEvent::ConfirmQuote, 1, 1)
            .unwrap();
        assert_eq!(s1, BookingState::AwaitProvider);
        assert_eq!(v1, 2);

        // Version conflict must fail
        assert!(matches!(
            s1.transition(BookingEvent::Accept, 1, v1),
            Err(TransitionError::VersionConflict {
                expected: 1,
                actual: 2
            })
        ));

        let (s2, v2) = s1.transition(BookingEvent::Accept, 2, v1).unwrap();
        assert_eq!(s2, BookingState::Confirmed);
        assert_eq!(v2, 3);

        // Cannot jump directly from Confirmed to Completed without InService + CompletionPending
        assert!(matches!(
            s2.transition(BookingEvent::AcknowledgeBothParties, 3, v2),
            Err(TransitionError::InvalidTransition { .. })
        ));
    }

    #[test]
    fn soil_and_seed_and_finance_transitions_work() {
        let (soil, v) = SoilReportState::Uploaded
            .transition(SoilEvent::ScanClean, 1, 1)
            .unwrap();
        let (soil, v) = soil
            .transition(SoilEvent::AmbiguousUnitDetected, v, v)
            .unwrap();
        assert_eq!(soil, SoilReportState::NeedsCorrection);
        assert_eq!(v, 3);

        let (seed, v) = SeedCheckState::Extracted
            .transition(SeedEvent::StartLookup, 1, 1)
            .unwrap();
        let (seed, _) = seed
            .transition(SeedEvent::MarkSourceUnavailable, v, v)
            .unwrap();
        assert_eq!(seed, SeedCheckState::SourceUnavailable);

        let (fin, v) = FinanceReferralState::Draft
            .transition(FinanceEvent::RecordConsent, 1, 1)
            .unwrap();
        let (fin, _) = fin.transition(FinanceEvent::QueueSubmission, v, v).unwrap();
        assert_eq!(fin, FinanceReferralState::SubmissionPending);
    }
}
