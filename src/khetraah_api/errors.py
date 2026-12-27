"""Domain and API errors rendered as RFC 9457 problem details.

``str(err)`` is the human-readable text recorded verbatim in audit reasons and
``to_problem_details`` is the HTTP problem mapping.
"""

from __future__ import annotations

from .contracts import ProblemDetails


class ApiProblemError(Exception):
    """Any error that renders as a ``ProblemDetails`` JSON response."""

    def to_problem_details(self) -> ProblemDetails:  # pragma: no cover - abstract
        raise NotImplementedError

    @property
    def status_code(self) -> int:
        return self.to_problem_details().status


class DomainError(ApiProblemError):
    """Base class for compliance/domain rule violations."""


class FinanceGateClosed(DomainError):
    def __init__(self, reason: str) -> None:
        self.reason = reason
        super().__init__(f"Finance gate closed ({reason}): NO_OUTBOUND_REFERRAL")

    def to_problem_details(self) -> ProblemDetails:
        return ProblemDetails.new(
            403,
            "NO_OUTBOUND_REFERRAL",
            "Regulated finance gate is closed",
            self.reason,
            "USE_MANUAL_HANDOFF_OR_CHECKLIST",
        )


class ComplianceGateClosed(DomainError):
    def __init__(self, gate: str, reason: str) -> None:
        self.gate = gate
        self.reason = reason
        super().__init__(f"Compliance gate closed ({gate}): {reason}")

    def to_problem_details(self) -> ProblemDetails:
        return ProblemDetails.new(
            403,
            f"GATE_CLOSED_{self.gate}",
            "Compliance gate is closed",
            self.reason,
            "RECORD_REQUIRED_SIGNOFF_IN_REGISTER",
        )


class ForbiddenCredentialField(DomainError):
    def __init__(self, field: str) -> None:
        self.field = field
        super().__init__(f"Forbidden financial credential field detected: {field}")

    def to_problem_details(self) -> ProblemDetails:
        return ProblemDetails.new(
            422,
            "FORBIDDEN_CREDENTIAL_COLLECTION",
            "Sensitive financial credentials cannot be collected",
            f"Field '{self.field}' is prohibited. Never submit OTP, PIN, Aadhaar, CVV, or banking credentials.",
            "REMOVE_SENSITIVE_CREDENTIALS",
        )


class AiPolicyBlocked(DomainError):
    def __init__(self, reason: str) -> None:
        self.reason = reason
        super().__init__(f"AI policy violation: {reason}")

    def to_problem_details(self) -> ProblemDetails:
        return ProblemDetails.new(
            403,
            "AI_DECISION_BLOCKED",
            "AI automated high-impact decision is prohibited",
            self.reason,
            "REQUIRE_HUMAN_AUTHORIZATION",
        )


class LabourComplianceViolation(DomainError):
    def __init__(self, code: str, reason: str) -> None:
        self.code = code
        self.reason = reason
        super().__init__(f"Labour compliance violation ({code}): {reason}")

    def to_problem_details(self) -> ProblemDetails:
        return ProblemDetails.new(
            422,
            self.code,
            "Mazdoor labour compliance check failed",
            self.reason,
            "REVIEW_LABOUR_TERMS_AND_WAGE_SAFETY",
        )


class PrivacyViolation(DomainError):
    def __init__(self, code: str, reason: str) -> None:
        self.code = code
        self.reason = reason
        super().__init__(f"Privacy or consent violation ({code}): {reason}")

    def to_problem_details(self) -> ProblemDetails:
        return ProblemDetails.new(
            403,
            self.code,
            "DPDP consent or privacy check failed",
            self.reason,
            "CAPTURE_VALID_CONSENT",
        )


class ValidationFailed(DomainError):
    def __init__(self, message: str) -> None:
        self.message = message
        super().__init__(f"Validation error: {message}")

    def to_problem_details(self) -> ProblemDetails:
        return ProblemDetails.new(422, "VALIDATION_ERROR", "Invalid request", self.message)


class NotFound(DomainError):
    def __init__(self, message: str) -> None:
        self.message = message
        super().__init__(f"Not found: {message}")

    def to_problem_details(self) -> ProblemDetails:
        return ProblemDetails.new(404, "NOT_FOUND", "Resource not found", self.message)


class AuthRejection(ApiProblemError):
    """Session authentication (401) or role authorization (403) failure."""

    def __init__(self, problem: ProblemDetails) -> None:
        self.problem = problem
        super().__init__(problem.detail)

    @classmethod
    def unauthorized(cls, detail: str) -> AuthRejection:
        return cls(
            ProblemDetails.new(
                401, "UNAUTHENTICATED", "Authentication required", detail, "SIGN_IN_AT_START"
            )
        )

    @classmethod
    def forbidden(cls, detail: str) -> AuthRejection:
        return cls(
            ProblemDetails.new(
                403,
                "INSUFFICIENT_ROLE",
                "Forbidden for current role",
                detail,
                "USE_AUTHORIZED_ROLE",
            )
        )

    def to_problem_details(self) -> ProblemDetails:
        return self.problem
