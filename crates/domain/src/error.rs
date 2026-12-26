use khetraah_contracts::ProblemDetails;
use thiserror::Error;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum DomainError {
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

    #[error("Not found: {0}")]
    NotFound(String),
}

impl DomainError {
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
        }
    }
}
