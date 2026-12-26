use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct FieldError {
    pub field: String,
    pub code: String,
    pub message: String,
}

/// RFC 9457 Problem Details object per Buildbook Section 4 & 4.1.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct ProblemDetails {
    #[serde(rename = "type")]
    pub problem_type: String,
    pub title: String,
    pub status: u16,
    pub code: String,
    pub detail: String,
    pub trace_id: String,
    #[serde(default)]
    pub retryable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub errors: Option<Vec<FieldError>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_after: Option<u64>,
}

impl ProblemDetails {
    #[must_use]
    pub fn new(
        status: u16,
        code: impl Into<String>,
        title: impl Into<String>,
        detail: impl Into<String>,
        next: Option<String>,
    ) -> Self {
        let code_str = code.into();
        Self {
            problem_type: format!(
                "https://compliance.pilot.internal/problems/{}",
                code_str.to_lowercase().replace('_', "-")
            ),
            title: title.into(),
            status,
            code: code_str,
            detail: detail.into(),
            trace_id: format!("tr_{}", Uuid::new_v4().simple()),
            retryable: false,
            next,
            errors: None,
            retry_after: None,
        }
    }

    #[must_use]
    pub fn not_implemented(endpoint: &str, trace_id: impl Into<String>) -> Self {
        Self {
            problem_type: "https://api.khetraah.invalid/problems/not-implemented".to_string(),
            title: "Not Implemented".to_string(),
            status: 501,
            code: "NOT_IMPLEMENTED".to_string(),
            detail: format!(
                "Endpoint {endpoint} is scaffolded for contract verification only; transactional vertical slice logic is not yet enabled."
            ),
            trace_id: trace_id.into(),
            retryable: false,
            next: Some("AWAIT_VERTICAL_SLICE".to_string()),
            errors: None,
            retry_after: None,
        }
    }

    #[must_use]
    pub fn validation_error(
        detail: impl Into<String>,
        trace_id: impl Into<String>,
        errors: Vec<FieldError>,
    ) -> Self {
        Self {
            problem_type: "https://api.khetraah.invalid/problems/validation-error".to_string(),
            title: "Validation Failed".to_string(),
            status: 422,
            code: "VALIDATION_ERROR".to_string(),
            detail: detail.into(),
            trace_id: trace_id.into(),
            retryable: false,
            next: Some("CORRECT_REQUEST".to_string()),
            errors: if errors.is_empty() {
                None
            } else {
                Some(errors)
            },
            retry_after: None,
        }
    }

    #[must_use]
    pub fn slot_conflict(detail: impl Into<String>, trace_id: impl Into<String>) -> Self {
        Self {
            problem_type: "https://api.khetraah.invalid/problems/slot-conflict".to_string(),
            title: "Availability changed".to_string(),
            status: 409,
            code: "SLOT_CONFLICT".to_string(),
            detail: detail.into(),
            trace_id: trace_id.into(),
            retryable: false,
            next: Some("REFRESH_OPTIONS".to_string()),
            errors: None,
            retry_after: None,
        }
    }

    #[must_use]
    pub fn idempotency_key_reused(trace_id: impl Into<String>) -> Self {
        Self {
            problem_type: "https://api.khetraah.invalid/problems/idempotency-key-reused"
                .to_string(),
            title: "Idempotency key reused with different payload".to_string(),
            status: 409,
            code: "IDEMPOTENCY_KEY_REUSED".to_string(),
            detail: "The Idempotency-Key was previously used with a different request payload."
                .to_string(),
            trace_id: trace_id.into(),
            retryable: false,
            next: Some("USE_NEW_IDEMPOTENCY_KEY".to_string()),
            errors: None,
            retry_after: None,
        }
    }

    #[must_use]
    pub fn version_conflict(trace_id: impl Into<String>) -> Self {
        Self {
            problem_type: "https://api.khetraah.invalid/problems/version-conflict".to_string(),
            title: "Stale resource version".to_string(),
            status: 409,
            code: "VERSION_CONFLICT".to_string(),
            detail: "The resource version has changed. Refresh and retry with the latest version."
                .to_string(),
            trace_id: trace_id.into(),
            retryable: false,
            next: Some("REFRESH_RESOURCE".to_string()),
            errors: None,
            retry_after: None,
        }
    }
}
