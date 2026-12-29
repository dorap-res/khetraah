"""HTTP routes for the compliance-gated pilot API.

Handlers are synchronous so FastAPI runs them on its thread pool; every read-modify-write
of platform state happens under ``platform.lock``.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from . import finance
from .auth import (
    build_clear_session_cookie_header,
    build_session_cookie_header,
    optional_session,
    require_ops_session,
    require_session,
    resolve_pilot_invite_code,
    should_set_secure_cookie,
    sign_session_token,
    signing_secret,
)
from .compliance import DEFAULT_PILOT_REGION, ComplianceRegistry
from .contracts import (
    AiActionCheckRequest,
    AiActionCheckResponse,
    AuditEvent,
    Channel,
    ComplianceSnapshot,
    ConsentRecord,
    CounselApprovalRecord,
    CreateLegalHoldRequest,
    CreateSessionRequest,
    CrewProfile,
    CrewReply,
    CrewSchedule,
    DataDeletionRequest,
    DataExportBundle,
    DataExportRequest,
    DeletionPropagationReport,
    DispatchConfirmation,
    DispatchCrewRequest,
    DpdpRetentionPolicy,
    FeatureFlagEntry,
    FinanceChecklistResponse,
    FinanceConsentRequest,
    FinanceGateContext,
    FinanceOfferQuery,
    GrantConsentRequest,
    GrievanceRecord,
    HypotheticalEstimateRequest,
    HypotheticalEstimateResponse,
    LegalHoldRecord,
    LiveReferralRequest,
    ManualHandoffReceipt,
    ManualHandoffRequest,
    OnboardCrewRequest,
    OnboardPilotFarmerRequest,
    OnboardPilotFarmerResponse,
    PartnerApprovalRecord,
    RecordApprovalRequest,
    ReferralHandoffRequest,
    ReferralWithdrawRequest,
    ReleaseLegalHoldRequest,
    RevokePartnerRequest,
    SessionIdentity,
    SessionResponse,
    SessionRole,
    SubmitGrievanceRequest,
    TenantBrandingConfig,
    UpdateFeatureFlagRequest,
    UpdateRetentionPolicyRequest,
    WithdrawConsentRequest,
    WithdrawConsentResponse,
)
from .deps import get_platform
from .errors import AuthRejection, DomainError
from .platform import CompliancePlatform
from .timeutil import json_dt, utc_now

router = APIRouter()

Platform = Annotated[CompliancePlatform, Depends(get_platform)]
Session = Annotated[SessionIdentity, Depends(require_session)]
OpsSession = Annotated[SessionIdentity, Depends(require_ops_session)]
MaybeSession = Annotated[SessionIdentity | None, Depends(optional_session)]


def to_jsonable(value: Any) -> Any:
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json", by_alias=True)
    if isinstance(value, list):
        return [to_jsonable(item) for item in value]
    return value


def respond(value: Any, status_code: int = 200) -> JSONResponse:
    return JSONResponse(to_jsonable(value), status_code=status_code)


# --- Health ------------------------------------------------------------------------------


@router.get("/health/live")
def health_live() -> JSONResponse:
    return respond({"status": "ok"})


# --- Session authentication (signed HTTP-only cookie) --------------------------------------


@router.post("/api/v1/auth/session", status_code=201, response_model=SessionResponse)
def create_session(req: CreateSessionRequest, request: Request, platform: Platform) -> JSONResponse:
    now = utc_now()
    identity = resolve_pilot_invite_code(req.invite_code, now, request.app.state.invites)
    if identity is None:
        raise AuthRejection.unauthorized(
            "Invalid pilot invite code. Check your FPO pilot invitation and try again."
        )

    token = sign_session_token(identity, signing_secret())
    cookie = build_session_cookie_header(token, should_set_secure_cookie(request.headers))
    platform.record_audit(
        now,
        identity.actor_id,
        "auth.session_created",
        "SESSION",
        identity.actor_id,
        "ALLOWED",
        "Signed pilot session issued",
        {"role": identity.role.value},
    )

    response = respond(SessionResponse(authenticated=True, session=identity), 201)
    response.headers.append("set-cookie", cookie)
    return response


@router.get("/api/v1/auth/session", response_model=SessionResponse)
def get_session(session: Session) -> JSONResponse:
    return respond(SessionResponse(authenticated=True, session=session))


@router.delete("/api/v1/auth/session", response_model=SessionResponse)
@router.post("/api/v1/auth/logout", response_model=SessionResponse)
def delete_session(request: Request) -> JSONResponse:
    response = respond(SessionResponse(authenticated=False))
    response.headers.append(
        "set-cookie", build_clear_session_cookie_header(should_set_secure_cookie(request.headers))
    )
    return response


# --- Tenant branding & pilot onboarding ----------------------------------------------------


@router.get("/api/v1/config/tenant", response_model=TenantBrandingConfig)
def get_tenant_config(platform: Platform) -> JSONResponse:
    with platform.lock:
        return respond(platform.registry.tenant)


@router.put("/api/v1/config/tenant", response_model=TenantBrandingConfig)
def update_tenant_config(
    session: OpsSession, req: TenantBrandingConfig, platform: Platform
) -> JSONResponse:
    now = utc_now()
    with platform.lock:
        updated = platform.registry.update_tenant_branding(req, now)
        platform.record_audit(
            now,
            session.actor_id,
            "tenant.branding_updated",
            "TENANT",
            updated.tenant_brand_name,
            "ALLOWED",
            "Tenant branding updated within trademark compliance policy",
            {
                "invite_only": updated.invite_only,
                "public_store_listing_enabled": updated.public_store_listing_enabled,
            },
        )
        return respond(updated)


@router.post(
    "/api/v1/pilot/farmers/onboard", status_code=201, response_model=OnboardPilotFarmerResponse
)
def onboard_pilot_farmer(req: OnboardPilotFarmerRequest, platform: Platform) -> JSONResponse:
    now = utc_now()
    with platform.lock:
        return respond(platform.onboard_pilot_farmer(req, now), 201)


# --- Finance endpoints (FIN-01..FIN-07 + truthful fallback) --------------------------------


def _enforce_live_finance_gate_with_audit(
    platform: CompliancePlatform,
    ctx: FinanceGateContext,
    requirement_id: str,
    actor: str,
    action: str,
    entity_id: str,
    metadata: dict[str, Any],
) -> None:
    now = utc_now()
    with platform.lock:
        try:
            finance.enforce_live_finance_gate(platform.registry, ctx, requirement_id, now)
        except DomainError as err:
            platform.record_audit(
                now,
                actor,
                action,
                "FINANCE",
                entity_id,
                "BLOCKED_NO_OUTBOUND_REFERRAL",
                str(err),
                metadata,
            )
            raise


def _ctx_from_query(q: FinanceOfferQuery) -> FinanceGateContext:
    return FinanceGateContext(region=q.region, channel=q.channel, partner_id=q.partner_id)


@router.post("/api/v1/finance/consents", status_code=201)
def fin01_create_lender_consent(req: FinanceConsentRequest, platform: Platform) -> JSONResponse:
    _enforce_live_finance_gate_with_audit(
        platform,
        req.context,
        "FIN-01",
        req.subject_id,
        "finance.fin01_consent_blocked",
        req.receipt_id,
        {"region": req.context.region, "channel": req.context.channel.value},
    )
    return respond({"status": "FINANCE_CONSENT_RECORDED", "receipt_id": req.receipt_id}, 201)


@router.get("/api/v1/finance/checklist", response_model=FinanceChecklistResponse)
def fin02_get_checklist(
    platform: Platform,
    region: str = DEFAULT_PILOT_REGION,
    channel: Channel = Channel.PWA,
) -> JSONResponse:
    now = utc_now()
    with platform.lock:
        return respond(finance.build_educational_checklist(platform.registry, region, channel, now))


@router.post("/api/v1/finance/hypothetical-estimate", response_model=HypotheticalEstimateResponse)
def fin02_hypothetical_estimate(req: HypotheticalEstimateRequest) -> JSONResponse:
    return respond(finance.calculate_hypothetical_estimate(req))


@router.post("/api/v1/finance/manual-handoff", status_code=201, response_model=ManualHandoffReceipt)
def fin02_manual_handoff(
    req: ManualHandoffRequest, session: MaybeSession, platform: Platform
) -> JSONResponse:
    now = utc_now()
    if session is not None and (session.role == SessionRole.FARMER or not req.subject_id.strip()):
        req = req.model_copy(update={"subject_id": session.actor_id})
    receipt = finance.create_manual_handoff_receipt(req, now)
    platform.record_audit(
        now,
        req.subject_id,
        "finance.manual_handoff_generated",
        "FINANCE_FALLBACK",
        str(receipt.handoff_id),
        "NOT_SUBMITTED",
        "Manual handoff receipt generated with zero outbound lender transmission",
        {"commodity": receipt.commodity, "outbound_referral_sent": False},
    )
    return respond(receipt, 201)


@router.get("/api/v1/finance/offers")
def fin03_get_live_offers(
    q: Annotated[FinanceOfferQuery, Query()], platform: Platform
) -> JSONResponse:
    ctx = _ctx_from_query(q)
    _enforce_live_finance_gate_with_audit(
        platform,
        ctx,
        "FIN-03",
        "system",
        "finance.fin03_offers_blocked",
        q.receipt_id,
        {"region": ctx.region, "channel": ctx.channel.value},
    )
    return respond({"receipt_id": q.receipt_id, "offers": []})


@router.post("/api/v1/finance/referrals", status_code=202)
def fin04_create_live_referral(req: LiveReferralRequest, platform: Platform) -> JSONResponse:
    finance.reject_financial_credentials(req.extra_fields)
    _enforce_live_finance_gate_with_audit(
        platform,
        req.context,
        "FIN-04",
        req.subject_id,
        "finance.fin04_referral_blocked",
        req.receipt_id,
        {"partner_id": req.context.partner_id, "outbound_referrals": 0},
    )
    return respond(
        {
            "referral_id": str(uuid.uuid4()),
            "status": "SUBMISSION_PENDING",
            "partner_confirmed": False,
            "funds_handled_by_platform": False,
        },
        202,
    )


@router.post("/api/v1/finance/referrals/{referral_id}/handoff")
def fin05_partner_handoff(
    referral_id: str, req: ReferralHandoffRequest, platform: Platform
) -> JSONResponse:
    finance.reject_financial_credentials(req.payload)
    _enforce_live_finance_gate_with_audit(
        platform,
        req.context,
        "FIN-05",
        req.subject_id,
        "finance.fin05_handoff_blocked",
        referral_id,
        {"partner_id": req.context.partner_id},
    )
    return respond({"referral_id": referral_id, "status": "PARTNER_HANDOFF_READY"})


@router.post("/api/v1/finance/referrals/{referral_id}/withdraw")
def fin06_withdraw_referral(
    referral_id: str, req: ReferralWithdrawRequest, platform: Platform
) -> JSONResponse:
    _enforce_live_finance_gate_with_audit(
        platform,
        req.context,
        "FIN-06",
        req.actor_id,
        "finance.fin06_withdraw_blocked",
        referral_id,
        {"reason": req.reason},
    )
    return respond({"referral_id": referral_id, "status": "WITHDRAWAL_REQUESTED"})


@router.get("/api/v1/finance/reconciliation")
def fin07_get_reconciliation(
    q: Annotated[FinanceOfferQuery, Query()], platform: Platform
) -> JSONResponse:
    ctx = _ctx_from_query(q)
    _enforce_live_finance_gate_with_audit(
        platform,
        ctx,
        "FIN-07",
        "ops_finance",
        "finance.fin07_reconciliation_blocked",
        ctx.partner_id,
        {},
    )
    return respond({"partner_id": ctx.partner_id, "records": []})


@router.post("/api/v1/finance/reconciliation/sync")
def fin07_sync_reconciliation(ctx: FinanceGateContext, platform: Platform) -> JSONResponse:
    _enforce_live_finance_gate_with_audit(
        platform,
        ctx,
        "FIN-07",
        "ops_finance",
        "finance.fin07_sync_blocked",
        ctx.partner_id,
        {},
    )
    return respond({"partner_id": ctx.partner_id, "synced": True})


# --- Privacy, consent, data export, deletion propagation (ID-03, OPS-06, OPS-10) -----------


@router.get("/api/v1/privacy/retention-policy", response_model=DpdpRetentionPolicy)
def get_public_retention_policy(_session: Session, platform: Platform) -> JSONResponse:
    with platform.lock:
        return respond(platform.privacy.retention_policy)


@router.get("/api/v1/consents", response_model=list[ConsentRecord])
def list_consents(
    session: Session, platform: Platform, subject_id: str | None = None
) -> JSONResponse:
    target = session.actor_id if session.role == SessionRole.FARMER else subject_id
    with platform.lock:
        records = [
            c
            for c in platform.privacy.consents.values()
            if target is None or c.subject_id == target
        ]
        return respond(records)


@router.post("/api/v1/consents", status_code=201, response_model=ConsentRecord)
def grant_consent(session: Session, req: GrantConsentRequest, platform: Platform) -> JSONResponse:
    now = utc_now()
    update: dict[str, Any] = {"actor_id": session.actor_id}
    if session.role == SessionRole.FARMER or not req.subject_id.strip():
        update["subject_id"] = session.actor_id
    req = req.model_copy(update=update)
    with platform.lock:
        consent = platform.privacy.grant_consent(req, now)
        platform.record_audit(
            now,
            consent.actor_id,
            "consent.granted",
            "CONSENT",
            str(consent.consent_id),
            "ALLOWED",
            f"Consent granted for purpose '{consent.purpose}' to '{consent.recipient}'",
            {"subject_id": consent.subject_id, "policy_version": consent.policy_version},
        )
        return respond(consent, 201)


@router.post("/api/v1/consents/{consent_id}/withdraw", response_model=WithdrawConsentResponse)
def withdraw_consent(
    session: Session,
    consent_id: uuid.UUID,
    req: WithdrawConsentRequest,
    platform: Platform,
) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(update={"actor_id": session.actor_id})
    with platform.lock:
        if session.role == SessionRole.FARMER:
            existing = platform.privacy.consents.get(consent_id)
            if existing is not None and existing.subject_id != session.actor_id:
                raise AuthRejection.forbidden(
                    "Farmers may only withdraw their own consent records."
                )
        resp = platform.privacy.withdraw_consent(consent_id, req, now)
        platform.record_audit(
            now,
            session.actor_id,
            "consent.withdrawn",
            "CONSENT",
            str(consent_id),
            "SHARING_BLOCKED",
            req.reason,
            {
                "rights_event_id": str(resp.rights_event_id),
                "future_sharing_blocked": resp.future_sharing_blocked,
                "external_erasure_promised": resp.external_erasure_promised,
                "active_legal_holds_count": len(resp.active_legal_holds),
            },
        )
        return respond(resp)


def _scope_subject(session: SessionIdentity, requested_subject: str) -> str:
    """Farmers always act on themselves; ops may name a subject (defaulting to themselves)."""
    if session.role == SessionRole.FARMER or not requested_subject.strip():
        return session.actor_id
    return requested_subject


@router.post("/api/v1/privacy/export", response_model=DataExportBundle)
def export_data(session: Session, req: DataExportRequest, platform: Platform) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(
        update={
            "actor_id": session.actor_id,
            "subject_id": _scope_subject(session, req.subject_id),
        }
    )
    with platform.lock:
        bundle = platform.privacy.export_subject_data(req, now)
        platform.record_audit(
            now,
            req.actor_id,
            "data_rights.export_generated",
            "SUBJECT",
            req.subject_id,
            "ALLOWED",
            "Scoped time-limited DPDP data export generated",
            {"export_id": str(bundle.export_id), "expires_at": json_dt(bundle.expires_at)},
        )
        return respond(bundle)


@router.post("/api/v1/privacy/deletions", response_model=DeletionPropagationReport)
def request_deletion(
    session: Session, req: DataDeletionRequest, platform: Platform
) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(
        update={
            "actor_id": session.actor_id,
            "subject_id": _scope_subject(session, req.subject_id),
        }
    )
    with platform.lock:
        report = platform.privacy.execute_deletion(req)
        platform.record_audit(
            now,
            req.actor_id,
            "data_rights.deletion_processed",
            "SUBJECT",
            req.subject_id,
            "PROCESSED",
            req.reason,
            {
                "rights_case_id": str(report.rights_case_id),
                "purged_object_storage": len(report.purged_object_storage_ids),
                "purged_search_index": len(report.purged_search_index_ids),
                "purged_cache": len(report.purged_cache_ids),
                "preserved_under_legal_hold": len(report.preserved_under_legal_hold_ids),
            },
        )
        return respond(report)


# --- Labour (Mazdoor) onboarding, dispatch, grievances (LAB-01, LAB-06) ---------------------


@router.get("/api/v1/labour/crews", response_model=list[CrewSchedule])
def list_crews(_session: Session, platform: Platform) -> JSONResponse:
    with platform.lock:
        return respond(platform.labour.schedules(utc_now()))


@router.post("/api/v1/labour/crews", status_code=201, response_model=CrewProfile)
def onboard_crew(session: OpsSession, req: OnboardCrewRequest, platform: Platform) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(update={"actor_id": session.actor_id})
    with platform.lock:
        registry_snapshot = platform.registry.clone()
        profile = platform.labour.onboard_crew(registry_snapshot, req, now)
        platform.record_audit(
            now,
            session.actor_id,
            "labour.crew_onboarded",
            "CREW",
            str(profile.crew_id),
            "ALLOWED",
            "Crew passed counsel labour terms, adult verification, lawful wage, and "
            "no-surveillance checks",
            {"wage_paise": profile.wage_paise, "region": profile.region},
        )
        return respond(profile, 201)


@router.post("/api/v1/labour/dispatch", status_code=201, response_model=DispatchConfirmation)
def dispatch_crew(session: Session, req: DispatchCrewRequest, platform: Platform) -> JSONResponse:
    now = utc_now()
    if session.role == SessionRole.FARMER or not req.farmer_id.strip():
        req = req.model_copy(update={"farmer_id": session.actor_id})
    with platform.lock:
        confirmation = platform.labour.dispatch_crew(platform.registry, platform.privacy, req, now)
        platform.record_audit(
            now,
            req.farmer_id,
            "labour.crew_dispatched",
            "DISPATCH",
            str(confirmation.dispatch_id),
            "ALLOWED",
            "Dispatch authorized with active DPDP consent, labour disclaimer, and zero worker "
            "surveillance",
            {
                "crew_id": str(confirmation.crew_id),
                "total_wage_paise": confirmation.total_wage_paise,
            },
        )
        return respond(confirmation, 201)


@router.get("/api/v1/labour/dispatches", response_model=list[DispatchConfirmation])
def list_dispatches(session: Session, platform: Platform) -> JSONResponse:
    with platform.lock:
        records = platform.labour.requests(platform.privacy, utc_now(), session.actor_id)
        return respond(records)


@router.get("/api/v1/ops/crew-requests", response_model=list[DispatchConfirmation])
def pending_dispatches(_session: OpsSession, platform: Platform) -> JSONResponse:
    with platform.lock:
        return respond(platform.labour.requests(platform.privacy, utc_now(), None))


@router.post("/api/v1/labour/dispatches/{dispatch_id}/cancel", response_model=DispatchConfirmation)
def cancel_dispatch(dispatch_id: uuid.UUID, session: Session, platform: Platform) -> JSONResponse:
    with platform.lock:
        item = platform.labour.get_booking(dispatch_id, session.actor_id).receipt
        item.status = "CANCELLED"
        platform.record_audit(
            utc_now(),
            session.actor_id,
            "labour.request_cancelled",
            "DISPATCH",
            str(dispatch_id),
            item.status,
            "Farmer cancelled pending request",
            {},
        )
        return respond(item)


@router.post("/api/v1/ops/crew-requests/{dispatch_id}/reply", response_model=DispatchConfirmation)
def record_crew_reply(
    dispatch_id: uuid.UUID, req: CrewReply, session: OpsSession, platform: Platform
) -> JSONResponse:
    with platform.lock:
        now = utc_now()
        item = platform.labour.record_reply(
            platform.registry, platform.privacy, dispatch_id, req, now
        )
        platform.record_audit(
            now,
            session.actor_id,
            "labour.crew_reply_recorded",
            "DISPATCH",
            str(dispatch_id),
            item.status,
            "Cooperative recorded crew response",
            {"reference": req.reference.strip(), "work_date": item.work_date.isoformat()},
        )
        return respond(item)


@router.get("/api/v1/labour/grievances", response_model=list[GrievanceRecord])
def list_grievances(session: Session, platform: Platform) -> JSONResponse:
    with platform.lock:
        grievances = platform.labour.grievances
        if session.role == SessionRole.FARMER:
            grievances = [g for g in grievances if g.reporter_id == session.actor_id]
        return respond(list(grievances))


@router.post("/api/v1/labour/grievances", status_code=201, response_model=GrievanceRecord)
def submit_grievance(
    session: Session, req: SubmitGrievanceRequest, platform: Platform
) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(update={"reporter_id": session.actor_id})
    with platform.lock:
        record = platform.labour.submit_grievance(req, now)
        platform.record_audit(
            now,
            record.reporter_id,
            "labour.grievance_submitted",
            "GRIEVANCE",
            str(record.grievance_id),
            "OPEN_ANTI_RETALIATION",
            "Non-retaliatory worker/service grievance logged",
            {"reporter_role": record.reporter_role.value, "anti_retaliation_protected": True},
        )
        return respond(record, 201)


# --- AI policy guard -------------------------------------------------------------------------


@router.post("/api/v1/policy/ai-action/check", response_model=AiActionCheckResponse)
def check_ai_action(req: AiActionCheckRequest) -> JSONResponse:
    return respond(ComplianceRegistry.evaluate_ai_action_policy(req))


# --- Ops compliance control plane (OPS role required) ----------------------------------------


@router.get("/api/v1/ops/compliance", response_model=ComplianceSnapshot)
def get_compliance_snapshot(_session: OpsSession, platform: Platform) -> JSONResponse:
    with platform.lock:
        return respond(platform.compliance_snapshot())


@router.put("/api/v1/ops/feature-flags", response_model=FeatureFlagEntry)
def update_feature_flag(
    session: OpsSession, req: UpdateFeatureFlagRequest, platform: Platform
) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(update={"actor_id": session.actor_id})
    with platform.lock:
        entry = platform.registry.set_feature_flag(req, now)
        platform.record_audit(
            now,
            session.actor_id,
            "ops.feature_flag_updated",
            "FEATURE_FLAG",
            entry.key.flag_id(),
            "ENABLED" if entry.enabled else "DISABLED",
            req.reason,
            {"enabled": entry.enabled},
        )
        return respond(entry)


@router.put("/api/v1/ops/retention-policy", response_model=DpdpRetentionPolicy)
def update_retention_policy(
    session: OpsSession, req: UpdateRetentionPolicyRequest, platform: Platform
) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(update={"actor_id": session.actor_id})
    with platform.lock:
        policy = platform.privacy.update_retention_policy(req, now)
        platform.record_audit(
            now,
            session.actor_id,
            "ops.retention_policy_updated",
            "DPDP_RETENTION",
            f"v{policy.policy_version}",
            "UPDATED",
            req.reason,
            {
                "raw_media_days": policy.raw_media_days,
                "unverified_drafts_days": policy.unverified_drafts_days,
                "transcripts_days": policy.transcripts_days,
            },
        )
        return respond(policy)


@router.post("/api/v1/ops/approvals", status_code=201, response_model=CounselApprovalRecord)
def record_approval(
    session: OpsSession, req: RecordApprovalRequest, platform: Platform
) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(update={"actor_id": session.actor_id})
    with platform.lock:
        rec = platform.registry.record_approval(req, now)
        platform.record_audit(
            now,
            session.actor_id,
            "ops.approval_recorded",
            "COMPLIANCE_APPROVAL",
            rec.gate_key.pascal,
            rec.status.pascal,
            f"Recorded approval reference {req.document_ref}",
            {"approver": rec.approver_name, "expires_at": json_dt(rec.expires_at)},
        )
        return respond(rec, 201)


@router.post("/api/v1/ops/partners/{partner_id}/revoke", response_model=PartnerApprovalRecord)
@router.post("/api/v1/ops/sources/{partner_id}/revoke", response_model=PartnerApprovalRecord)
def revoke_partner(
    session: OpsSession, partner_id: str, req: RevokePartnerRequest, platform: Platform
) -> JSONResponse:
    now = utc_now()
    with platform.lock:
        partner = platform.registry.revoke_partner(partner_id, req.reason)
        platform.record_audit(
            now,
            session.actor_id,
            "ops.partner_or_source_revoked",
            "PARTNER",
            partner.partner_id,
            "REVOKED",
            req.reason,
            {"kind": partner.kind.value},
        )
        return respond(partner)


@router.post("/api/v1/ops/legal-holds", status_code=201, response_model=LegalHoldRecord)
def create_legal_hold(
    session: OpsSession, req: CreateLegalHoldRequest, platform: Platform
) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(update={"actor_id": session.actor_id})
    with platform.lock:
        hold = platform.privacy.place_legal_hold(req, now)
        platform.record_audit(
            now,
            session.actor_id,
            "ops.legal_hold_placed",
            "LEGAL_HOLD",
            str(hold.hold_id),
            "ACTIVE",
            req.legal_basis,
            {"subject_id": hold.subject_id, "resource_scope": hold.resource_scope},
        )
        return respond(hold, 201)


@router.post("/api/v1/ops/legal-holds/{hold_id}/release", response_model=LegalHoldRecord)
def release_legal_hold(
    session: OpsSession,
    hold_id: uuid.UUID,
    req: ReleaseLegalHoldRequest,
    platform: Platform,
) -> JSONResponse:
    now = utc_now()
    req = req.model_copy(update={"actor_id": session.actor_id})
    with platform.lock:
        hold = platform.privacy.release_legal_hold(hold_id, req, now)
        platform.record_audit(
            now,
            session.actor_id,
            "ops.legal_hold_released",
            "LEGAL_HOLD",
            str(hold.hold_id),
            "RELEASED",
            req.reason,
            {"subject_id": hold.subject_id},
        )
        return respond(hold)


@router.get("/api/v1/ops/audit", response_model=list[AuditEvent])
def list_audit_events(_session: OpsSession, platform: Platform) -> JSONResponse:
    with platform.lock:
        return respond(list(reversed(platform.audit_log)))
