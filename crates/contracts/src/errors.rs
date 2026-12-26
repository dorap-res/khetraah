use http::StatusCode;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    SlotConflict,
    IdempotencyKeyReused,
    ConsentRequired,
    QuoteExpired,
    TermsMismatch,
    InvalidTransition,
    VersionConflict,
    CycleDetected,
    NotFound,
    ValidationError,
    PolicyGateClosed,
    SandboxRefusedInProd,
    InternalError,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProblemDetails {
    #[serde(rename = "type")]
    pub problem_type: String,
    pub title: String,
    pub status: u16,
    pub code: ErrorCode,
    pub detail: String,
    pub trace_id: String,
    pub retryable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next: Option<String>,
}

#[derive(Debug, Error)]
pub enum DomainError {
    #[error("slot conflict: {0}")]
    SlotConflict(String),

    #[error("idempotency key reused with different request payload: {0}")]
    IdempotencyKeyReused(String),

    #[error("valid consent required: {0}")]
    ConsentRequired(String),

    #[error("quote has expired: {0}")]
    QuoteExpired(String),

    #[error("quote terms or revision mismatch: {0}")]
    TermsMismatch(String),

    #[error("invalid state transition: {0}")]
    InvalidTransition(String),

    #[error("optimistic concurrency version conflict: {0}")]
    VersionConflict(String),

    #[error("task dependency cycle detected: {0}")]
    CycleDetected(String),

    #[error("resource not found: {0}")]
    NotFound(String),

    #[error("validation error: {0}")]
    Validation(String),

    #[error("policy gate closed: {0}")]
    PolicyGateClosed(String),

    #[error("sandbox fixture or seed-test refused in production: {0}")]
    SandboxRefusedInProd(String),

    #[error("internal error: {0}")]
    Internal(String),
}

impl DomainError {
    pub fn status_code(&self) -> StatusCode {
        match self {
            Self::SlotConflict(_)
            | Self::IdempotencyKeyReused(_)
            | Self::InvalidTransition(_)
            | Self::VersionConflict(_) => StatusCode::CONFLICT,
            Self::ConsentRequired(_)
            | Self::QuoteExpired(_)
            | Self::TermsMismatch(_)
            | Self::CycleDetected(_)
            | Self::Validation(_)
            | Self::PolicyGateClosed(_) => StatusCode::UNPROCESSABLE_ENTITY,
            Self::NotFound(_) => StatusCode::NOT_FOUND,
            Self::SandboxRefusedInProd(_) => StatusCode::FORBIDDEN,
            Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    pub fn error_code(&self) -> ErrorCode {
        match self {
            Self::SlotConflict(_) => ErrorCode::SlotConflict,
            Self::IdempotencyKeyReused(_) => ErrorCode::IdempotencyKeyReused,
            Self::ConsentRequired(_) => ErrorCode::ConsentRequired,
            Self::QuoteExpired(_) => ErrorCode::QuoteExpired,
            Self::TermsMismatch(_) => ErrorCode::TermsMismatch,
            Self::InvalidTransition(_) => ErrorCode::InvalidTransition,
            Self::VersionConflict(_) => ErrorCode::VersionConflict,
            Self::CycleDetected(_) => ErrorCode::CycleDetected,
            Self::NotFound(_) => ErrorCode::NotFound,
            Self::Validation(_) => ErrorCode::ValidationError,
            Self::PolicyGateClosed(_) => ErrorCode::PolicyGateClosed,
            Self::SandboxRefusedInProd(_) => ErrorCode::SandboxRefusedInProd,
            Self::Internal(_) => ErrorCode::InternalError,
        }
    }

    pub fn to_problem_details(&self, trace_id: impl Into<String>) -> ProblemDetails {
        let status = self.status_code();
        let (slug, title, next) = match self {
            Self::SlotConflict(_) => (
                "slot-conflict",
                "Availability changed",
                Some("REFRESH_OPTIONS".to_string()),
            ),
            Self::IdempotencyKeyReused(_) => (
                "idempotency-key-reused",
                "Idempotency key reused with different payload",
                Some("USE_NEW_IDEMPOTENCY_KEY".to_string()),
            ),
            Self::ConsentRequired(_) => (
                "consent-required",
                "Valid consent required",
                Some("GRANT_CONSENT".to_string()),
            ),
            Self::QuoteExpired(_) => (
                "quote-expired",
                "Quote expired",
                Some("REQUEST_NEW_QUOTE".to_string()),
            ),
            Self::TermsMismatch(_) => (
                "terms-mismatch",
                "Quote revision or terms mismatch",
                Some("REVIEW_LATEST_QUOTE".to_string()),
            ),
            Self::InvalidTransition(_) => (
                "invalid-transition",
                "Invalid aggregate state transition",
                None,
            ),
            Self::VersionConflict(_) => (
                "version-conflict",
                "Stale resource version",
                Some("RELOAD_STATE".to_string()),
            ),
            Self::CycleDetected(_) => (
                "cycle-detected",
                "Cyclic task dependency rejected",
                Some("FIX_DEPENDENCIES".to_string()),
            ),
            Self::NotFound(_) => ("not-found", "Resource not found", None),
            Self::Validation(_) => ("validation-error", "Validation failed", None),
            Self::PolicyGateClosed(_) => (
                "policy-gate-closed",
                "Regulated or safety policy gate closed",
                Some("MANUAL_REVIEW".to_string()),
            ),
            Self::SandboxRefusedInProd(_) => (
                "sandbox-refused",
                "Sandbox fixtures forbidden in production",
                None,
            ),
            Self::Internal(_) => ("internal-error", "Internal server error", None),
        };

        ProblemDetails {
            problem_type: format!("https://api.khetraah.invalid/problems/{slug}"),
            title: title.to_string(),
            status: status.as_u16(),
            code: self.error_code(),
            detail: self.to_string(),
            trace_id: trace_id.into(),
            retryable: matches!(self, Self::Internal(_)),
            next,
        }
    }
}
