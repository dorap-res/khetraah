# Compliance & Partner Approval Register (Gate G3 Staging)

This register operationalizes the staged Gate G3 strategy: unblocking an invitation-only FPO pilot for non-lending farm execution (`Mazdoor`, `Yantra`, `Bhandar` storage) while keeping regulated lender referrals (`FIN-01` through `FIN-07`) hard-closed until RBI counsel and regulated entity contracts are signed.

## 1. Written Counsel Signoff Matrix

| Gate Key | Scope | Pilot Status | Required Before | Fail-Closed Behavior |
|---|---|---|---|---|
| `PILOT_DPDP_NOTICES` | Pilot privacy notices, consent scripts, retention schedule, data rights flow (MeitY DPDP Rules 2025) | Archived for Pilot (`COUNSEL-DPDP-2026-01`) | Pilot farmer onboarding & live data processing | Blocks `POST /api/v1/pilot/farmers/onboard` |
| `LOCAL_LABOUR_TERMS` | Mazdoor platform role, employment status, minimum wage floor, worker safety, anti-retaliation grievance, no continuous surveillance | Archived for Pilot (`COUNSEL-LAB-2026-01`) | Mazdoor crew onboarding & dispatch | Blocks `POST /api/v1/labour/crews` and `POST /api/v1/labour/dispatch` |
| `RBI_LENDING_COUNSEL` | RBI Digital Lending Directions 2025 (Master Direction 12848) LSP/DLA/KFS review | **PENDING (HARD-CLOSED)** | Any live `FIN-01`..`FIN-07` outbound referral | Rejects live finance endpoints with `NO_OUTBOUND_REFERRAL` |
| `RBI_REGULATED_ENTITY_CONTRACT` | Signed contract with RBI-regulated lender (bank/NBFC), KFS & grievance SLA | **PENDING (HARD-CLOSED)** | Any live `FIN-01`..`FIN-07` outbound referral | Rejects live finance endpoints with `NO_OUTBOUND_REFERRAL` |
| `TRADEMARK_AND_DOMAIN_CLEARANCE` | Public `KhetRaah` trademark, domain, and app-store clearance | **PENDING (HARD-CLOSED)** | Public brand launch or app-store listing | Enforces invite-only tenant label (`Khed FPO Pilot Desk`) and blocks public store listings |

## 2. Vendor & Partner Data Processor Register

| Partner ID | Kind | Hosting Region | DPA Ref | Privacy Limits | Status |
|---|---|---|---|---|---|
| `sarvam_ai` | `AI_PROCESSOR` | `ap-south-1` (India) | `DPA-SARVAM-2026-01` | `no_training_on_farmer_data=true`, `zero_retention_inference=true`, `dpdp_controls_validated=true` | Approved for Pilot (Revocable at runtime) |
| `india_cloud_hosting` | `CLOUD_HOSTING` | `ap-south-1` (India) | `DPA-CLOUD-IN-2026-01` | `dpdp_controls_validated=true` (legal basis, notices, KMS encryption, breach reporting verified — India region alone is insufficient) | Approved for Pilot (Revocable at runtime) |
| `demo_regulated_lender` | `REGULATED_LENDER` | `ap-south-1` (India) | Pending | Live referrals disabled until RBI counsel & RE contract signed | **PENDING (BLOCKED)** |

## 3. Parameterized DPDP Retention Defaults

Configured at runtime via `PUT /api/v1/ops/retention-policy` (no code redeployment required):
- **Raw media / audio:** `30` days
- **Unverified drafts:** `30` days
- **Transcripts & non-sensitive case content:** `180` days
- **AI checkpoint TTL:** `24` hours
- **Audit & financial records:** `2555` days (statutory/contractual)

## 4. Guardrails
- **Zero unlicensed lending:** Platform never collects financial credentials (PIN, OTP, Aadhaar, CVV, bank credentials), never charges lending fees, and never approves loans on a lender's behalf.
- **No automated high-impact AI decisions:** FastAPI policy guards block AI-originated automated wage, lending, or access decisions, and block promising erasure from external third parties.
- **Runtime revocation:** Ops can revoke any partner, vendor, or data source, update DPDP retention windows, toggle region/category/channel feature flags, and place/release legal holds without redeploying code.
