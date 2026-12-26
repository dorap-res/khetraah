"""Strict Pydantic v2 schemas for the 2-week G0 & G1 Discovery Sprint.

Covers all requirements in `KhetRaah_Product_PRD_v2.0.md:L58-L74` and `/tmp/task.txt`:
- Anchor FPO polygon selection & written coordination agreement (3 adjacent villages)
- G0 behavioral interviews (35 farmers incl. women/tenants/shared-phone, 10 observed
  bookings, 10 providers, 3 FPO coordinators, 2 agronomists)
- G1 verified supply onboarding (>=3 independent crew leads, >=3 compatible machinery
  providers, operating hours, fair wage & safety terms, stale-capacity recovery test)
- Validated pilot baseline pack
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

GenderCategory = Literal["WOMAN", "MAN", "NON_BINARY", "UNDISCLOSED"]
LandTenure = Literal["OWNER_OPERATOR", "TENANT", "SHARECROPPER", "FAMILY_OPERATOR", "UNDISCLOSED"]
ServiceCategory = Literal["CREW_LABOUR", "MACHINERY"]
VerificationStatus = Literal["VERIFIED", "PENDING", "SUSPENDED", "EXPIRED"]
EconomicBuyer = Literal["FPO", "PROVIDER", "HYBRID", "UNDETERMINED"]


class AnchorFPOAgreement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    agreement_ref: str = Field(min_length=4)
    fpo_legal_name: str = Field(min_length=3)
    district: str = Field(min_length=2)
    taluka: str = Field(min_length=2)
    state: str = Field(min_length=2)
    adjacent_villages: list[str] = Field(min_length=3)
    signed_at: datetime
    fpo_signatory_role: str = Field(min_length=2)
    khetraah_ops_signatory: str = Field(min_length=2)
    g2_non_promise_acknowledged: Literal[True] = True
    sandbox_only: bool = False


class FarmerInterviewRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    interview_id: str = Field(min_length=3)
    conducted_at: datetime
    village_code: str = Field(min_length=2)
    consent_recorded: bool
    consent_id: str = Field(min_length=3)
    pii_minimized: bool
    gender: GenderCategory
    land_tenure: LandTenure
    uses_shared_phone: bool
    household_head_presumed: Literal[False] = False
    preferred_spoken_language: Literal["mr", "hi", "en", "other"]
    preferred_written_language: Literal["mr", "hi", "en", "none", "other"]
    local_area_unit: str = Field(min_length=1)
    last_booking_minutes_to_confirm: int = Field(ge=0)
    last_booking_calls_made: int = Field(ge=0)
    quoted_cost_paise: int = Field(ge=0)
    final_cost_paise: int = Field(ge=0)
    unaided_voice_task_completed: bool
    shared_phone_privacy_notes: str = Field(min_length=1)


class ObservedBookingRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    observation_id: str = Field(min_length=3)
    observed_at: datetime
    village_code: str = Field(min_length=2)
    service_category: ServiceCategory
    consent_recorded: bool
    consent_id: str = Field(min_length=3)
    minutes_request_to_confirm: int = Field(ge=0)
    calls_made: int = Field(ge=0)
    quoted_cost_paise: int = Field(ge=0)
    final_cost_paise: int = Field(ge=0)
    outcome: Literal["COMPLETED", "DELAYED", "CANCELLED", "NO_SHOW"]


class ProviderInterviewRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    interview_id: str = Field(min_length=3)
    conducted_at: datetime
    village_code: str = Field(min_length=2)
    service_category: ServiceCategory
    consent_recorded: bool
    consent_id: str = Field(min_length=3)
    avg_daily_travel_minutes: int = Field(ge=0)
    avg_daily_idle_minutes: int = Field(ge=0)
    seasonal_constraint_notes: str = Field(min_length=1)


class FPOCoordinatorInterviewRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    interview_id: str = Field(min_length=3)
    conducted_at: datetime
    fpo_org_id: str = Field(min_length=2)
    consent_recorded: bool
    consent_id: str = Field(min_length=3)
    weekly_manual_coordination_hours: float = Field(ge=0.0)
    willing_economic_buyer: bool


class AgronomistInterviewRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    interview_id: str = Field(min_length=3)
    conducted_at: datetime
    credential_ref: str = Field(min_length=3)
    consent_recorded: bool
    consent_id: str = Field(min_length=3)
    validated_crops: list[str] = Field(min_length=1)
    soil_card_risk_notes: str = Field(min_length=1)


class G1ProviderAgreement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider_id: str = Field(min_length=3)
    organization_id: str = Field(min_length=3)
    display_label: str = Field(min_length=2)
    service_category: ServiceCategory
    verification_status: VerificationStatus
    covered_villages: list[str] = Field(min_length=1)
    compatible_operations: list[str] = Field(min_length=1)
    operating_hours: str = Field(min_length=3)
    safety_terms_accepted: bool
    fair_wage_terms_accepted: bool
    rate_basis_unit: str = Field(min_length=1)
    base_rate_paise: int = Field(gt=0)
    signed_agreement_ref: str = Field(min_length=4)
    signed_at: datetime
    sandbox_only: bool = False


class StaleCapacityRecoveryTest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    test_id: str = Field(min_length=3)
    executed_at: datetime
    primary_provider_id: str = Field(min_length=3)
    fallback_provider_id: str = Field(min_length=3)
    recovery_minutes: int = Field(ge=0)
    no_double_booking_verified: bool
    reconsent_enforced: bool
    passed: bool


class PilotBaselinePack(BaseModel):
    model_config = ConfigDict(extra="forbid")

    published_at: datetime
    validated_crops: list[str] = Field(min_length=1)
    local_terminology_entries: int = Field(ge=1)
    median_booking_minutes: float = Field(ge=0.0)
    primary_economic_buyer: EconomicBuyer
    shared_phone_privacy_summary: str = Field(min_length=5)
    prd_assumptions_updated: bool
    slice_b_backlog_updated: bool


class DiscoverySprintManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[1] = 1
    sprint_id: str = Field(min_length=3)
    status: Literal["PENDING_FIELD_EXECUTION", "IN_PROGRESS", "READY_FOR_SIGN_OFF"]
    sandbox_only: bool = False
    notice: str
    anchor_fpo_agreement: AnchorFPOAgreement | None = None
    farmer_interviews: list[FarmerInterviewRecord] = Field(default_factory=list)
    observed_bookings: list[ObservedBookingRecord] = Field(default_factory=list)
    provider_interviews: list[ProviderInterviewRecord] = Field(default_factory=list)
    fpo_coordinator_interviews: list[FPOCoordinatorInterviewRecord] = Field(default_factory=list)
    agronomist_interviews: list[AgronomistInterviewRecord] = Field(default_factory=list)
    g1_providers: list[G1ProviderAgreement] = Field(default_factory=list)
    stale_capacity_tests: list[StaleCapacityRecoveryTest] = Field(default_factory=list)
    pilot_baseline_pack: PilotBaselinePack | None = None
    voice_dataset_path: str | None = None
    sarvam_benchmark_report_path: str | None = None


class GateValidationReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sprint_id: str
    sandbox_fixture_mode: bool
    fictional_data_violations: list[str] = Field(default_factory=list)
    g0_passed: bool
    g0_failures: list[str] = Field(default_factory=list)
    g1_passed: bool
    g1_failures: list[str] = Field(default_factory=list)
    baseline_pack_passed: bool
    baseline_pack_failures: list[str] = Field(default_factory=list)
    overall_passed: bool
