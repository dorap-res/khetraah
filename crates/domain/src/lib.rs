//! KhetRaah v2.0 canonical domain primitives, explicit state machines, and 17 domain modules.
//!
//! Invariant: AI utterances cannot become business commitments. All money is represented in
//! integer paise (INR), quantities use `NUMERIC(18,6)` exact `Decimal` arithmetic, and
//! every aggregate state transition requires explicit event enums and `expected_version`.

pub mod modules;
pub mod primitives;
pub mod states;

pub use modules::{
    case, consent, dispute, evidence, farm, finance, identity, labour, machinery, market,
    notification, payment, plan, policy, seed, soil, warehouse,
};
pub use primitives::{
    Currency, DomainError, EntityId, NonNegativePaise, Paise, PriceBasis, Quantity,
    RuntimeEnvironment, TimeWindow, Unit, ACRE_TO_HA_CONVERSION_VERSION,
};
pub use states::{
    BookingEvent, BookingState, FinanceEvent, FinanceReferralState, LabourAllocationState,
    MachineClaimState, OfficialReceiptState, PaymentEvent, PaymentState, PlanStatus, PlanTaskEvent,
    PlanTaskState, QuoteState, ReceiptEvent, RiskOverlay, SeedCheckState, SeedEvent, SoilEvent,
    SoilReportState, StorageIntakeEvent, StorageIntakeState, SupportCaseEvent, SupportCaseState,
    TransitionError,
};
