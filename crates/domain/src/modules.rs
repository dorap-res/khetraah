//! Explicit 17 domain modules per Buildbook Section 1.1:
//! identity, consent, farm, plan, case, market, labour, machinery, evidence,
//! soil, seed, warehouse, finance, payment, dispute, notification, policy.

pub mod identity {
    pub use crate::primitives::EntityId;
}

pub mod consent {
    pub use crate::primitives::EntityId;
}

pub mod farm {
    pub use crate::primitives::{EntityId, Quantity, Unit, ACRE_TO_HA_CONVERSION_VERSION};
}

pub mod plan {
    pub use crate::states::{PlanStatus, PlanTaskEvent, PlanTaskState, RiskOverlay};
}

pub mod case {
    pub use crate::states::{SupportCaseEvent, SupportCaseState};
}

pub mod market {
    pub use crate::primitives::{Currency, NonNegativePaise, Paise, PriceBasis};
    pub use crate::states::{BookingEvent, BookingState, QuoteState};
}

pub mod labour {
    pub use crate::states::LabourAllocationState;
}

pub mod machinery {
    pub use crate::primitives::TimeWindow;
    pub use crate::states::MachineClaimState;
}

pub mod evidence {
    pub use crate::primitives::EntityId;
}

pub mod soil {
    pub use crate::states::{SoilEvent, SoilReportState};
}

pub mod seed {
    pub use crate::states::{SeedCheckState, SeedEvent};
}

pub mod warehouse {
    pub use crate::states::{
        OfficialReceiptState, ReceiptEvent, StorageIntakeEvent, StorageIntakeState,
    };
}

pub mod finance {
    pub use crate::states::{FinanceEvent, FinanceReferralState};
}

pub mod payment {
    pub use crate::primitives::{Currency, NonNegativePaise, Paise};
    pub use crate::states::{PaymentEvent, PaymentState};
}

pub mod dispute {
    pub use crate::states::{SupportCaseEvent, SupportCaseState};
}

pub mod notification {
    pub use crate::primitives::EntityId;
}

pub mod policy {
    pub use crate::primitives::{DomainError, RuntimeEnvironment};
}
