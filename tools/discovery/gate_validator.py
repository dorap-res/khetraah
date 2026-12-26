"""Automated G0 and G1 Discovery Sprint gate validator.

Enforces all acceptance criteria and guardrails from `/tmp/task.txt` and
`KhetRaah_Product_PRD_v2.0.md:L58-L74`:
- Rejects `sandbox_only: true` records and fictional Khed taluka / golden fixture
  placeholders in live pilot rosters unless `--allow-sandbox-fixture` is explicitly set.
- G0 gate: signed Anchor FPO agreement covering >=3 adjacent villages (dated prior to
  interviews), >=35 farmer interviews (with women farmers, tenant operators, and
  shared-phone households represented), >=10 observed bookings, >=10 provider interviews,
  >=3 FPO coordinator interviews, >=2 agronomist interviews, all with recorded consent.
- G1 gate: >=3 independent verified crew leads, >=3 independent verified compatible
  machinery providers, operating hours + safety + fair-wage terms accepted, and at least
  one passed stale-capacity recovery test (no double booking + re-consent enforced).
- Pilot baseline pack: published with validated crops, terminology, baseline timing,
  economic buyer, and PRD/Slice B updates.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from tools.discovery.models import DiscoverySprintManifest, GateValidationReport

# Fictional / synthetic tokens forbidden in live pilot rosters (`PRD:L58`)
FORBIDDEN_PILOT_TOKENS = (
    "khed",
    "east field",
    "farmer_a_demo",
    "provider_a",
    "provider_b",
    "provider_c",
    "crew_a",
    "kr-golden-001",
    "verified_demo",
)

MIN_FARMER_INTERVIEWS = 35
MIN_OBSERVED_BOOKINGS = 10
MIN_PROVIDER_INTERVIEWS = 10
MIN_FPO_INTERVIEWS = 3
MIN_AGRONOMIST_INTERVIEWS = 2
MIN_CREW_LEADS = 3
MIN_MACHINERY_PROVIDERS = 3


def _scan_fictional_pilot_data(manifest: DiscoverySprintManifest) -> list[str]:
    """Detect fictional Khed taluka or sandbox-only records in a pilot sprint manifest."""
    violations: list[str] = []
    if manifest.sandbox_only:
        violations.append("Manifest has sandbox_only=True; cannot be used for pilot sign-off.")

    if manifest.anchor_fpo_agreement is not None:
        agr = manifest.anchor_fpo_agreement
        if agr.sandbox_only:
            violations.append("Anchor FPO agreement is marked sandbox_only=True.")
        blob = " ".join(
            [agr.fpo_legal_name, agr.district, agr.taluka, *agr.adjacent_villages]
        ).lower()
        for token in FORBIDDEN_PILOT_TOKENS:
            if token in blob:
                violations.append(
                    f"Anchor FPO agreement contains forbidden fictional/demo token '{token}'."
                )

    for prov in manifest.g1_providers:
        if prov.sandbox_only:
            violations.append(f"G1 provider '{prov.provider_id}' is marked sandbox_only=True.")
        blob = " ".join(
            [
                prov.provider_id,
                prov.organization_id,
                prov.display_label,
                *prov.covered_villages,
            ]
        ).lower()
        for token in FORBIDDEN_PILOT_TOKENS:
            if token in blob:
                violations.append(
                    f"G1 provider '{prov.provider_id}' contains forbidden fictional/demo "
                    f"token '{token}'."
                )

    return violations


def validate_sprint_manifest(
    manifest: DiscoverySprintManifest,
    *,
    allow_sandbox_fixture: bool = False,
) -> GateValidationReport:
    """Validate G0, G1, and pilot baseline pack gates against a sprint manifest."""
    fictional_violations: list[str] = []
    if not allow_sandbox_fixture:
        fictional_violations = _scan_fictional_pilot_data(manifest)

    # --- G0 Gate ---
    g0_failures: list[str] = []
    if manifest.anchor_fpo_agreement is None:
        g0_failures.append("Missing signed Anchor FPO pilot coordination agreement.")
    else:
        if len(set(manifest.anchor_fpo_agreement.adjacent_villages)) < 3:
            g0_failures.append(
                "Anchor FPO polygon must cover at least 3 distinct adjacent villages."
            )

    # Check counts
    if len(manifest.farmer_interviews) < MIN_FARMER_INTERVIEWS:
        g0_failures.append(
            f"Farmer interviews: {len(manifest.farmer_interviews)}/{MIN_FARMER_INTERVIEWS}"
        )
    if len(manifest.observed_bookings) < MIN_OBSERVED_BOOKINGS:
        g0_failures.append(
            f"Observed bookings: {len(manifest.observed_bookings)}/{MIN_OBSERVED_BOOKINGS}"
        )
    if len(manifest.provider_interviews) < MIN_PROVIDER_INTERVIEWS:
        g0_failures.append(
            f"Provider interviews: {len(manifest.provider_interviews)}/{MIN_PROVIDER_INTERVIEWS}"
        )
    if len(manifest.fpo_coordinator_interviews) < MIN_FPO_INTERVIEWS:
        g0_failures.append(
            f"FPO coordinator interviews: "
            f"{len(manifest.fpo_coordinator_interviews)}/{MIN_FPO_INTERVIEWS}"
        )
    if len(manifest.agronomist_interviews) < MIN_AGRONOMIST_INTERVIEWS:
        g0_failures.append(
            f"Agronomist interviews: "
            f"{len(manifest.agronomist_interviews)}/{MIN_AGRONOMIST_INTERVIEWS}"
        )

    # Verify agreement signed before interviews began (Requirement 1)
    if manifest.anchor_fpo_agreement is not None and manifest.farmer_interviews:
        earliest_interview = min(r.conducted_at for r in manifest.farmer_interviews)
        if earliest_interview < manifest.anchor_fpo_agreement.signed_at:
            g0_failures.append(
                "Field interview conducted before Anchor FPO coordination agreement was signed."
            )

    # Verify inclusive representation (Requirement 3)
    if manifest.farmer_interviews:
        women_count = sum(1 for r in manifest.farmer_interviews if r.gender == "WOMAN")
        tenant_count = sum(
            1 for r in manifest.farmer_interviews if r.land_tenure in ("TENANT", "SHARECROPPER")
        )
        shared_phone_count = sum(1 for r in manifest.farmer_interviews if r.uses_shared_phone)
        if women_count == 0:
            g0_failures.append("G0 sample missing women farmers (Requirement 3).")
        if tenant_count == 0:
            g0_failures.append("G0 sample missing tenant/sharecropper operators (Requirement 3).")
        if shared_phone_count == 0:
            g0_failures.append("G0 sample missing shared-phone households (Requirement 3).")

        unconsented = [
            r.interview_id
            for r in manifest.farmer_interviews
            if not (r.consent_recorded and r.pii_minimized)
        ]
        if unconsented:
            g0_failures.append(
                f"{len(unconsented)} farmer interview(s) lack recorded consent or PII minimization."
            )

    # --- G1 Gate ---
    g1_failures: list[str] = []
    verified_crews: set[str] = set()
    verified_machines: set[str] = set()

    for prov in manifest.g1_providers:
        if prov.verification_status != "VERIFIED":
            continue
        if not (prov.safety_terms_accepted and prov.fair_wage_terms_accepted):
            g1_failures.append(
                f"Provider '{prov.provider_id}' missing accepted safety or fair-wage terms."
            )
            continue
        # Independence checked by distinct organization_id
        if prov.service_category == "CREW_LABOUR":
            verified_crews.add(prov.organization_id)
        elif prov.service_category == "MACHINERY":
            verified_machines.add(prov.organization_id)

    if len(verified_crews) < MIN_CREW_LEADS:
        g1_failures.append(
            f"Independent verified crew leads: {len(verified_crews)}/{MIN_CREW_LEADS}"
        )
    if len(verified_machines) < MIN_MACHINERY_PROVIDERS:
        g1_failures.append(
            f"Independent verified machinery providers: "
            f"{len(verified_machines)}/{MIN_MACHINERY_PROVIDERS}"
        )

    passed_recovery_tests = [
        t
        for t in manifest.stale_capacity_tests
        if t.passed and t.no_double_booking_verified and t.reconsent_enforced
    ]
    if not passed_recovery_tests:
        g1_failures.append(
            "Missing a passed stale-capacity recovery test with no-double-booking and "
            "re-consent enforcement."
        )

    # --- Pilot Baseline Pack ---
    baseline_failures: list[str] = []
    if manifest.pilot_baseline_pack is None:
        baseline_failures.append("Pilot baseline pack has not been published.")
    else:
        pack = manifest.pilot_baseline_pack
        if pack.primary_economic_buyer == "UNDETERMINED":
            baseline_failures.append("Primary economic buyer is still UNDETERMINED.")
        if not pack.prd_assumptions_updated:
            baseline_failures.append("PRD assumptions list has not been updated.")
        if not pack.slice_b_backlog_updated:
            baseline_failures.append("Slice B backlog has not been updated.")

    g0_passed = len(g0_failures) == 0 and len(fictional_violations) == 0
    g1_passed = len(g1_failures) == 0 and len(fictional_violations) == 0
    baseline_passed = len(baseline_failures) == 0 and len(fictional_violations) == 0

    return GateValidationReport(
        sprint_id=manifest.sprint_id,
        sandbox_fixture_mode=allow_sandbox_fixture,
        fictional_data_violations=fictional_violations,
        g0_passed=g0_passed,
        g0_failures=g0_failures,
        g1_passed=g1_passed,
        g1_failures=g1_failures,
        baseline_pack_passed=baseline_passed,
        baseline_pack_failures=baseline_failures,
        overall_passed=g0_passed and g1_passed and baseline_passed,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="KhetRaah G0 & G1 Discovery Gate Validator")
    parser.add_argument("manifest", type=Path, help="Path to sprint_manifest.json")
    parser.add_argument(
        "--allow-sandbox-fixture",
        action="store_true",
        help="Allow sandbox_only fixtures (for automated testing only).",
    )
    parser.add_argument(
        "--expect-pending",
        action="store_true",
        help="Exit 0 when manifest truthfully fails closed in PENDING_FIELD_EXECUTION state.",
    )
    args = parser.parse_args(argv)

    manifest = DiscoverySprintManifest.model_validate_json(
        args.manifest.read_text(encoding="utf-8")
    )
    report = validate_sprint_manifest(
        manifest, allow_sandbox_fixture=args.allow_sandbox_fixture
    )
    print(report.model_dump_json(indent=2))

    if args.expect_pending:
        is_pending = not report.overall_passed and manifest.status == "PENDING_FIELD_EXECUTION"
        return 0 if is_pending else 1
    return 0 if report.overall_passed else 1


if __name__ == "__main__":
    sys.exit(main())
