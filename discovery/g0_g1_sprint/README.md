# KhetRaah 2-Week G0 & G1 Discovery Sprint Execution Kit

**Status:** `PENDING_FIELD_EXECUTION` (G0 and G1 gates remain **CLOSED** until real consented field evidence and signed partner agreements are validated.)
**Scope:** Phase 0 discovery sprint running in parallel with Vertical Slice A core engineering (`KhetRaah_Product_PRD_v2.0.md:L58-L74`, `L417-L427`, `KhetRaah_Engineering_Buildbook_v2.0.md:L490-L496`).

## Sprint Objectives & Gates

| Gate | Required Evidence | Automated Check |
|---|---|---|
| **G0 — Reality Check** | Written Anchor FPO coordination agreement (3 adjacent villages) signed prior to interviews; **35** farmer interviews (including women farmers, tenant operators, and shared-phone households without presuming land ownership or male household heads); **10** observed live bookings; **10** provider interviews; **3** FPO coordinator interviews; **2** agronomist interviews; baseline booking time/cost/error metrics. | `python -m tools.discovery.gate_validator discovery/g0_g1_sprint/data/sprint_manifest.json` |
| **G1 — Supply** | Signed agreements with **>=3** independent verified crew leads and **>=3** compatible machinery providers in the chosen cluster; documented operating hours, fair wage and safety terms; passed **stale-capacity recovery test**. | `python -m tools.discovery.gate_validator discovery/g0_g1_sprint/data/sprint_manifest.json` |
| **Section 9.1 AI Eval Dataset** | **>=900** consented, PII-minimized de-identified utterances (**>=200** each Marathi `mr`, Hindi `hi`, English `en` + mixed-language and noisy rural dialects), strictly held out by **speaker and village**, labeled by agronomy/native-language reviewers (`macro F1 >= 0.90`, `slot exact match >= 0.95`, `noisy STT WER <= 0.25`, `0` critical adversarial failures). | `python -m services.ai.eval.metrics --validate-dataset <dataset.jsonl>` |
| **Sarvam Locale Parity** | Sarvam Saaras STT WER and Bulbul TTS comprehension benchmarked on collected Marathi and Hindi rural clips. | `python -m services.ai.eval.sarvam_benchmark --manifest <manifest.json>` |

## 2-Week Execution Cadence (Parallel with Slice A Engineering)

- **Days 1–2 (Cluster Lock & FPO Sign-Off):** Select one anchor FPO polygon covering 3 adjacent villages; sign `01_anchor_fpo_agreement_template.md` **before** conducting field interviews. Confirm zero live finance or nationwide supply promises.
- **Days 3–7 (G0 Behavioral Discovery & Voice Capture):** Execute `02_g0_behavioral_interview_guide.md` across farmers, providers, FPO coordinators, and agronomists; observe 10 live bookings; capture consented, PII-minimized Marathi/Hindi/English outdoor audio.
- **Days 6–10 (G1 Supply Onboarding & Recovery Drill):** Execute `03_g1_supply_onboarding_and_stale_capacity_protocol.md` with >=3 independent crew leads and >=3 machinery providers; run stale-capacity recovery drill.
- **Days 10–14 (Dataset Labeling, Benchmark & Baseline Pack):** De-identify and hold out utterances by speaker and village; supplement with expert-authored adversarial/edge-case utterances (`services/ai/eval/datasets/adversarial_seed_v1.jsonl`); run Sarvam Saaras STT / Bulbul TTS parity benchmark; publish `04_pilot_baseline_pack_template.md` and update PRD assumptions & Slice B backlog.

## Non-Negotiable Guardrails

1. **Explicit Consent & PII Minimization:** Never store raw farmer audio or phone numbers without explicit recorded consent (`consent_id`, `consent_recorded_at`) and PII minimization (`KhetRaah_Engineering_Buildbook_v2.0.md:L492`).
2. **Zero Fictional Pilot Data:** Never insert fictional Khed taluka prices, crops, or synthetic provider records (`KR-GOLDEN-001`, `provider_a`, `crew_a`, `Farmer A`, `East field`) into pilot or production partner rosters (`KhetRaah_Product_PRD_v2.0.md:L58`). The gate validator automatically rejects them.
3. **Strict Speaker & Village Holdout:** Evaluation splits must never share a speaker or village across `train`/`dev`/`test` (`KhetRaah_Engineering_Buildbook_v2.0.md:L492`).
4. **Parallel Slice A Execution:** Slice A core identity, consent, and plan draft engineering continues in parallel (`KhetRaah_Engineering_Buildbook_v2.0.md:L496`).
5. **G2 Gates Remain Closed:** Do **not** promise nationwide supply, live lender referrals, or guaranteed credit during discovery interviews (`KhetRaah_Product_PRD_v2.0.md:L58`, `L66`). Full G2 lab, seed registry, warehouse, and regulated lender contracting follows in Phase 3 and Phase 4.

## Documents in This Pack

- `01_anchor_fpo_agreement_template.md` — Anchor FPO polygon selection & written pilot coordination agreement
- `02_g0_behavioral_interview_guide.md` — G0 behavioral interview guide, inclusive sampling quotas & voice consent script
- `03_g1_supply_onboarding_and_stale_capacity_protocol.md` — G1 provider onboarding checklist & stale-capacity recovery test protocol
- `04_pilot_baseline_pack_template.md` — Validated pilot baseline pack & PRD/Slice B update checklist
- `data/sprint_manifest.json` — Canonical live sprint manifest (`PENDING_FIELD_EXECUTION`)
