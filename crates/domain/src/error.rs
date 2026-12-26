use khetraah_contracts::ProblemDetails;
use thiserror::Error;

pub type DomainResult<T> = Result<T, DomainError>;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum DomainError {
    // Compliance gate & finance errors
    #[error("Finance gate closed ({reason}): NO_OUTBOUND_REFERRAL")]
    FinanceGateClosed { reason: String },

    #[error("Compliance gate closed ({gate}): {reason}")]
    ComplianceGateClosed { gate: String, reason: String },

    #[error("Forbidden financial credential field detected: {field}")]
    ForbiddenCredentialField { field: String },

    #[error("AI policy violation: {reason}")]
    AiPolicyBlocked { reason: String },

    #[error("Labour compliance violation ({code}): {reason}")]
    LabourComplianceViolation { code: String, reason: String },

    #[error("Privacy or consent violation ({code}): {reason}")]
    PrivacyViolation { code: String, reason: String },

    #[error("Validation error: {0}")]
    Validation(String),

    // MAC-08 route batching & rollout errors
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

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("forbidden: {0}")]
    Forbidden(String),

    #[error("storage error: {0}")]
    Storage(String),
}

impl DomainError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::FinanceGateClosed { .. } => "NO_OUTBOUND_REFERRAL",
            Self::ComplianceGateClosed { .. } => "COMPLIANCE_GATE_CLOSED",
            Self::ForbiddenCredentialField { .. } => "FORBIDDEN_CREDENTIAL_COLLECTION",
            Self::AiPolicyBlocked { .. } => "AI_DECISION_BLOCKED",
            Self::LabourComplianceViolation { .. } => "LABOUR_COMPLIANCE_VIOLATION",
            Self::PrivacyViolation { .. } => "PRIVACY_VIOLATION",
            Self::Validation(_) => "VALIDATION_ERROR",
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
            Self::FinanceGateClosed { .. }
            | Self::ComplianceGateClosed { .. }
            | Self::AiPolicyBlocked { .. }
            | Self::PrivacyViolation { .. }
            | Self::Forbidden(_) => 403,
            Self::SlotConflict { .. }
            | Self::StaleRevision { .. }
            | Self::InvalidStateTransition { .. } => 409,
            Self::NotFound(_) => 404,
            Self::Storage(_) => 500,
            _ => 422,
        }
    }

    pub fn to_problem_details(&self) -> ProblemDetails {
        match self {
            DomainError::FinanceGateClosed { reason } => ProblemDetails::new(
                403,
                "NO_OUTBOUND_REFERRAL",
                "Regulated finance gate is closed",
                reason.clone(),
                Some("USE_MANUAL_HANDOFF_OR_CHECKLIST".to_string()),
            ),
            DomainError::ComplianceGateClosed { gate, reason } => ProblemDetails::new(
                403,
                format!("GATE_CLOSED_{}", gate),
                "Compliance gate is closed",
                reason.clone(),
                Some("RECORD_REQUIRED_SIGNOFF_IN_REGISTER".to_string()),
            ),
            DomainError::ForbiddenCredentialField { field } => ProblemDetails::new(
                422,
                "FORBIDDEN_CREDENTIAL_COLLECTION",
                "Sensitive financial credentials cannot be collected",
                format!(
                    "Field '{}' is prohibited. Never submit OTP, PIN, Aadhaar, CVV, or banking credentials.",
                    field
                ),
                Some("REMOVE_SENSITIVE_CREDENTIALS".to_string()),
            ),
            DomainError::AiPolicyBlocked { reason } => ProblemDetails::new(
                403,
                "AI_DECISION_BLOCKED",
                "AI automated high-impact decision is prohibited",
                reason.clone(),
                Some("REQUIRE_HUMAN_AUTHORIZATION".to_string()),
            ),
            DomainError::LabourComplianceViolation { code, reason } => ProblemDetails::new(
                422,
                code.clone(),
                "Mazdoor labour compliance check failed",
                reason.clone(),
                Some("REVIEW_LABOUR_TERMS_AND_WAGE_SAFETY".to_string()),
            ),
            DomainError::PrivacyViolation { code, reason } => ProblemDetails::new(
                403,
                code.clone(),
                "DPDP consent or privacy check failed",
                reason.clone(),
                Some("CAPTURE_VALID_CONSENT".to_string()),
            ),
            DomainError::Validation(msg) => {
                ProblemDetails::new(422, "VALIDATION_ERROR", "Invalid request", msg.clone(), None)
            }
            DomainError::NotFound(msg) => {
                ProblemDetails::new(404, "NOT_FOUND", "Resource not found", msg.clone(), None)
            }
            other => ProblemDetails::new(
                other.http_status(),
                other.code(),
                other.code(),
                other.to_string(),
                None,
            ),
        }
    }
}
