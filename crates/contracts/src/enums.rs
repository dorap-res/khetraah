use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Canonical booking lifecycle states.
/// Standardizes `AWAITING_PROVIDER` across all docs, APIs, and fixtures.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BookingState {
    Quoted,
    Held,
    AwaitingProvider,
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

/// Canonical seed verification lookup states.
/// Standardizes `NO_RECORD_IN_SOURCE` matching `SEED-04`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SeedLookupState {
    Extracted,
    LookupPending,
    MatchFound,
    Mismatch,
    NoRecordInSource,
    SourceUnavailable,
    Unreadable,
    ReviewPending,
}

/// Canonical soil report lifecycle states.
/// Unifies intake states with review/correction states across docs and KR-001.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SoilReportState {
    Uploaded,
    Scanned,
    Extracted,
    Failed,
    NeedsCorrection,
    ReviewPending,
    Approved,
    Incomplete,
    Rejected,
}

/// Unified risk overlays that may coexist with confirmed work states.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RiskOverlay {
    None,
    SupplyRisk,
    PredecessorRisk,
    SourceStale,
    SourceUncertain,
    UnknownEnd,
    DeadlineRisk,
    BudgetRisk,
    SafetyReview,
}

/// Typed quote line categories.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum QuoteLineKind {
    Equipment,
    Wage,
    Transport,
    ServiceFee,
    Tax,
    Extra,
}

/// Plan aggregate status.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PlanStatus {
    Draft,
    Proposed,
    PartiallyCommitted,
    Committed,
    Completed,
    Cancelled,
}

/// Plan task projected state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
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
    Disputed,
    ReviewPending,
}

/// Dependency edge kind between tasks or decisions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DependencyKind {
    Required,
    Optional,
    SystemGate,
}

/// Provenance source of a dependency edge or decision gate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DependencySource {
    FarmerConfirmed,
    UserConfirmationRequired,
    ExpertProvided,
    SystemPolicy,
}

/// Scope of an evidence decision gate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DecisionGateScope {
    OutsideWorkTaskDag,
    InsideWorkTaskDag,
}

/// Machine claim exclusion ledger state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum MachineClaimState {
    Held,
    Confirmed,
    InService,
    Maintenance,
    Released,
    Expired,
}

/// Labour allocation state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LabourAllocationState {
    Held,
    Active,
    Released,
    Expired,
}

/// Warehouse storage intake lifecycle state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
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

/// Authoritative warehouse receipt status.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReceiptStatus {
    ReceiptPending,
    SourceIssued,
    Verified,
    Pledged,
    Unpledged,
    Invalid,
}

/// Regulated-lender referral lifecycle state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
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

/// Payment intent and refund lifecycle state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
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

/// Support and dispute case lifecycle state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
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

/// Quote snapshot state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum QuoteState {
    Draft,
    Offered,
    Accepted,
    Expired,
    Superseded,
    Cancelled,
}

/// Quote pricing model.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PriceType {
    Fixed,
    Estimate,
    Capped,
    Metered,
}

/// Supported measurement and billing units.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum QuantityUnit {
    Acre,
    Ha,
    Kg,
    Quintal,
    WorkerDay,
    Hour,
    Job,
    Fixed,
}

/// Supported AI skill domains.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SkillDomain {
    Plan,
    Labour,
    Machine,
    Soil,
    Seed,
    Storage,
    Finance,
    Support,
    Unknown,
}

/// Supported AI intent actions (read-only/draft proposals only).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum IntentAction {
    Inquire,
    CreateDraft,
    Clarify,
    ReadStatus,
    RequestCancel,
    HumanHelp,
}

/// Provenance of an extracted slot value.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SlotProvenance {
    UserText,
    Asr,
    Ocr,
    Source,
    UserConfirmed,
}

/// Actor category for audit and event envelopes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ActorKind {
    Farmer,
    Delegate,
    Provider,
    Reviewer,
    Ops,
    Partner,
    System,
}

/// Supported currency (INR only; amounts always represented in integer paise).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Currency {
    Inr,
}

/// Physical authenticity claim status for seed verification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PhysicalAuthenticity {
    NotEstablished,
}

/// Location precision level consented by the farmer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LocationPrecision {
    VillageOnly,
    CoarseZone,
    PreciseConsented,
}

/// Agricultural crop seasons.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CropSeason {
    Kharif,
    Rabi,
    Zaid,
    Perennial,
}

/// Availability status on quote snapshots.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AvailabilityStatus {
    RequiresAcceptance,
    Fresh,
    Stale,
    Unavailable,
}

/// Async job status.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum JobState {
    Queued,
    Running,
    Succeeded,
    Failed,
    DeadLettered,
}
