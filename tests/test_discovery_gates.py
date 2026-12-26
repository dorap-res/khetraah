"""Tests for G0 & G1 Discovery Sprint gate validation and guardrails."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

from tools.discovery.gate_validator import validate_sprint_manifest
from tools.discovery.models import (
    AgronomistInterviewRecord,
    AnchorFPOAgreement,
    DiscoverySprintManifest,
    FarmerInterviewRecord,
    FPOCoordinatorInterviewRecord,
    G1ProviderAgreement,
    ObservedBookingRecord,
    PilotBaselinePack,
    ProviderInterviewRecord,
    StaleCapacityRecoveryTest,
)

REPO_ROOT = Path(__file__).resolve().parents[1]
LIVE_MANIFEST_PATH = REPO_ROOT / "discovery" / "g0_g1_sprint" / "data" / "sprint_manifest.json"


def _build_complete_sandbox_manifest() -> DiscoverySprintManifest:
    """Build a complete sandbox_only test fixture satisfying all G0 & G1 counts."""
    signed_at = datetime(2027, 1, 5, 6, 0, 0, tzinfo=UTC)
    interview_time = signed_at + timedelta(days=1)

    farmers = [
        FarmerInterviewRecord(
            interview_id=f"frm_{i:03d}",
            conducted_at=interview_time + timedelta(minutes=i * 15),
            village_code=f"VIL_{(i % 3) + 1:02d}",
            consent_recorded=True,
            consent_id=f"CONSENT_FRM_{i:03d}",
            pii_minimized=True,
            gender="WOMAN" if i < 12 else "MAN",
            land_tenure="TENANT" if i % 4 == 0 else "OWNER_OPERATOR",
            uses_shared_phone=(i % 3 == 0),
            preferred_spoken_language="mr" if i % 2 == 0 else "hi",
            preferred_written_language="mr" if i % 2 == 0 else "hi",
            local_area_unit="guntha" if i % 2 == 0 else "acre",
            last_booking_minutes_to_confirm=45,
            last_booking_calls_made=4,
            quoted_cost_paise=240000,
            final_cost_paise=255000,
            unaided_voice_task_completed=True,
            shared_phone_privacy_notes="Neutral notification required on shared device",
        )
        for i in range(35)
    ]

    bookings = [
        ObservedBookingRecord(
            observation_id=f"obs_{i:03d}",
            observed_at=interview_time + timedelta(hours=i),
            village_code=f"VIL_{(i % 3) + 1:02d}",
            service_category="MACHINERY" if i % 2 == 0 else "CREW_LABOUR",
            consent_recorded=True,
            consent_id=f"CONSENT_OBS_{i:03d}",
            minutes_request_to_confirm=50,
            calls_made=3,
            quoted_cost_paise=220000,
            final_cost_paise=230000,
            outcome="COMPLETED",
        )
        for i in range(10)
    ]

    prov_interviews = [
        ProviderInterviewRecord(
            interview_id=f"prv_int_{i:03d}",
            conducted_at=interview_time + timedelta(hours=i),
            village_code=f"VIL_{(i % 3) + 1:02d}",
            service_category="CREW_LABOUR" if i < 5 else "MACHINERY",
            consent_recorded=True,
            consent_id=f"CONSENT_PRV_{i:03d}",
            avg_daily_travel_minutes=40,
            avg_daily_idle_minutes=90,
            seasonal_constraint_notes="Peak sowing window creates 2-day backlog",
        )
        for i in range(10)
    ]

    fpo_interviews = [
        FPOCoordinatorInterviewRecord(
            interview_id=f"fpo_int_{i:02d}",
            conducted_at=interview_time + timedelta(hours=i),
            fpo_org_id="FPO_SANDBOX_01",
            consent_recorded=True,
            consent_id=f"CONSENT_FPO_{i:02d}",
            weekly_manual_coordination_hours=14.5,
            willing_economic_buyer=True,
        )
        for i in range(3)
    ]

    agro_interviews = [
        AgronomistInterviewRecord(
            interview_id=f"agr_int_{i:02d}",
            conducted_at=interview_time + timedelta(hours=i),
            credential_ref=f"AGRO_LIC_{i:02d}",
            consent_recorded=True,
            consent_id=f"CONSENT_AGR_{i:02d}",
            validated_crops=["onion", "gram", "wheat"],
            soil_card_risk_notes="Phosphorus unit frequently blurred on laminated cards",
        )
        for i in range(2)
    ]

    g1_providers = [
        G1ProviderAgreement(
            provider_id=f"crew_lead_{i:02d}",
            organization_id=f"org_crew_{i:02d}",
            display_label=f"Verified Crew {i}",
            service_category="CREW_LABOUR",
            verification_status="VERIFIED",
            covered_villages=["VIL_01", "VIL_02"],
            compatible_operations=["weeding", "harvest"],
            operating_hours="07:00-18:00 IST",
            safety_terms_accepted=True,
            fair_wage_terms_accepted=True,
            rate_basis_unit="worker_day",
            base_rate_paise=55000,
            signed_agreement_ref=f"G1-CREW-AGR-{i:02d}",
            signed_at=interview_time + timedelta(days=3),
            sandbox_only=True,
        )
        for i in range(1, 4)
    ] + [
        G1ProviderAgreement(
            provider_id=f"mach_owner_{i:02d}",
            organization_id=f"org_mach_{i:02d}",
            display_label=f"Verified Machinery {i}",
            service_category="MACHINERY",
            verification_status="VERIFIED",
            covered_villages=["VIL_01", "VIL_02", "VIL_03"],
            compatible_operations=["rotavator", "seed_drill"],
            operating_hours="06:30-19:00 IST",
            safety_terms_accepted=True,
            fair_wage_terms_accepted=True,
            rate_basis_unit="hour",
            base_rate_paise=110000,
            signed_agreement_ref=f"G1-MACH-AGR-{i:02d}",
            signed_at=interview_time + timedelta(days=3),
            sandbox_only=True,
        )
        for i in range(1, 4)
    ]

    return DiscoverySprintManifest(
        sprint_id="SANDBOX-TEST-SPRINT-01",
        status="READY_FOR_SIGN_OFF",
        sandbox_only=True,
        notice="Sandbox test fixture only.",
        anchor_fpo_agreement=AnchorFPOAgreement(
            agreement_ref="FPO-SANDBOX-AGR-01",
            fpo_legal_name="Sandbox Anchor FPO Ltd",
            district="TestDistrict",
            taluka="TestTaluka",
            state="Maharashtra",
            adjacent_villages=["VIL_01", "VIL_02", "VIL_03"],
            signed_at=signed_at,
            fpo_signatory_role="Director",
            khetraah_ops_signatory="Ops Lead",
            sandbox_only=True,
        ),
        farmer_interviews=farmers,
        observed_bookings=bookings,
        provider_interviews=prov_interviews,
        fpo_coordinator_interviews=fpo_interviews,
        agronomist_interviews=agro_interviews,
        g1_providers=g1_providers,
        stale_capacity_tests=[
            StaleCapacityRecoveryTest(
                test_id="STALE-CAP-01",
                executed_at=interview_time + timedelta(days=5),
                primary_provider_id="mach_owner_01",
                fallback_provider_id="mach_owner_02",
                recovery_minutes=22,
                no_double_booking_verified=True,
                reconsent_enforced=True,
                passed=True,
            )
        ],
        pilot_baseline_pack=PilotBaselinePack(
            published_at=interview_time + timedelta(days=10),
            validated_crops=["onion", "gram"],
            local_terminology_entries=42,
            median_booking_minutes=45.0,
            primary_economic_buyer="FPO",
            shared_phone_privacy_summary="Neutral SMS/PWA notifications with OTP step-up.",
            prd_assumptions_updated=True,
            slice_b_backlog_updated=True,
        ),
    )


def test_live_manifest_fails_closed_when_pending() -> None:
    manifest = DiscoverySprintManifest.model_validate_json(
        LIVE_MANIFEST_PATH.read_text(encoding="utf-8")
    )
    report = validate_sprint_manifest(manifest, allow_sandbox_fixture=False)
    assert manifest.status == "PENDING_FIELD_EXECUTION"
    assert not report.overall_passed
    assert not report.g0_passed
    assert not report.g1_passed
    assert not report.baseline_pack_passed
    assert report.fictional_data_violations == []


def test_complete_sandbox_fixture_passes_in_sandbox_mode() -> None:
    manifest = _build_complete_sandbox_manifest()
    report = validate_sprint_manifest(manifest, allow_sandbox_fixture=True)
    assert report.overall_passed, f"Unexpected failures: {report}"
    assert report.g0_passed
    assert report.g1_passed
    assert report.baseline_pack_passed


def test_sandbox_and_fictional_khed_rejected_in_pilot_mode() -> None:
    manifest = _build_complete_sandbox_manifest()
    assert manifest.anchor_fpo_agreement is not None
    manifest.anchor_fpo_agreement.taluka = "Khed"
    manifest.g1_providers[0].provider_id = "provider_a"

    report = validate_sprint_manifest(manifest, allow_sandbox_fixture=False)
    assert not report.overall_passed
    assert any("khed" in v.lower() for v in report.fictional_data_violations)
    assert any("provider_a" in v.lower() for v in report.fictional_data_violations)
    assert any("sandbox_only=true" in v.lower() for v in report.fictional_data_violations)


def test_g0_fails_if_inclusive_representation_missing() -> None:
    manifest = _build_complete_sandbox_manifest()
    for farmer in manifest.farmer_interviews:
        farmer.gender = "MAN"
        farmer.land_tenure = "OWNER_OPERATOR"
        farmer.uses_shared_phone = False

    report = validate_sprint_manifest(manifest, allow_sandbox_fixture=True)
    assert not report.g0_passed
    assert any("women" in f.lower() for f in report.g0_failures)
    assert any("tenant" in f.lower() for f in report.g0_failures)
    assert any("shared-phone" in f.lower() for f in report.g0_failures)


def test_g0_fails_if_interview_predates_fpo_agreement() -> None:
    manifest = _build_complete_sandbox_manifest()
    assert manifest.anchor_fpo_agreement is not None
    manifest.farmer_interviews[0].conducted_at = (
        manifest.anchor_fpo_agreement.signed_at - timedelta(hours=2)
    )
    report = validate_sprint_manifest(manifest, allow_sandbox_fixture=True)
    assert not report.g0_passed
    assert any("before anchor fpo" in f.lower() for f in report.g0_failures)


def test_g1_fails_if_stale_capacity_test_not_passed() -> None:
    manifest = _build_complete_sandbox_manifest()
    manifest.stale_capacity_tests[0].passed = False
    report = validate_sprint_manifest(manifest, allow_sandbox_fixture=True)
    assert not report.g1_passed
    assert any("stale-capacity" in f.lower() for f in report.g1_failures)


def test_g1_requires_independent_organizations() -> None:
    manifest = _build_complete_sandbox_manifest()
    # Collapse all 3 crew leads under the same organization_id
    for prov in manifest.g1_providers:
        if prov.service_category == "CREW_LABOUR":
            prov.organization_id = "org_same_shell"
    report = validate_sprint_manifest(manifest, allow_sandbox_fixture=True)
    assert not report.g1_passed
    assert any("crew leads: 1/3" in f.lower() for f in report.g1_failures)
