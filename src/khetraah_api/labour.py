"""Mazdoor crew onboarding, consented dispatch and non-retaliatory grievances."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from .compliance import ComplianceRegistry
from .contracts import (
    I64_MAX,
    CrewProfile,
    CrewReply,
    CrewSchedule,
    DispatchConfirmation,
    DispatchCrewRequest,
    GateKey,
    GrievanceRecord,
    OnboardCrewRequest,
    ServiceCategory,
    SubmitGrievanceRequest,
)
from .errors import (
    ComplianceGateClosed,
    LabourComplianceViolation,
    NotFound,
    PrivacyViolation,
    ValidationFailed,
)
from .privacy import PrivacyEngine

LABOUR_BOOKING_PURPOSE = "LABOUR_BOOKING"


PENDING = "AWAITING_PROVIDER_ACCEPTANCE"


def work_day(now: datetime) -> date:
    return now.astimezone(timezone(timedelta(hours=5, minutes=30))).date()


@dataclass
class Booking:
    request: DispatchCrewRequest
    receipt: DispatchConfirmation


class LabourEngine:
    def __init__(self) -> None:
        self.crews: dict[uuid.UUID, CrewProfile] = {}
        self.grievances: list[GrievanceRecord] = []
        self.bookings: dict[uuid.UUID, Booking] = {}

    def schedules(self, now: datetime) -> list[CrewSchedule]:
        # Only aggregate counts leave the desk. An unanswered request is not a reservation.
        today = work_day(now)
        totals: dict[uuid.UUID, dict[date, int]] = {}
        for booking in self.bookings.values():
            item = booking.receipt
            if item.status == "ACCEPTED" and item.work_date >= today:
                daily = totals.setdefault(item.crew_id, {})
                daily[item.work_date] = daily.get(item.work_date, 0) + item.workers_allocated
        return [
            CrewSchedule(**c.model_dump(), confirmed_by_date=totals.get(c.crew_id, {}))
            for c in self.crews.values()
            if c.active
        ]

    def requests(
        self, privacy: PrivacyEngine, now: datetime, farmer_id: str | None
    ) -> list[DispatchConfirmation]:
        results = []
        for booking in reversed(self.bookings.values()):
            item = booking.receipt.model_copy()
            if farmer_id is not None and item.farmer_id != farmer_id:
                continue
            if item.status == PENDING:
                if item.work_date < work_day(now):
                    item.status = "EXPIRED"
                else:
                    try:
                        privacy.verify_sharing_consent(
                            booking.request.consent_id, item.farmer_id, LABOUR_BOOKING_PURPOSE, now
                        )
                    except PrivacyViolation:
                        item.status = "CANCELLED"
            if farmer_id is not None or item.status == PENDING:
                results.append(item)
        return results

    def get_booking(self, dispatch_id: uuid.UUID, farmer_id: str | None = None) -> Booking:
        booking = self.bookings.get(dispatch_id)
        if booking is None or (farmer_id is not None and booking.receipt.farmer_id != farmer_id):
            raise NotFound("Crew request not found")
        if booking.receipt.status != PENDING:
            raise ValidationFailed("Request is no longer pending")
        return booking

    def record_reply(
        self,
        registry: ComplianceRegistry,
        privacy: PrivacyEngine,
        dispatch_id: uuid.UUID,
        reply: CrewReply,
        now: datetime,
    ) -> DispatchConfirmation:
        booking = self.get_booking(dispatch_id)
        if booking.receipt.work_date < work_day(now):
            raise ValidationFailed("Work date has passed")
        privacy.verify_sharing_consent(
            booking.request.consent_id, booking.receipt.farmer_id, LABOUR_BOOKING_PURPOSE, now
        )
        if reply.decision == "ACCEPTED":
            # Recheck consent, policy, quoted wage and capacity under the same platform lock.
            self.validate_dispatch(registry, privacy, booking.request, now)
        booking.receipt.status = reply.decision
        return booking.receipt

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

    def validate_dispatch(
        self,
        registry: ComplianceRegistry,
        privacy: PrivacyEngine,
        req: DispatchCrewRequest,
        now: datetime,
    ) -> CrewProfile:
        # 1. Counsel labour terms & pilot DPDP notices must remain active.
        registry.is_approval_active(GateKey.LOCAL_LABOUR_TERMS, now)
        policy = registry.is_approval_active(GateKey.PILOT_DPDP_NOTICES, now)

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
        consent = privacy.verify_sharing_consent(
            req.consent_id, req.farmer_id, LABOUR_BOOKING_PURPOSE, now
        )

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

        if crew.region != req.region:
            raise ValidationFailed("Crew region does not match request")
        if (
            consent.recipient != crew.crew_name
            or "work_window" not in consent.field_scope
            or consent.policy_version != policy.document_ref
        ):
            raise PrivacyViolation(
                "CONSENT_SCOPE_MISMATCH", "Review sharing permission for this crew and work date"
            )
        if req.quoted_wage_paise is not None and req.quoted_wage_paise != crew.wage_paise:
            raise ValidationFailed("Crew wage changed. Review the new total")
        day = req.work_date or work_day(now)
        if not work_day(now) <= day <= work_day(now) + timedelta(days=29):
            raise ValidationFailed("Select a work date within 30 days")
        taken = sum(
            b.receipt.workers_allocated
            for b in self.bookings.values()
            if b.receipt.crew_id == req.crew_id
            and b.receipt.work_date == day
            and b.receipt.status == "ACCEPTED"
        )
        if taken + req.workers_requested > crew.capacity:
            raise ValidationFailed("Insufficient crew capacity on this date")
        return crew

    def dispatch_crew(
        self,
        registry: ComplianceRegistry,
        privacy: PrivacyEngine,
        req: DispatchCrewRequest,
        now: datetime,
    ) -> DispatchConfirmation:
        crew = self.validate_dispatch(registry, privacy, req, now)
        day = req.work_date or work_day(now)
        for item in self.requests(privacy, now, req.farmer_id):
            if (
                item.work_date == day
                and item.crew_id == req.crew_id
                and item.status in (PENDING, "ACCEPTED")
            ):
                raise ValidationFailed("You already have a request with this crew for this date")
        total_wage_paise = crew.wage_paise * req.workers_requested
        if total_wage_paise > I64_MAX:
            raise ValidationFailed("Total wage exceeds the supported paise range")

        receipt = DispatchConfirmation(
            work_date=day,
            crew_name=crew.crew_name,
            dispatch_id=uuid.uuid4(),
            crew_id=crew.crew_id,
            farmer_id=req.farmer_id,
            workers_allocated=req.workers_requested,
            wage_paise_per_worker=crew.wage_paise,
            total_wage_paise=total_wage_paise,
            surveillance_policy="NO_CONTINUOUS_LOCATION_SURVEILLANCE",
            status=PENDING,
            created_at=now,
        )

        self.bookings[receipt.dispatch_id] = Booking(
            req.model_copy(update={"work_date": day, "quoted_wage_paise": crew.wage_paise}), receipt
        )
        return receipt.model_copy()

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
