"""Mazdoor crew onboarding, consented dispatch and non-retaliatory grievances."""

from __future__ import annotations

import uuid
from datetime import datetime

from .compliance import ComplianceRegistry
from .contracts import (
    I64_MAX,
    CrewProfile,
    DispatchConfirmation,
    DispatchCrewRequest,
    GateKey,
    GrievanceRecord,
    OnboardCrewRequest,
    ServiceCategory,
    SubmitGrievanceRequest,
)
from .errors import ComplianceGateClosed, LabourComplianceViolation, NotFound, ValidationFailed
from .privacy import PrivacyEngine

LABOUR_BOOKING_PURPOSE = "LABOUR_BOOKING"


class LabourEngine:
    def __init__(self) -> None:
        self.crews: dict[uuid.UUID, CrewProfile] = {}
        self.grievances: list[GrievanceRecord] = []

    def onboard_crew(
        self, registry: ComplianceRegistry, req: OnboardCrewRequest, now: datetime
    ) -> CrewProfile:
        # 1. Fail closed unless counsel-reviewed local labour terms are approved & unexpired.
        terms_approval = registry.is_approval_active(GateKey.LOCAL_LABOUR_TERMS, now)

        # 2. Adult verification (zero tolerance for child labour).
        if not req.all_workers_adult_verified:
            raise LabourComplianceViolation(
                "ADULT_VERIFICATION_REQUIRED",
                "All crew workers must be verified adults before onboarding.",
            )

        # 3. Lawful wage check (integer paise).
        if req.statutory_min_wage_paise <= 0 or req.wage_paise < req.statutory_min_wage_paise:
            raise LabourComplianceViolation(
                "UNLAWFUL_WAGE_BELOW_MINIMUM",
                f"Quoted wage {req.wage_paise} paise is below statutory minimum wage "
                f"{req.statutory_min_wage_paise} paise.",
            )

        # 4. Prohibit continuous worker location surveillance.
        if req.continuous_location_surveillance:
            raise LabourComplianceViolation(
                "WORKER_SURVEILLANCE_PROHIBITED",
                "Continuous worker location surveillance is prohibited; only job-level arrival "
                "confirmation is permitted.",
            )

        if req.capacity == 0 or not req.crew_name.strip():
            raise ValidationFailed("crew_name and positive capacity are required")

        profile = CrewProfile(
            crew_id=uuid.uuid4(),
            crew_name=req.crew_name,
            region=req.region,
            capacity=req.capacity,
            wage_paise=req.wage_paise,
            statutory_min_wage_paise=req.statutory_min_wage_paise,
            all_workers_adult_verified=True,
            continuous_location_surveillance=False,
            labour_terms_version=(
                terms_approval.document_ref
                if not req.accepted_labour_terms_version.strip()
                else req.accepted_labour_terms_version
            ),
            active=True,
            created_at=now,
        )
        self.crews[profile.crew_id] = profile
        return profile.model_copy(deep=True)

    def dispatch_crew(
        self,
        registry: ComplianceRegistry,
        privacy: PrivacyEngine,
        req: DispatchCrewRequest,
        now: datetime,
    ) -> DispatchConfirmation:
        # 1. Counsel labour terms & pilot DPDP notices must remain active.
        registry.is_approval_active(GateKey.LOCAL_LABOUR_TERMS, now)
        registry.is_approval_active(GateKey.PILOT_DPDP_NOTICES, now)

        # 2. Region/category/channel feature flag must be enabled.
        if not registry.is_feature_enabled(req.region, ServiceCategory.LABOUR, req.channel):
            raise ComplianceGateClosed(
                "LABOUR_FEATURE_FLAG",
                f"Labour dispatch is disabled for region='{req.region}', "
                f"channel={req.channel.pascal}",
            )

        # 3. Farmer must acknowledge labour platform disclaimer and hold active consent.
        if not req.labour_disclaimer_acknowledged:
            raise LabourComplianceViolation(
                "LABOUR_DISCLAIMER_REQUIRED",
                "Counsel-reviewed labour platform disclaimer must be acknowledged before booking.",
            )
        privacy.verify_sharing_consent(req.consent_id, req.farmer_id, LABOUR_BOOKING_PURPOSE, now)

        # 4. Reject any continuous worker location surveillance request.
        if req.continuous_location_surveillance:
            raise LabourComplianceViolation(
                "WORKER_SURVEILLANCE_PROHIBITED",
                "Continuous worker location surveillance is prohibited on dispatch.",
            )

        crew = self.crews.get(req.crew_id)
        if crew is None:
            raise NotFound(f"Crew {req.crew_id} not found")
        if not crew.active:
            raise LabourComplianceViolation("CREW_INACTIVE", "Crew is not active for dispatch")
        if req.workers_requested == 0 or req.workers_requested > crew.capacity:
            raise ValidationFailed(
                f"Requested {req.workers_requested} workers exceeds crew capacity {crew.capacity}"
            )

        total_wage_paise = crew.wage_paise * req.workers_requested
        if total_wage_paise > I64_MAX:
            raise ValidationFailed("Total wage exceeds the supported paise range")

        return DispatchConfirmation(
            dispatch_id=uuid.uuid4(),
            crew_id=crew.crew_id,
            farmer_id=req.farmer_id,
            workers_allocated=req.workers_requested,
            wage_paise_per_worker=crew.wage_paise,
            total_wage_paise=total_wage_paise,
            surveillance_policy="NO_CONTINUOUS_LOCATION_SURVEILLANCE",
            status="AWAITING_PROVIDER_ACCEPTANCE",
            created_at=now,
        )

    def submit_grievance(self, req: SubmitGrievanceRequest, now: datetime) -> GrievanceRecord:
        if not req.summary.strip():
            raise ValidationFailed("Grievance summary cannot be empty")
        record = GrievanceRecord(
            grievance_id=uuid.uuid4(),
            reporter_id=req.reporter_id,
            reporter_role=req.reporter_role,
            crew_id=req.crew_id,
            summary=req.summary,
            anti_retaliation_protected=True,
            retaliation_shield_notice=(
                "Protected under non-retaliation policy: submitting a worker or service "
                "grievance cannot reduce dispatch eligibility or visibility."
            ),
            status="OPEN",
            created_at=now,
        )
        self.grievances.append(record)
        return record.model_copy(deep=True)
