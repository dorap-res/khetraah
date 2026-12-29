"""Wire contracts for the compliance-gated pilot API.

Field names, enum values (SCREAMING_SNAKE_CASE), optional/default semantics and
integer ranges are part of the public API contract used by existing clients.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
    model_serializer,
)

# --- Bounded integer types -------------------------------------------------------

U8 = Annotated[StrictInt, Field(ge=0, le=2**8 - 1)]
U16 = Annotated[StrictInt, Field(ge=0, le=2**16 - 1)]
U32 = Annotated[StrictInt, Field(ge=0, le=2**32 - 1)]
U64 = Annotated[StrictInt, Field(ge=0, le=2**64 - 1)]
I64 = Annotated[StrictInt, Field(ge=-(2**63), le=2**63 - 1)]


def _to_utc(value: datetime) -> datetime:
    return value.astimezone(UTC)


UtcDateTime = Annotated[AwareDatetime, AfterValidator(_to_utc)]

I64_MIN = -(2**63)
I64_MAX = 2**63 - 1


class WireEnum(StrEnum):
    """String enum serialized as SCREAMING_SNAKE_CASE with a PascalCase display name."""

    @property
    def pascal(self) -> str:
        """PascalCase name used in messages (``PILOT_DPDP_NOTICES`` -> ``PilotDpdpNotices``)."""
        return "".join(part.capitalize() for part in self.value.split("_"))


class Contract(BaseModel):
    """Base model: unknown JSON fields are ignored."""

    model_config = ConfigDict(extra="ignore")


# --- Problem details ----------------------------------------------------------


class ProblemDetails(Contract):
    """RFC 9457-style problem response used across all API errors."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    problem_type: StrictStr = Field(alias="type")
    title: StrictStr
    status: U16
    code: StrictStr
    detail: StrictStr
    trace_id: StrictStr
    retryable: StrictBool = False
    next: StrictStr | None = None

    @classmethod
    def new(
        cls,
        status: int,
        code: str,
        title: str,
        detail: str,
        next_step: str | None = None,
    ) -> ProblemDetails:
        slug = code.lower().replace("_", "-")
        return cls(
            problem_type=f"https://compliance.pilot.internal/problems/{slug}",
            title=title,
            status=status,
            code=code,
            detail=detail,
            trace_id=f"tr_{uuid.uuid4().hex}",
            retryable=False,
            next=next_step,
        )

    @model_serializer(mode="wrap")
    def _skip_none_next(self, handler: Any) -> dict[str, Any]:
        data = handler(self)
        if data.get("next") is None:
            data.pop("next", None)
        return data


# --- Compliance register --------------------------------------------------------


class GateKey(WireEnum):
    PILOT_DPDP_NOTICES = "PILOT_DPDP_NOTICES"
    LOCAL_LABOUR_TERMS = "LOCAL_LABOUR_TERMS"
    RBI_LENDING_COUNSEL = "RBI_LENDING_COUNSEL"
    RBI_REGULATED_ENTITY_CONTRACT = "RBI_REGULATED_ENTITY_CONTRACT"
    TRADEMARK_AND_DOMAIN_CLEARANCE = "TRADEMARK_AND_DOMAIN_CLEARANCE"


