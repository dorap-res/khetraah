"""Unit tests for compliance, finance, privacy and labour domain rules."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from khetraah_api import finance
from khetraah_api.compliance import (
    DEFAULT_PILOT_REGION,
    INDIA_CLOUD_PARTNER_ID,
    SARVAM_PARTNER_ID,
    ComplianceRegistry,
)
from khetraah_api.contracts import (
    AiActionCheckRequest,
    AiProposedActionKind,
    ApprovalStatus,
    Channel,
    CreateLegalHoldRequest,
    DataDeletionRequest,
    DataExportRequest,
    FinanceGateContext,
    GateKey,
    GrantConsentRequest,
    HypotheticalEstimateRequest,
    ManualHandoffRequest,
    OnboardCrewRequest,
    OnboardPilotFarmerRequest,
    PartnerKind,
    RecordApprovalRequest,
    ReleaseLegalHoldRequest,
    ServiceCategory,
    StoredArtifact,
    StoredArtifactKind,
    TenantBrandingConfig,
    UpdateFeatureFlagRequest,
    UpdateRetentionPolicyRequest,
    WithdrawConsentRequest,
)
from khetraah_api.errors import (
    AiPolicyBlocked,
    ComplianceGateClosed,
    FinanceGateClosed,
    ForbiddenCredentialField,
    LabourComplianceViolation,
    PrivacyViolation,
    ValidationFailed,
)
from khetraah_api.platform import CompliancePlatform
from khetraah_api.privacy import PrivacyEngine
from khetraah_api.timeutil import display_dt


def _now() -> datetime:
    return datetime.now(UTC)


def _crew_request(**overrides: object) -> OnboardCrewRequest:
    base: dict[str, object] = {
        "actor_id": "ops",
        "crew_name": "Crew",
        "region": DEFAULT_PILOT_REGION,
        "capacity": 4,
        "wage_paise": 50_000,
        "statutory_min_wage_paise": 45_000,
        "all_workers_adult_verified": True,
        "continuous_location_surveillance": False,
        "accepted_labour_terms_version": "COUNSEL-LAB-2026-01",
    }
    base.update(overrides)
    return OnboardCrewRequest.model_validate(base)


def _onboard_request() -> OnboardPilotFarmerRequest:
    return OnboardPilotFarmerRequest(
        farmer_id="f1",
        region=DEFAULT_PILOT_REGION,
        channel=Channel.PWA,
        invite_code="KHED-001",
        dpdp_notice_acknowledged=True,
        labour_terms_acknowledged=True,
    )


# --- Compliance register --------------------------------------------------------------


def test_empty_registry_fails_closed_for_pilot_and_finance() -> None:
    now = _now()
    platform = CompliancePlatform.new_empty_fail_closed(now)

    with pytest.raises(ComplianceGateClosed) as onboard:
        platform.onboard_pilot_farmer(_onboard_request(), now)
    problem = onboard.value.to_problem_details()
    assert problem.code == "GATE_CLOSED_PILOTDPDPNOTICES"
    assert problem.detail == "Missing required written approval record for PilotDpdpNotices"

    with pytest.raises(FinanceGateClosed):
        finance.enforce_live_finance_gate(
            platform.registry,
            FinanceGateContext(
                region=DEFAULT_PILOT_REGION,
                channel=Channel.PWA,
                partner_id="demo_regulated_lender",
            ),
            "FIN-04",
            now,
        )


def test_india_region_alone_without_dpdp_controls_fails_closed() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    platform.registry.partners[INDIA_CLOUD_PARTNER_ID].dpdp_controls_validated = False

    with pytest.raises(ComplianceGateClosed) as err:
        platform.registry.check_pilot_onboarding_readiness(now)
    assert err.value.gate == "DPDP_CONTROLS"


def test_non_india_cloud_region_fails_closed() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    platform.registry.partners[INDIA_CLOUD_PARTNER_ID].hosting_region = "us-east-1"

    with pytest.raises(ComplianceGateClosed) as err:
        platform.registry.check_pilot_onboarding_readiness(now)
    assert err.value.gate == "INDIA_CLOUD_REGION"


def test_staged_pilot_onboarding_is_audited_with_signoff_refs() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    resp = platform.onboard_pilot_farmer(_onboard_request(), now)
    assert resp.status == "ONBOARDED_PILOT"
    assert resp.dpdp_approval_ref == "COUNSEL-DPDP-2026-01"
    assert resp.labour_approval_ref == "COUNSEL-LAB-2026-01"
    event = platform.audit_log[-1]
    assert event.action == "pilot.farmer_onboarded"
    assert event.metadata["channel"] == "PWA"
    assert event.metadata["sarvam_dpa_ref"] == "DPA-SARVAM-2026-01"


def test_onboarding_requires_invite_and_acknowledgements() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    with pytest.raises(ValidationFailed):
        platform.onboard_pilot_farmer(
            _onboard_request().model_copy(update={"invite_code": " "}), now
        )
    with pytest.raises(ValidationFailed):
        platform.onboard_pilot_farmer(
            _onboard_request().model_copy(update={"labour_terms_acknowledged": False}), now
        )


def test_cannot_enable_finance_flag_without_rbi_counsel_and_re_contract() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    with pytest.raises(FinanceGateClosed) as err:
        platform.registry.set_feature_flag(
            UpdateFeatureFlagRequest(
                actor_id="ops_admin",
                region=DEFAULT_PILOT_REGION,
                category=ServiceCategory.FINANCE,
                channel=Channel.PWA,
                enabled=True,
                reason="Attempting premature launch",
            ),
            now,
        )
    assert err.value.reason == (
        "Cannot enable live Finance flag without RBI counsel signoff: Compliance gate closed "
        "(RBILENDINGCOUNSEL): Approval for RbiLendingCounsel is Pending, not APPROVED"
    )


def test_finance_gate_opens_only_with_all_signoffs_flag_and_contracted_lender() -> None:
    now = _now()
    registry = ComplianceRegistry.pilot_non_lending_staged(now)
    expires = now + timedelta(days=30)
    for gate in (GateKey.RBI_LENDING_COUNSEL, GateKey.RBI_REGULATED_ENTITY_CONTRACT):
        registry.record_approval(
            RecordApprovalRequest(
                gate_key=gate,
                status=ApprovalStatus.APPROVED,
                approver_name="Counsel",
                approver_role="RBI",
                document_ref=f"DOC-{gate.value}",
                expires_at=expires,
            ),
            now,
        )
    registry.set_feature_flag(
        UpdateFeatureFlagRequest(
            region=DEFAULT_PILOT_REGION,
            category=ServiceCategory.FINANCE,
            channel=Channel.PWA,
            enabled=True,
            reason="All signoffs recorded",
        ),
        now,
    )
    ctx = FinanceGateContext(
        region=DEFAULT_PILOT_REGION, channel=Channel.PWA, partner_id="demo_regulated_lender"
    )
    # Uncontracted lender partner still blocks.
    with pytest.raises(FinanceGateClosed) as err:
        finance.enforce_live_finance_gate(registry, ctx, "FIN-04", now)
    assert "PARTNER_STATUS" in err.value.reason

    lender = registry.partners["demo_regulated_lender"]
    lender.status = ApprovalStatus.APPROVED
    lender.dpa_document_ref = "RE-CONTRACT-1"
    lender.dpdp_controls_validated = True
    lender.expires_at = expires
    finance.enforce_live_finance_gate(registry, ctx, "FIN-04", now)
    checklist = finance.build_educational_checklist(
        registry, DEFAULT_PILOT_REGION, Channel.PWA, now
    )
    assert checklist.finance_gate_status == "LIVE_ENABLED"

    # Expiry closes the gate again.
    with pytest.raises(FinanceGateClosed):
        finance.enforce_live_finance_gate(registry, ctx, "FIN-04", expires + timedelta(seconds=1))


def test_partner_kind_mismatch_and_missing_partner_fail_closed() -> None:
    now = _now()
    registry = ComplianceRegistry.pilot_non_lending_staged(now)
    with pytest.raises(ComplianceGateClosed) as kind:
        registry.is_partner_active(SARVAM_PARTNER_ID, PartnerKind.CLOUD_HOSTING, now)
    assert kind.value.gate == "PARTNER_KIND"
    assert kind.value.reason == "Partner 'sarvam_ai' has kind AiProcessor, expected CloudHosting"
    with pytest.raises(ComplianceGateClosed) as missing:
        registry.is_partner_active("unknown", None, now)
    assert missing.value.gate == "PARTNER_DPA"


def test_ai_processor_must_not_train_on_farmer_data() -> None:
    now = _now()
    registry = ComplianceRegistry.pilot_non_lending_staged(now)
    registry.partners[SARVAM_PARTNER_ID].no_training_on_farmer_data = False
    with pytest.raises(ComplianceGateClosed) as err:
        registry.is_partner_active(SARVAM_PARTNER_ID, PartnerKind.AI_PROCESSOR, now)
    assert err.value.gate == "AI_PRIVACY_LIMITS"


def test_tenant_branding_blocks_public_khetraah_without_trademark_clearance() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    public = TenantBrandingConfig(
        tenant_brand_name="KhetRaah Official",
        allowed_domain="khetraah.in",
        invite_only=False,
        public_store_listing_enabled=True,
        trademark_clearance_approved=False,
        pilot_disclaimer="",
    )
    with pytest.raises(ComplianceGateClosed) as err:
        platform.registry.update_tenant_branding(public, now)
    assert err.value.gate == "TRADEMARK_AND_DOMAIN_CLEARANCE"

    # Recording trademark clearance unlocks public branding and flips the tenant flag.
    platform.registry.record_approval(
        RecordApprovalRequest(
            gate_key=GateKey.TRADEMARK_AND_DOMAIN_CLEARANCE,
            status=ApprovalStatus.APPROVED,
            approver_name="IP Counsel",
            approver_role="TRADEMARK_COUNSEL",
            document_ref="TM-OK",
            expires_at=now + timedelta(days=10),
        ),
        now,
    )
    assert platform.registry.tenant.trademark_clearance_approved is True
    updated = platform.registry.update_tenant_branding(public, now)
    assert updated.trademark_clearance_approved is True


def test_ai_policy_blocks_automated_wage_lending_access_and_external_erasure() -> None:
    for action in (
        AiProposedActionKind.AUTOMATED_WAGE_DECISION,
        AiProposedActionKind.AUTOMATED_LENDING_DECISION,
        AiProposedActionKind.AUTOMATED_ACCESS_DECISION,
        AiProposedActionKind.PROMISE_EXTERNAL_ERASURE,
    ):
        with pytest.raises(AiPolicyBlocked):
            ComplianceRegistry.evaluate_ai_action_policy(
                AiActionCheckRequest(
                    actor_model_id="sarvam-105b", action=action, subject_id="farmer_001"
                )
            )

    allowed = ComplianceRegistry.evaluate_ai_action_policy(
        AiActionCheckRequest(
            actor_model_id="sarvam-105b",
            action=AiProposedActionKind.CREATE_TASK_DRAFT,
            subject_id="farmer_001",
        )
    )
    assert allowed.allowed and allowed.proposal_only
    assert allowed.reason.startswith("Proposal-only action CreateTaskDraft by model 'sarvam-105b'")


def test_compliance_snapshot_is_sorted_and_lists_active_holds_only() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    snap = platform.compliance_snapshot()
    assert [a.gate_key.pascal for a in snap.approvals] == sorted(
        a.gate_key.pascal for a in snap.approvals
    )
    assert [p.partner_id for p in snap.partners] == sorted(p.partner_id for p in snap.partners)
    assert [f.key.flag_id() for f in snap.feature_flags] == sorted(
        f.key.flag_id() for f in snap.feature_flags
    )
    assert all(
        not f.enabled for f in snap.feature_flags if f.key.category == ServiceCategory.FINANCE
    )
    assert snap.active_legal_holds == []


# --- Finance fallbacks ------------------------------------------------------------------


def test_truthful_finance_fallback_never_submits_and_rejects_credentials() -> None:
    now = _now()
    est = finance.calculate_hypothetical_estimate(
        HypotheticalEstimateRequest(
            commodity="WHEAT",
            declared_value_paise=10_000_000,
            indicative_ltv_percent=70,
            indicative_annual_rate_bps=1000,
            tenure_days=180,
        )
    )
    assert est.is_hypothetical
    assert not est.is_live_offer
    assert not est.outbound_referral_sent
    assert est.indicative_principal_paise == 7_000_000
    assert est.indicative_interest_paise == (7_000_000 * 1000 * 180) // (10_000 * 365)
    assert est.indicative_total_repayable_paise == (
        est.indicative_principal_paise + est.indicative_interest_paise
    )

    receipt = finance.create_manual_handoff_receipt(
        ManualHandoffRequest(
            subject_id="f1",
            warehouse_receipt_ref="WDRA-2026-009",
            commodity="WHEAT",
            notes="Will visit district bank branch",
        ),
        now,
    )
    assert receipt.submission_status == "NOT_SUBMITTED"
    assert not receipt.outbound_referral_sent
    assert not receipt.lender_approval_claimed

    with pytest.raises(ForbiddenCredentialField) as err:
        finance.create_manual_handoff_receipt(
            ManualHandoffRequest(subject_id="f1", commodity="WHEAT", notes="my otp:123456"), now
        )
    assert err.value.field == "notes (otp)"


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"declared_value_paise": 0}, "declared_value_paise must be positive"),
        ({"indicative_ltv_percent": 0}, "indicative_ltv_percent must be between 1 and 80"),
        ({"indicative_ltv_percent": 81}, "indicative_ltv_percent must be between 1 and 80"),
        ({"tenure_days": 0}, "tenure_days must be between 1 and 365"),
        ({"tenure_days": 366}, "tenure_days must be between 1 and 365"),
    ],
)
def test_hypothetical_estimate_validation(overrides: dict[str, int], message: str) -> None:
    base = {
        "commodity": "WHEAT",
        "declared_value_paise": 1000,
        "indicative_ltv_percent": 50,
        "indicative_annual_rate_bps": 900,
        "tenure_days": 90,
    }
    with pytest.raises(ValidationFailed) as err:
        finance.calculate_hypothetical_estimate(
            HypotheticalEstimateRequest.model_validate({**base, **overrides})
        )
    assert err.value.message == message


def test_credential_scan_is_recursive_and_case_insensitive() -> None:
    finance.reject_financial_credentials(None)
    finance.reject_financial_credentials({"receipt": "ok", "items": [{"commodity": "WHEAT"}]})
    with pytest.raises(ForbiddenCredentialField) as err:
        finance.reject_financial_credentials({"nested": [{"Customer_Aadhaar_No": "x"}]})
    assert err.value.field == "Customer_Aadhaar_No"
    with pytest.raises(ForbiddenCredentialField) as first:
        finance.reject_financial_credentials({"z_cvv": 1, "a_otp": 2})
    assert first.value.field == "a_otp"


# --- Privacy: consent, legal holds, deletion propagation -----------------------------------


def _artifact(
    artifact_id: str, subject: str, kind: StoredArtifactKind, scope: str, now: datetime
) -> StoredArtifact:
    return StoredArtifact(
        artifact_id=artifact_id, subject_id=subject, kind=kind, resource_scope=scope, created_at=now
    )


def _deletion(subject: str) -> DataDeletionRequest:
    return DataDeletionRequest(
        subject_id=subject, actor_id=subject, reason="Subject requested erasure"
    )


def _hold(subject: str, scope: str) -> CreateLegalHoldRequest:
    return CreateLegalHoldRequest(
        actor_id="ops_legal",
        subject_id=subject,
        resource_scope=scope,
        legal_basis="Dispute",
        plain_language_explanation="Held for dispute",
    )


def test_consent_withdrawal_blocks_sharing_and_deletion_preserves_legal_holds() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)

    updated = platform.privacy.update_retention_policy(
        UpdateRetentionPolicyRequest(
            actor_id="ops_dpo",
            reason="Counsel tightened raw audio retention",
            raw_media_days=15,
            unverified_drafts_days=30,
            transcripts_days=180,
            ai_checkpoint_ttl_hours=12,
            audit_and_financial_days=2555,
        ),
        now,
    )
    assert updated.raw_media_days == 15
    assert updated.policy_version == 2

    consent = platform.privacy.grant_consent(
        GrantConsentRequest(
            subject_id="farmer_pilot_001",
            actor_id="farmer_pilot_001",
            purpose="LABOUR_BOOKING",
            recipient="crew_a",
            field_scope=["coarse_village"],
            policy_version="COUNSEL-DPDP-2026-01",
            locale="mr-IN",
            ttl_days=30,
        ),
        now,
    )
    assert (
        platform.privacy.find_active_consent("farmer_pilot_001", "LABOUR_BOOKING", now) == consent
    )

    withdraw = platform.privacy.withdraw_consent(
        consent.consent_id,
        WithdrawConsentRequest(
            actor_id="farmer_pilot_001", reason="No longer want partner sharing"
        ),
        now,
    )
    assert withdraw.future_sharing_blocked
    assert not withdraw.external_erasure_promised
    assert platform.privacy.find_active_consent("farmer_pilot_001", "LABOUR_BOOKING", now) is None

    with pytest.raises(PrivacyViolation) as check:
        platform.privacy.verify_sharing_consent(
            consent.consent_id, "farmer_pilot_001", "LABOUR_BOOKING", now
        )
    assert check.value.code == "CONSENT_WITHDRAWN"

    platform.privacy.place_legal_hold(
        CreateLegalHoldRequest(
            actor_id="ops_legal",
            subject_id="farmer_pilot_001",
            resource_scope="dispute_case_001",
            legal_basis="Active wage dispute evidence",
            plain_language_explanation="Transcript is preserved until your open wage dispute is resolved.",
        ),
        now,
    )

    report = platform.privacy.execute_deletion(_deletion("farmer_pilot_001"))
    assert "media_voice_001" in report.purged_object_storage_ids
    assert "draft_plan_001" in report.purged_object_storage_ids
    assert "draft_plan_001" in report.purged_search_index_ids
    assert "media_voice_001" in report.purged_cache_ids
    assert "transcript_001" in report.preserved_under_legal_hold_ids
    assert len(report.active_legal_holds) == 1
    assert not report.external_erasure_promised


def test_consent_checks_subject_purpose_existence_and_expiry() -> None:
    now = _now()
    engine = PrivacyEngine(PrivacyEngine.default_policy(now))
    consent = engine.grant_consent(
        GrantConsentRequest(
            subject_id="f1",
            actor_id="f1",
            purpose="LABOUR_BOOKING",
            recipient="crew",
            field_scope=["village"],
            policy_version="v1",
            locale="hi-IN",
            ttl_days=1,
        ),
        now,
    )
    cases = [
        (uuid.uuid4(), "f1", "LABOUR_BOOKING", now, "CONSENT_NOT_FOUND"),
        (consent.consent_id, "f2", "LABOUR_BOOKING", now, "CONSENT_SUBJECT_MISMATCH"),
        (consent.consent_id, "f1", "FINANCE", now, "CONSENT_PURPOSE_MISMATCH"),
        (consent.consent_id, "f1", "LABOUR_BOOKING", now + timedelta(days=2), "CONSENT_EXPIRED"),
    ]
    for consent_id, subject, purpose, at, code in cases:
        with pytest.raises(PrivacyViolation) as err:
            engine.verify_sharing_consent(consent_id, subject, purpose, at)
        assert err.value.code == code
    assert (
        engine.verify_sharing_consent(consent.consent_id, "f1", "LABOUR_BOOKING", now) is not None
    )

    with pytest.raises(PrivacyViolation) as expired:
        engine.verify_sharing_consent(
            consent.consent_id, "f1", "LABOUR_BOOKING", now + timedelta(days=2)
        )
    assert expired.value.reason == f"Consent expired at {display_dt(consent.expires_at)}"


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"subject_id": " "}, "subject_id, purpose, and recipient are required"),
        ({"field_scope": []}, "field_scope must specify at least one minimal data field"),
        ({"ttl_days": 0}, "ttl_days must be greater than zero"),
    ],
)
def test_grant_consent_validation(overrides: dict[str, object], message: str) -> None:
    engine = PrivacyEngine(PrivacyEngine.default_policy(_now()))
    base: dict[str, object] = {
        "subject_id": "f1",
        "purpose": "LABOUR_BOOKING",
        "recipient": "crew",
        "field_scope": ["village"],
        "policy_version": "v1",
        "locale": "mr-IN",
        "ttl_days": 30,
    }
    with pytest.raises(ValidationFailed) as err:
        engine.grant_consent(GrantConsentRequest.model_validate({**base, **overrides}), _now())
    assert err.value.message == message


def test_retention_policy_rejects_zero_durations_and_blank_reason() -> None:
    engine = PrivacyEngine(PrivacyEngine.default_policy(_now()))
    base = {
        "reason": "ok",
        "raw_media_days": 1,
        "unverified_drafts_days": 1,
        "transcripts_days": 1,
        "ai_checkpoint_ttl_hours": 1,
        "audit_and_financial_days": 1,
    }
    with pytest.raises(ValidationFailed):
        engine.update_retention_policy(
            UpdateRetentionPolicyRequest.model_validate({**base, "transcripts_days": 0}), _now()
        )
    with pytest.raises(ValidationFailed):
        engine.update_retention_policy(
            UpdateRetentionPolicyRequest.model_validate({**base, "reason": "  "}), _now()
        )
    assert engine.retention_policy.policy_version == 1


def test_preserves_audit_or_financial_only_in_object_storage() -> None:
    now = _now()
    engine = PrivacyEngine(PrivacyEngine.default_policy(now))
    engine.store_artifact(
        _artifact("audit_obj_001", "farmer_1", StoredArtifactKind.AUDIT_OR_FINANCIAL, "ledger", now)
    )
    engine.store_artifact(
        _artifact("media_001", "farmer_1", StoredArtifactKind.RAW_MEDIA, "voice", now)
    )
    # Direct insertion into search index and cache does not trigger audit/financial preservation.
    engine.search_index["audit_idx_direct"] = _artifact(
        "audit_idx_direct", "farmer_1", StoredArtifactKind.AUDIT_OR_FINANCIAL, "ledger", now
    )
    engine.cache_store["audit_cache_direct"] = _artifact(
        "audit_cache_direct", "farmer_1", StoredArtifactKind.AUDIT_OR_FINANCIAL, "ledger", now
    )

    report = engine.execute_deletion(_deletion("farmer_1"))

    assert report.purged_object_storage_ids == ["media_001"]
    assert report.purged_search_index_ids == ["audit_idx_direct"]
    assert report.purged_cache_ids == ["audit_cache_direct", "media_001"]
    assert report.preserved_under_legal_hold_ids == ["audit_obj_001"]
    assert "audit_obj_001" in engine.object_storage
    assert "audit_idx_direct" not in engine.search_index
    assert "audit_cache_direct" not in engine.cache_store


def test_scoped_legal_hold_preserves_across_all_stores_and_deduplicates_ids() -> None:
    now = _now()
    engine = PrivacyEngine(PrivacyEngine.default_policy(now))
    engine.store_artifact(
        _artifact("draft_held", "farmer_1", StoredArtifactKind.UNVERIFIED_DRAFT, "dispute_42", now)
    )
    engine.store_artifact(
        _artifact(
            "draft_free", "farmer_1", StoredArtifactKind.UNVERIFIED_DRAFT, "general_drafts", now
        )
    )
    engine.place_legal_hold(_hold("farmer_1", "dispute_42"), now)

    report = engine.execute_deletion(_deletion("farmer_1"))

    assert report.purged_object_storage_ids == ["draft_free"]
    assert report.purged_search_index_ids == ["draft_free"]
    assert report.purged_cache_ids == ["draft_free"]
    assert report.preserved_under_legal_hold_ids == ["draft_held"]
    assert "draft_held" in engine.object_storage
    assert "draft_held" in engine.search_index
    assert "draft_held" in engine.cache_store


def test_wildcard_legal_hold_preserves_all_stores_for_subject_only() -> None:
    now = _now()
    engine = PrivacyEngine(PrivacyEngine.default_policy(now))
    engine.store_artifact(
        _artifact("media_1", "farmer_1", StoredArtifactKind.RAW_MEDIA, "voice", now)
    )
    engine.store_artifact(
        _artifact("transcript_1", "farmer_1", StoredArtifactKind.TRANSCRIPT, "call_logs", now)
    )
    engine.store_artifact(
        _artifact(
            "other_subject_draft", "farmer_2", StoredArtifactKind.UNVERIFIED_DRAFT, "drafts", now
        )
    )
    engine.place_legal_hold(_hold("farmer_1", "*"), now)

    report = engine.execute_deletion(_deletion("farmer_1"))

    assert report.purged_object_storage_ids == []
    assert report.purged_search_index_ids == []
    assert report.purged_cache_ids == []
    assert report.preserved_under_legal_hold_ids == ["media_1", "transcript_1"]
    assert "other_subject_draft" in engine.object_storage
    assert "other_subject_draft" in engine.search_index
    assert "other_subject_draft" in engine.cache_store


def test_released_legal_hold_allows_subsequent_deletion() -> None:
    now = _now()
    engine = PrivacyEngine(PrivacyEngine.default_policy(now))
    engine.store_artifact(
        _artifact(
            "draft_dispute", "farmer_1", StoredArtifactKind.UNVERIFIED_DRAFT, "dispute_99", now
        )
    )
    hold = engine.place_legal_hold(_hold("farmer_1", "dispute_99"), now)

    first = engine.execute_deletion(_deletion("farmer_1"))
    assert first.purged_object_storage_ids == []
    assert first.preserved_under_legal_hold_ids == ["draft_dispute"]

    released = engine.release_legal_hold(
        hold.hold_id,
        ReleaseLegalHoldRequest(actor_id="ops_legal", reason="Dispute resolved"),
        now + timedelta(hours=1),
    )
    assert released.active is False
    assert released.released_by == "ops_legal"

    second = engine.execute_deletion(_deletion("farmer_1"))
    assert second.purged_object_storage_ids == ["draft_dispute"]
    assert second.purged_search_index_ids == ["draft_dispute"]
    assert second.purged_cache_ids == ["draft_dispute"]
    assert second.preserved_under_legal_hold_ids == []
    assert not engine.object_storage and not engine.search_index and not engine.cache_store


def test_deletion_report_returns_sorted_purged_and_preserved_ids() -> None:
    now = _now()
    engine = PrivacyEngine(PrivacyEngine.default_policy(now))
    for artifact_id in ("z_draft", "a_draft", "m_draft"):
        engine.store_artifact(
            _artifact(
                artifact_id, "farmer_1", StoredArtifactKind.UNVERIFIED_DRAFT, "free_scope", now
            )
        )
    for artifact_id in ("z_held", "a_held", "m_held"):
        engine.store_artifact(
            _artifact(
                artifact_id, "farmer_1", StoredArtifactKind.UNVERIFIED_DRAFT, "held_scope", now
            )
        )
    engine.place_legal_hold(_hold("farmer_1", "held_scope"), now)

    report = engine.execute_deletion(_deletion("farmer_1"))

    expected = ["a_draft", "m_draft", "z_draft"]
    assert report.purged_object_storage_ids == expected
    assert report.purged_search_index_ids == expected
    assert report.purged_cache_ids == expected
    assert report.preserved_under_legal_hold_ids == ["a_held", "m_held", "z_held"]
    assert "3 item(s) were preserved" in report.plain_language_summary


def test_export_bundle_deduplicates_artifacts_and_expires_in_24h() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    bundle = platform.privacy.export_subject_data(
        DataExportRequest(subject_id="farmer_pilot_001", actor_id="farmer_pilot_001"), now
    )
    ids = [a.artifact_id for a in bundle.artifacts]
    assert sorted(ids) == ["draft_plan_001", "media_voice_001", "transcript_001"]
    assert len(ids) == len(set(ids))
    assert bundle.expires_at - bundle.generated_at == timedelta(hours=24)


# --- Labour ------------------------------------------------------------------------------


def test_labour_gate_enforces_adult_wage_surveillance_and_expiry() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)

    with pytest.raises(LabourComplianceViolation) as low_wage:
        platform.labour.onboard_crew(platform.registry, _crew_request(wage_paise=30_000), now)
    assert low_wage.value.code == "UNLAWFUL_WAGE_BELOW_MINIMUM"
    assert low_wage.value.to_problem_details().status == 422

    with pytest.raises(LabourComplianceViolation) as surveillance:
        platform.labour.onboard_crew(
            platform.registry, _crew_request(continuous_location_surveillance=True), now
        )
    assert surveillance.value.code == "WORKER_SURVEILLANCE_PROHIBITED"

    with pytest.raises(LabourComplianceViolation) as minors:
        platform.labour.onboard_crew(
            platform.registry, _crew_request(all_workers_adult_verified=False), now
        )
    assert minors.value.code == "ADULT_VERIFICATION_REQUIRED"

    with pytest.raises(ComplianceGateClosed):
        platform.labour.onboard_crew(platform.registry, _crew_request(), now + timedelta(days=365))


def test_crew_defaults_terms_version_to_counsel_signoff() -> None:
    now = _now()
    platform = CompliancePlatform.new_pilot_staged(now)
    crew = platform.labour.onboard_crew(
        platform.registry, _crew_request(accepted_labour_terms_version=" "), now
    )
    assert crew.labour_terms_version == "COUNSEL-LAB-2026-01"
    with pytest.raises(ValidationFailed):
        platform.labour.onboard_crew(platform.registry, _crew_request(capacity=0), now)
