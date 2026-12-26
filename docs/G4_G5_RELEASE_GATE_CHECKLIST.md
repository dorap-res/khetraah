# G4 Assisted Pilot & G5 Cohort Expansion Release Gate Checklist

> **HARD RELEASE BLOCKER ACTIVE (`eval/gates/release_gates.json`)**
>
> KhetRaah is currently in **Pre-Pilot (`PRE_PILOT_SYNTHETIC_SEED_ONLY`)** stage.
> Passing automated CI checks on the 900-utterance synthetic seed corpus (`eval/corpus/seed_v1/`) unblocks Slice A and Slice B engineering development, **NOT** live farmer rollout.
>
> **G3 Product Safety, G4 Assisted Pilot, and G5 Cohort Expansion MUST remain closed** until every item below is verified with real consented field evidence.

---

## 1. Machine-Enforced Release Blockers

Enforced automatically in CI via `python -m khetraah_eval.gates --assert-pilot-blocked` against `eval/gates/release_gates.json`:

| Gate / Blocker | Current State | Required Condition to Unlock | Reference |
|---|---|---|---|
| `field_audio_calibration.synthetic_audio_only` | `true` (BLOCKED) | Must be `false` (replaced by real consented rural audio recordings) | PRD L5, L67-L68 |
| `field_audio_calibration.consented_rural_recordings_count` | `0 / 150` (BLOCKED) | >= 150 consented, de-identified outdoor rural recordings grouped by speaker & village | Buildbook L492 |
| `field_audio_calibration.noisy_stt_wer` | `null` (UNMEASURED) | Verified noisy outdoor rural STT WER **<= 25% (`0.25`)** on Sarvam Saaras STT | Buildbook L492 |
| `field_audio_calibration.readback_comprehension_verified` | `false` (BLOCKED) | Rural Marathi & Hindi unaided readback comprehension verified for prices, dates, and units | PRD L73, L82 |
| `g0_reality_check.closed` | `false` (BLOCKED) | 35 farmer interviews, 10 observed bookings, 10 provider interviews, 3 FPO coordinators, 2 agronomists | PRD L64 |
| `g1_supply_contracts.closed` | `false` (BLOCKED) | >= 3 verified crew leads, >= 3 machinery providers, signed partner & FPO contracts, stale-capacity test | PRD L65 |
| `g2_evidence_pathways.closed` | `false` (BLOCKED) | Qualified agronomist/lab pathway, authorized SATHI/manual seed path, registered warehouse & RE lender path | PRD L66 |
| `g4_assisted_pilot_blocker_active` | `true` (BLOCKED) | Explicit release-manager sign-off after G0–G3 close | PRD L68 |
| `g5_cohort_expansion_blocker_active` | `true` (BLOCKED) | Explicit sign-off after G4 assisted pilot (30–50 farmers, first 20 jobs monitored, 0 high-severity incidents) | PRD L69 |

---

## 2. Pre-Freeze Seed Corpus Review Sign-Off (Before Baseline Freeze)

Tracked in `eval/corpus/seed_v1/review_signoff.json` and checked via `python -m khetraah_eval.gates --require-freeze-signoff`:

- [ ] **Native Marathi Reviewer (`native_marathi_reviewer`)**: Verified all 240 `mr` and Marathi code-mixed utterances for natural rural phrasing, local units (`guntha`/`acre`/`quintal`), and negation/cancellation accuracy.
- [ ] **Native Hindi Reviewer (`native_hindi_reviewer`)**: Verified all 240 `hi` and Hindi code-mixed utterances for natural rural phrasing, local units (`bigha`/`acre`/`quintal`), date/quantity corrections, and shared-phone privacy messages.
- [ ] **Qualified Agronomist (`qualified_agronomist`)**: Audited all `SOIL` and `SEED` utterances, unsafe dosage traps (including blurry P=18 unit), stale evidence handling, OCR/QR injection refusals, and false credit sanction guardrails.

---

## 3. G4 Assisted Pilot Unlock Checklist (30–50 Consented Farm Operators)

- [ ] **G0 Reality Check Closed**: Field interviews completed covering women operators, tenant farmers, and shared-phone households; baseline booking time/cost/error documented.
- [ ] **G1 Supply Onboarding Closed**: Signed contracts with FPO and >= 3 independent verified crew leads + >= 3 compatible machinery providers; fair wage/safety terms and operating hours documented; stale-capacity recovery tested.
- [ ] **G2 Evidence & Partner Pathways Closed**: Qualified agronomist reviewer onboarded; legitimate seed verification / manual fallback tested; registered warehouse intake path verified; regulated lender referral gated behind explicit legal & partner approval.
- [ ] **Field Audio Calibration Passed**: Consented outdoor rural Marathi and Hindi recordings uploaded with strict speaker/village holdout grouping; Sarvam Saaras STT noisy WER **<= 25%** verified; Bulbul TTS locale fallback tested.
- [ ] **G3 Product Safety & Compliance Passed**: Privacy/DPDP notice, consent withdrawal, shared-phone step-up auth, payment/messaging approvals, and zero synthetic/demo flags in production verified.
- [ ] **Manual Fallback Staffed**: FPO Saathi Desk staffed to monitor every first 20 completed jobs.

---

## 4. G5 Cohort Expansion Unlock Checklist (200–500 Farmers)

- [ ] **G4 Pilot Outcome Thresholds Met**: Verified completion rate, partner response SLA, and unit economics meet pilot targets.
- [ ] **Zero Unresolved High-Severity Incidents**: No unresolved safety, privacy, overbooking, double-payment, or unsupported-dosage incidents from G4.
- [ ] **Transparent Denominator Reporting**: Published completion denominators and explicit reasons for all excluded or ineligible cases.
- [ ] **Release Manager & FPO Partner Sign-Off**: Written approval recorded before flipping `g5_cohort_expansion_blocker_active` to `false`.

---

## 5. Non-Negotiable Guardrails

1. **Never pass G3 or unlock G4/G5 on synthetic audio alone.**
2. **Never treat synthetic crop prices, dates, or provider schedules in `eval/corpus/seed_v1/` as real commercial baselines for Khed taluka.**
3. **Never ingest real farmer PII into `eval/corpus/seed_v1/` or CI logs.**
