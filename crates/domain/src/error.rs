use thiserror::Error;

pub type DomainResult<T> = Result<T, DomainError>;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum DomainError {
    #[error("route batching is disabled for cluster '{cluster_id}'")]
    BatchingDisabledForCluster { cluster_id: String },

    #[error("service category '{category}' is gated in cluster '{cluster_id}': {reason}")]
    CategoryGated {
        cluster_id: String,
        category: String,
        reason: String,
    },

    #[error("batch must contain between 1 and {max} jobs, got {actual}")]
    InvalidBatchSize { max: usize, actual: usize },

    #[error("duplicate task_id '{task_id}' in batch request")]
    DuplicateTaskId { task_id: String },

    #[error("incompatible operation '{found}', expected '{expected}'")]
    IncompatibleOperation { expected: String, found: String },

    #[error("coarse zone mismatch: task '{task_id}' is in '{found}', expected '{expected}'")]
    ZoneMismatch {
        task_id: String,
        expected: String,
        found: String,
    },

    #[error("farmer explicit opt-in is required for task '{task_id}'")]
    OptInRequired { task_id: String },

    #[error("operator wage suppression is forbidden for task '{task_id}': {reason}")]
    OperatorWageSuppressionForbidden { task_id: String, reason: String },

    #[error("invalid dispatch allocation input: {reason}")]
    InvalidAllocationInput { reason: String },

    #[error("no feasible route schedule found: {reason}")]
    InfeasibleSchedule { reason: String },

    #[error("requested interval conflicts with an existing active machine claim")]
    SlotConflict { detail: String },

    #[error("cannot increase confirmed member price without fresh explicit consent for task '{task_id}'")]
    ConfirmedPriceIncreaseForbidden { task_id: String },

    #[error("invalid state transition for task '{task_id}': {from} -> {to}")]
    InvalidStateTransition {
        task_id: String,
        from: String,
        to: String,
    },

    #[error("stale quote revision or terms hash mismatch for task '{task_id}'")]
    StaleRevision { task_id: String },

    #[error("acknowledged total {acknowledged_paise} does not match current quote total {expected_paise}")]
    AcknowledgedTotalMismatch {
        acknowledged_paise: i64,
        expected_paise: i64,
    },

    #[error("resource not found: {0}")]
    NotFound(String),

    #[error("forbidden: {0}")]
    Forbidden(String),

    #[error("storage error: {0}")]
    Storage(String),
}

impl DomainError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::BatchingDisabledForCluster { .. } => "BATCHING_DISABLED_FOR_CLUSTER",
            Self::CategoryGated { .. } => "CATEGORY_GATED",
            Self::InvalidBatchSize { .. } => "INVALID_BATCH_SIZE",
            Self::DuplicateTaskId { .. } => "DUPLICATE_TASK_ID",
            Self::IncompatibleOperation { .. } => "INCOMPATIBLE_OPERATION",
            Self::ZoneMismatch { .. } => "ZONE_MISMATCH",
            Self::OptInRequired { .. } => "OPT_IN_REQUIRED",
            Self::OperatorWageSuppressionForbidden { .. } => "OPERATOR_WAGE_SUPPRESSION_FORBIDDEN",
            Self::InvalidAllocationInput { .. } => "INVALID_ALLOCATION_INPUT",
            Self::InfeasibleSchedule { .. } => "INFEASIBLE_SCHEDULE",
            Self::SlotConflict { .. } => "SLOT_CONFLICT",
            Self::ConfirmedPriceIncreaseForbidden { .. } => "CONFIRMED_PRICE_INCREASE_FORBIDDEN",
            Self::InvalidStateTransition { .. } => "INVALID_STATE_TRANSITION",
            Self::StaleRevision { .. } => "STALE_REVISION",
            Self::AcknowledgedTotalMismatch { .. } => "ACKNOWLEDGED_TOTAL_MISMATCH",
            Self::NotFound(_) => "NOT_FOUND",
            Self::Forbidden(_) => "FORBIDDEN",
            Self::Storage(_) => "STORAGE_ERROR",
        }
    }

    pub fn http_status(&self) -> u16 {
        match self {
            Self::SlotConflict { .. }
            | Self::StaleRevision { .. }
            | Self::InvalidStateTransition { .. } => 409,
            Self::NotFound(_) => 404,
            Self::Forbidden(_) => 403,
            Self::Storage(_) => 500,
            _ => 422,
        }
    }
}
