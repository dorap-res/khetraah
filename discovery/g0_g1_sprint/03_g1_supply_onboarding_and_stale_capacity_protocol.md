# G1 Supply Onboarding Pack & Stale-Capacity Recovery Protocol

**References:** `KhetRaah_Product_PRD_v2.0.md:L65`, `KhetRaah_Engineering_Buildbook_v2.0.md:L468, L471-L474`

## 1. G1 Minimum Supply Gate

Before G1 sign-off, Operations Leads must onboard and verify within the selected 3-village anchor FPO polygon:
- **>= 3 independent verified crew leads** (distinct `organization_id` / `provider_id`, no duplicate shell entities)
- **>= 3 independent compatible machinery providers** (verified equipment/implement compatibility for target cluster crops)
- **Zero synthetic or fictional records** (no Khed taluka placeholder prices, crops, or `KR-GOLDEN-001` demo providers)

## 2. Provider Verification & Agreement Checklist

Every onboarded crew lead and machinery provider must have:
1. **Identity & Independence Verification:** Verified local operator identity and service area covering one or more of the 3 anchor villages.
2. **Documented Operating Hours:** Explicit daily start/end hours, weekly off-days, seasonal availability windows, and travel/load buffer minutes.
3. **Fair Wage & Safety Terms:**
   - Written acceptance of lawful adult-only labour and fair wage terms (no child labour, transparent wage basis, overtime/partial-day rules).
   - Written acceptance of machinery operator safety checks and breakdown reporting rules.
4. **Transparent Rate Card Basis:** Explicit unit basis (per hour / per acre / per worker-day), transport/dispatch fee policy, and cancellation terms (stored in integer paise in digital rosters).
5. **Signed Partner Agreement:** Unique `signed_agreement_ref`, UTC timestamp, and FPO coordinator witness confirmation.

## 3. Stale-Capacity Recovery Test Protocol (Mandatory for G1)

To prove the cluster can recover gracefully when listed availability becomes stale or a confirmed asset breaks down:
1. **Setup:** Select at least one verified machinery provider and one verified crew lead from the live G1 roster during an agreed non-disruptive drill window.
2. **Inject Stale Capacity / Breakdown Drill:** Mark the primary provider's slot as stale/unavailable after initial hold/confirmation and trigger the FPO/operations exception escalation.
3. **Measure Recovery:**
   - Verify the system/ops roster prevents double-booking of the stale slot (`no_double_booking_verified = true`).
   - Verify a backup verified provider from the cluster responds with an explicit alternative quote/window within the target recovery SLA.
   - Verify explicit farmer/mock-operator re-consent is required for any price or time delta (no silent substitution).
4. **Record Evidence:** Log `test_id`, `executed_at`, `cluster_id`, `primary_provider_id`, `fallback_provider_id`, `recovery_minutes`, `no_double_booking_verified`, `reconsent_enforced`, and `passed` in the sprint manifest.
