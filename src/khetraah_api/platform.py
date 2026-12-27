"""Aggregate in-memory compliance platform state and audit log."""

from __future__ import annotations

import threading
import uuid
from datetime import datetime
from typing import Any

from .compliance import DEFAULT_PILOT_REGION, ComplianceRegistry
from .contracts import (
    AuditEvent,
    ComplianceSnapshot,
    OnboardCrewRequest,
    OnboardPilotFarmerRequest,
    OnboardPilotFarmerResponse,
    StoredArtifact,
    StoredArtifactKind,
)
from .errors import DomainError, ValidationFailed
from .labour import LabourEngine
from .privacy import PrivacyEngine


class CompliancePlatform:
    """Registry + privacy + labour engines and the append-only audit log.

    ``lock`` is re-entrant; hold it for any read-modify-write sequence because FastAPI
    runs synchronous handlers on a thread pool.
    """

    def __init__(
        self,
        registry: ComplianceRegistry,
        privacy: PrivacyEngine,
        labour: LabourEngine,
    ) -> None:
        self.registry = registry
        self.privacy = privacy
        self.labour = labour
        self.audit_log: list[AuditEvent] = []
        self.lock = threading.RLock()

    @classmethod
    def new_pilot_staged(cls, now: datetime) -> CompliancePlatform:
        registry = ComplianceRegistry.pilot_non_lending_staged(now)
        privacy = PrivacyEngine(PrivacyEngine.default_policy(now))
        labour = LabourEngine()

        # Seed one synthetic verified pilot crew for Khed FPO pilot exploration.
        try:
            labour.onboard_crew(
                registry,
                OnboardCrewRequest(
                    actor_id="fpo_ops_khed",
                    crew_name="Khed Verified Harvest Crew A",
                    region=DEFAULT_PILOT_REGION,
                    capacity=6,
                    wage_paise=50_000,
                    statutory_min_wage_paise=45_000,
                    all_workers_adult_verified=True,
                    continuous_location_surveillance=False,
                    accepted_labour_terms_version="COUNSEL-LAB-2026-01",
                ),
                now,
            )
        except DomainError:
            pass

        # Seed synthetic pilot farmer artifacts so deletion & legal hold propagation can be exercised.
        for artifact_id, kind, scope in (
            ("media_voice_001", StoredArtifactKind.RAW_MEDIA, "voice_recordings"),
            ("draft_plan_001", StoredArtifactKind.UNVERIFIED_DRAFT, "unverified_drafts"),
            ("transcript_001", StoredArtifactKind.TRANSCRIPT, "dispute_case_001"),
        ):
            privacy.store_artifact(
                StoredArtifact(
                    artifact_id=artifact_id,
                    subject_id="farmer_pilot_001",
                    kind=kind,
                    resource_scope=scope,
                    created_at=now,
                )
            )

        return cls(registry, privacy, labour)

    @classmethod
    def new_empty_fail_closed(cls, now: datetime) -> CompliancePlatform:
        return cls(
            ComplianceRegistry.empty_fail_closed(),
            PrivacyEngine(PrivacyEngine.default_policy(now)),
            LabourEngine(),
        )

    def record_audit(
        self,
        now: datetime,
        actor_id: str,
        action: str,
        resource_type: str,
        resource_id: str,
        outcome: str,
        reason: str,
        metadata: Any,
    ) -> AuditEvent:
        event = AuditEvent(
            event_id=uuid.uuid4(),
            occurred_at=now,
            actor_id=str(actor_id),
            action=action,
            resource_type=resource_type,
            resource_id=str(resource_id),
            outcome=outcome,
            reason=str(reason),
            metadata=metadata,
        )
        with self.lock:
            self.audit_log.append(event)
        return event

    def onboard_pilot_farmer(
        self, req: OnboardPilotFarmerRequest, now: datetime
    ) -> OnboardPilotFarmerResponse:
        if self.registry.tenant.invite_only and not req.invite_code.strip():
            raise ValidationFailed(
                "An FPO invitation code is required for invite-only pilot onboarding."
            )
        if not req.dpdp_notice_acknowledged or not req.labour_terms_acknowledged:
            raise ValidationFailed(
                "Farmer must acknowledge counsel-reviewed DPDP privacy notice and labour "
                "platform terms."
            )

        dpdp_ref, labour_ref, sarvam_ref, cloud_ref = (
            self.registry.check_pilot_onboarding_readiness(now)
        )

        self.record_audit(
            now,
            req.farmer_id,
            "pilot.farmer_onboarded",
            "FARMER",
            req.farmer_id,
            "ALLOWED",
            "All pilot DPDP, labour, Sarvam AI DPA, and India Cloud DPA signoffs active",
            {
                "region": req.region,
                "channel": req.channel.value,
                "dpdp_ref": dpdp_ref,
                "labour_ref": labour_ref,
                "sarvam_dpa_ref": sarvam_ref,
                "cloud_dpa_ref": cloud_ref,
            },
        )

        return OnboardPilotFarmerResponse(
            farmer_id=req.farmer_id,
            status="ONBOARDED_PILOT",
            tenant_brand_name=self.registry.tenant.tenant_brand_name,
            dpdp_approval_ref=dpdp_ref,
            labour_approval_ref=labour_ref,
            sarvam_dpa_ref=sarvam_ref,
            cloud_dpa_ref=cloud_ref,
            onboarded_at=now,
        )

    def compliance_snapshot(self) -> ComplianceSnapshot:
        approvals = sorted(self.registry.approvals.values(), key=lambda a: a.gate_key.pascal)
        partners = sorted(self.registry.partners.values(), key=lambda p: p.partner_id)
        feature_flags = sorted(self.registry.feature_flags.values(), key=lambda f: f.key.flag_id())
        active_legal_holds = [h for h in self.privacy.legal_holds.values() if h.active]

        return ComplianceSnapshot(
            tenant=self.registry.tenant.model_copy(deep=True),
            retention_policy=self.privacy.retention_policy.model_copy(deep=True),
            approvals=[a.model_copy(deep=True) for a in approvals],
            partners=[p.model_copy(deep=True) for p in partners],
            feature_flags=[f.model_copy(deep=True) for f in feature_flags],
            active_legal_holds=[h.model_copy(deep=True) for h in active_legal_holds],
        )