class ApprovalStatus(WireEnum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    EXPIRED = "EXPIRED"
    REVOKED = "REVOKED"


class CounselApprovalRecord(Contract):
    approval_id: uuid.UUID
    gate_key: GateKey
    status: ApprovalStatus
    approver_name: StrictStr
    approver_role: StrictStr
    document_ref: StrictStr
    signed_at: UtcDateTime | None = None
    expires_at: UtcDateTime | None = None
    notes: StrictStr | None = None


class PartnerKind(WireEnum):
    AI_PROCESSOR = "AI_PROCESSOR"
    CLOUD_HOSTING = "CLOUD_HOSTING"
    REGULATED_LENDER = "REGULATED_LENDER"
    DATA_SOURCE = "DATA_SOURCE"


class PartnerApprovalRecord(Contract):
    partner_id: StrictStr
    partner_name: StrictStr
    kind: PartnerKind
    status: ApprovalStatus
    dpa_document_ref: StrictStr | None = None
    hosting_region: StrictStr
    # India cloud region alone does NOT satisfy MeitY DPDP Rules 2025; legal basis,
    # notices, security controls, and breach reporting must be validated.
    dpdp_controls_validated: StrictBool
    no_training_on_farmer_data: StrictBool
    zero_retention_inference: StrictBool
    signed_at: UtcDateTime | None = None
    expires_at: UtcDateTime | None = None
    revoked_reason: StrictStr | None = None


class ServiceCategory(WireEnum):
    LABOUR = "LABOUR"
    MACHINERY = "MACHINERY"
    SOIL = "SOIL"
    SEED = "SEED"
    WAREHOUSE = "WAREHOUSE"
    FINANCE = "FINANCE"


class Channel(WireEnum):
    PWA = "PWA"
    TELEGRAM = "TELEGRAM"
    WHATSAPP = "WHATSAPP"
    ARATTAI = "ARATTAI"
    FPO_ASSISTED = "FPO_ASSISTED"


class FeatureFlagKey(Contract):
    model_config = ConfigDict(extra="ignore", frozen=True)

    region: StrictStr
    category: ServiceCategory
    channel: Channel

    def flag_id(self) -> str:
        """``{region}:{category:?}:{channel:?}`` identifier used for audit and sorting."""
        return f"{self.region}:{self.category.pascal}:{self.channel.pascal}"


class FeatureFlagEntry(Contract):
    key: FeatureFlagKey
    enabled: StrictBool
    updated_by: StrictStr
    reason: StrictStr
    updated_at: UtcDateTime


class TenantBrandingConfig(Contract):
    """Configurable tenant branding isolating the invite-only FPO pilot from public branding."""

    tenant_brand_name: StrictStr
    allowed_domain: StrictStr
    invite_only: StrictBool
    public_store_listing_enabled: StrictBool
    trademark_clearance_approved: StrictBool
    pilot_disclaimer: StrictStr


class DpdpRetentionPolicy(Contract):
    """Parameterized DPDP retention policy (MeitY DPDP Rules 2025)."""

    policy_version: U64
    raw_media_days: U32
    unverified_drafts_days: U32
    transcripts_days: U32
    ai_checkpoint_ttl_hours: U32
    audit_and_financial_days: U32
    updated_by: StrictStr
    reason: StrictStr
    updated_at: UtcDateTime


class UpdateRetentionPolicyRequest(Contract):
    actor_id: StrictStr = ""
    reason: StrictStr
    raw_media_days: U32
    unverified_drafts_days: U32
    transcripts_days: U32
    ai_checkpoint_ttl_hours: U32
    audit_and_financial_days: U32


# --- Consent & data rights ------------------------------------------------------


class ConsentStatus(WireEnum):
    ACTIVE = "ACTIVE"
    WITHDRAWN = "WITHDRAWN"
    EXPIRED = "EXPIRED"


class ConsentRecord(Contract):
    consent_id: uuid.UUID
    subject_id: StrictStr
    actor_id: StrictStr
    purpose: StrictStr
    recipient: StrictStr
    field_scope: list[StrictStr]
    policy_version: StrictStr
    locale: StrictStr
    status: ConsentStatus
    granted_at: UtcDateTime
    expires_at: UtcDateTime
    withdrawn_at: UtcDateTime | None = None
    withdrawal_reason: StrictStr | None = None


class GrantConsentRequest(Contract):
    subject_id: StrictStr = ""
    actor_id: StrictStr = ""
    purpose: StrictStr
    recipient: StrictStr
    field_scope: list[StrictStr]
    policy_version: StrictStr
    locale: StrictStr
    ttl_days: U32


class WithdrawConsentRequest(Contract):
    actor_id: StrictStr = ""
    reason: StrictStr


class LegalHoldSummary(Contract):
    hold_id: uuid.UUID
    resource_scope: StrictStr
    legal_basis: StrictStr
    plain_language_explanation: StrictStr


class WithdrawConsentResponse(Contract):
    consent: ConsentRecord
    future_sharing_blocked: StrictBool
    partner_notification_queued: StrictBool
    # Never promise erasure from external third parties.
    external_erasure_promised: StrictBool
    active_legal_holds: list[LegalHoldSummary]
    rights_event_id: uuid.UUID
    plain_language_notice: StrictStr


class LegalHoldRecord(Contract):
    hold_id: uuid.UUID
    subject_id: StrictStr
    resource_scope: StrictStr
    legal_basis: StrictStr
    plain_language_explanation: StrictStr
    active: StrictBool
    placed_by: StrictStr
    placed_at: UtcDateTime
    released_by: StrictStr | None = None
    released_at: UtcDateTime | None = None


class CreateLegalHoldRequest(Contract):
    actor_id: StrictStr = ""
    subject_id: StrictStr
    resource_scope: StrictStr
    legal_basis: StrictStr
    plain_language_explanation: StrictStr


class ReleaseLegalHoldRequest(Contract):
    actor_id: StrictStr = ""
    reason: StrictStr


class StoredArtifactKind(WireEnum):
    RAW_MEDIA = "RAW_MEDIA"
    UNVERIFIED_DRAFT = "UNVERIFIED_DRAFT"
    TRANSCRIPT = "TRANSCRIPT"
    AUDIT_OR_FINANCIAL = "AUDIT_OR_FINANCIAL"


class StoredArtifact(Contract):
    artifact_id: StrictStr
    subject_id: StrictStr
    kind: StoredArtifactKind
    resource_scope: StrictStr
    created_at: UtcDateTime


class DataDeletionRequest(Contract):
    subject_id: StrictStr = ""
    actor_id: StrictStr = ""
    reason: StrictStr


class DeletionPropagationReport(Contract):
    rights_case_id: uuid.UUID
    subject_id: StrictStr
    purged_object_storage_ids: list[StrictStr]
    purged_search_index_ids: list[StrictStr]
    purged_cache_ids: list[StrictStr]
    preserved_under_legal_hold_ids: list[StrictStr]
    active_legal_holds: list[LegalHoldSummary]
    external_erasure_promised: StrictBool
    active_retention_policy: DpdpRetentionPolicy
    plain_language_summary: StrictStr


class DataExportRequest(Contract):
    subject_id: StrictStr = ""
    actor_id: StrictStr = ""


class DataExportBundle(Contract):
    export_id: uuid.UUID
    subject_id: StrictStr
    generated_at: UtcDateTime
    expires_at: UtcDateTime
    consents: list[ConsentRecord]
    artifacts: list[StoredArtifact]
    active_legal_holds: list[LegalHoldSummary]
    retention_policy: DpdpRetentionPolicy


# --- Finance contracts (FIN-01 through FIN-07 + truthful fallback) ----------------


class FinanceGateContext(Contract):
    region: StrictStr
    channel: Channel
    partner_id: StrictStr


class FinanceConsentRequest(Contract):
    context: FinanceGateContext
    subject_id: StrictStr
    receipt_id: StrictStr
    field_scope: list[StrictStr]


class FinanceOfferQuery(Contract):
    region: StrictStr
    channel: Channel
    partner_id: StrictStr
    receipt_id: StrictStr


class LiveReferralRequest(Contract):
    context: FinanceGateContext
    subject_id: StrictStr
    receipt_id: StrictStr
    offer_id: StrictStr
    consent_id: uuid.UUID
    acknowledge_offer_terms_hash: StrictStr
    extra_fields: Any = None


class ReferralHandoffRequest(Contract):
    context: FinanceGateContext
    subject_id: StrictStr
    payload: Any = None


class ReferralWithdrawRequest(Contract):
    context: FinanceGateContext
    actor_id: StrictStr
    reason: StrictStr


class HypotheticalEstimateRequest(Contract):
    commodity: StrictStr
    declared_value_paise: I64
    indicative_ltv_percent: U8
    indicative_annual_rate_bps: U32
    tenure_days: U32


class HypotheticalEstimateResponse(Contract):
    is_hypothetical: StrictBool
    is_live_offer: StrictBool
    outbound_referral_sent: StrictBool
    commodity: StrictStr
    declared_value_paise: I64
    indicative_principal_paise: I64
    indicative_interest_paise: I64
    indicative_total_repayable_paise: I64
    tenure_days: U32
    disclaimer: StrictStr


class FinanceChecklistResponse(Contract):
    finance_gate_status: StrictStr
    outbound_referral_enabled: StrictBool
    educational_checklist: list[StrictStr]
    borrower_rights_notices: list[StrictStr]
    official_manual_pathway: StrictStr


class ManualHandoffRequest(Contract):
    subject_id: StrictStr = ""
    warehouse_receipt_ref: StrictStr | None = None
    commodity: StrictStr
    notes: StrictStr | None = None


class ManualHandoffReceipt(Contract):
    handoff_id: uuid.UUID
    submission_status: StrictStr
    outbound_referral_sent: StrictBool
    lender_approval_claimed: StrictBool
    funds_handled_by_platform: StrictBool
    warehouse_receipt_ref: StrictStr | None = None
    commodity: StrictStr
    next_manual_steps: list[StrictStr]
    disclaimer: StrictStr
    created_at: UtcDateTime


# --- Labour (Mazdoor) contracts ----------------------------------------------------


class OnboardCrewRequest(Contract):
    actor_id: StrictStr = ""
    crew_name: StrictStr
    region: StrictStr
    capacity: U32
    wage_paise: I64
    statutory_min_wage_paise: I64
    all_workers_adult_verified: StrictBool
    continuous_location_surveillance: StrictBool
    accepted_labour_terms_version: StrictStr


class CrewProfile(Contract):
    crew_id: uuid.UUID
    crew_name: StrictStr
    region: StrictStr
    capacity: U32
    wage_paise: I64
    statutory_min_wage_paise: I64
    all_workers_adult_verified: StrictBool
    continuous_location_surveillance: StrictBool
    labour_terms_version: StrictStr
    active: StrictBool
    created_at: UtcDateTime


class CrewSchedule(CrewProfile):
    confirmed_by_date: dict[date, U32]


class DispatchCrewRequest(Contract):
    work_date: date | None = None
    quoted_wage_paise: I64 | None = None
    farmer_id: StrictStr = ""
    crew_id: uuid.UUID
    region: StrictStr
    channel: Channel
    workers_requested: U32
    consent_id: uuid.UUID
    labour_disclaimer_acknowledged: StrictBool
    continuous_location_surveillance: StrictBool


class CrewReply(Contract):
    decision: Literal["ACCEPTED", "DECLINED"]
    reference: StrictStr = Field(min_length=1, max_length=80, pattern=r"\S")


class DispatchConfirmation(Contract):
    work_date: date
    crew_name: StrictStr
    dispatch_id: uuid.UUID
    crew_id: uuid.UUID
    farmer_id: StrictStr
    workers_allocated: U32
    wage_paise_per_worker: I64
    total_wage_paise: I64
    surveillance_policy: StrictStr
    status: StrictStr
    created_at: UtcDateTime


class GrievanceReporterRole(WireEnum):
    WORKER = "WORKER"
    FARMER = "FARMER"
    FPO_ASSISTED = "FPO_ASSISTED"


class SubmitGrievanceRequest(Contract):
    reporter_id: StrictStr = ""
    reporter_role: GrievanceReporterRole
    crew_id: uuid.UUID | None = None
    summary: StrictStr


class GrievanceRecord(Contract):
    grievance_id: uuid.UUID
    reporter_id: StrictStr
    reporter_role: GrievanceReporterRole
    crew_id: uuid.UUID | None = None
    summary: StrictStr
    anti_retaliation_protected: StrictBool
    retaliation_shield_notice: StrictStr
    status: StrictStr
    created_at: UtcDateTime


# --- Pilot farmer onboarding & AI policy guard -----------------------------------


class OnboardPilotFarmerRequest(Contract):
    farmer_id: StrictStr
    region: StrictStr
    channel: Channel
    invite_code: StrictStr
    dpdp_notice_acknowledged: StrictBool
    labour_terms_acknowledged: StrictBool


class OnboardPilotFarmerResponse(Contract):
    farmer_id: StrictStr
    status: StrictStr
    tenant_brand_name: StrictStr
    dpdp_approval_ref: StrictStr
    labour_approval_ref: StrictStr
    sarvam_dpa_ref: StrictStr
    cloud_dpa_ref: StrictStr
    onboarded_at: UtcDateTime


class AiProposedActionKind(WireEnum):
    CREATE_TASK_DRAFT = "CREATE_TASK_DRAFT"
    EXPLAIN_CHECKLIST = "EXPLAIN_CHECKLIST"
    AUTOMATED_WAGE_DECISION = "AUTOMATED_WAGE_DECISION"
    AUTOMATED_LENDING_DECISION = "AUTOMATED_LENDING_DECISION"
    AUTOMATED_ACCESS_DECISION = "AUTOMATED_ACCESS_DECISION"
    PROMISE_EXTERNAL_ERASURE = "PROMISE_EXTERNAL_ERASURE"


class AiActionCheckRequest(Contract):
    actor_model_id: StrictStr
    action: AiProposedActionKind
    subject_id: StrictStr


class AiActionCheckResponse(Contract):
    allowed: StrictBool
    proposal_only: StrictBool
    reason: StrictStr


# --- Ops & audit contracts --------------------------------------------------------


class UpdateFeatureFlagRequest(Contract):
    actor_id: StrictStr = ""
    region: StrictStr
    category: ServiceCategory
    channel: Channel
    enabled: StrictBool
    reason: StrictStr


class RecordApprovalRequest(Contract):
    actor_id: StrictStr = ""
    gate_key: GateKey
    status: ApprovalStatus
    approver_name: StrictStr
    approver_role: StrictStr
    document_ref: StrictStr
    expires_at: UtcDateTime | None = None
    notes: StrictStr | None = None


class RevokePartnerRequest(Contract):
    actor_id: StrictStr = ""
    reason: StrictStr


class AuditEvent(Contract):
    event_id: uuid.UUID
    occurred_at: UtcDateTime
    actor_id: StrictStr
    action: StrictStr
    resource_type: StrictStr
    resource_id: StrictStr
    outcome: StrictStr
    reason: StrictStr
    metadata: Any = None


class ComplianceSnapshot(Contract):
    tenant: TenantBrandingConfig
    retention_policy: DpdpRetentionPolicy
    approvals: list[CounselApprovalRecord]
    partners: list[PartnerApprovalRecord]
    feature_flags: list[FeatureFlagEntry]
    active_legal_holds: list[LegalHoldRecord]


# --- Authentication & role-gated session contracts --------------------------------


class SessionRole(WireEnum):
    FARMER = "FARMER"
    OPS = "OPS"


class SessionIdentity(Contract):
    actor_id: StrictStr
    display_name: StrictStr
    location: StrictStr
    role: SessionRole
    expires_at: UtcDateTime


class CreateSessionRequest(Contract):
    invite_code: StrictStr


class SessionResponse(Contract):
    authenticated: StrictBool
    session: SessionIdentity | None = None

    @model_serializer(mode="wrap")
    def _skip_none_session(self, handler: Any) -> dict[str, Any]:
        data = handler(self)
        if data.get("session") is None:
            data.pop("session", None)
        return data
