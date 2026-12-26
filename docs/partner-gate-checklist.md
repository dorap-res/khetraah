# KhetRaah Partner Gate Checklist & Flag-Flip Governance

**Cluster:** `khed-pune-mh-pilot-01` (Khed taluka, Pune district, Maharashtra)  
**Baseline:** Local-supply pilot (Yantra, Mazdoor, agronomist-reviewed Mitti on PWA and Telegram)  
**Policy:** Per `KhetRaah_Product_PRD_v2.0.md:L12,L433-L436` and `KhetRaah_Engineering_Buildbook_v2.0.md:L349-L358`, every gated vertical and external connector remains **hard-disabled** in `crates/domain/src/flags.rs` (`PILOT_LAUNCH_FLAGS`) and `services/ai/app/flags.py` until ALL gate criteria below are signed off by the accountable owners.

---

## 1. Pilot Launch Status Matrix

| Vertical / Connector | Launch Flag | Current Pilot Mode | Runtime Dependencies |
|---|---|---|---|
| **Yantra** (Machinery) | `yantra_enabled = true` | Locally contracted CHCs (>= 3 verified providers) | None (no FARMS scraping/API) |
| **Mazdoor** (Labour) | `mazdoor_enabled = true` | Locally contracted crew leads (>= 3 verified crews) | None |
| **Mitti** (Soil Health Card) | `mitti_enabled = true` | Agronomist-reviewed (>= 1 qualified agronomist); strict dose abstention | None |
| **PWA** (First-party web) | `pwa_enabled = true` | Canonical farmer/provider/FPO surface | None |
| **Telegram** (Bot API) | `telegram_enabled = true` | Active R0 messaging channel with disabled-vertical notices | Telegram Bot webhook secret only |
| **Beej** (Seed / SATHI) | `beej_enabled = false` | **Hard-disabled** — `503 VERTICAL_DISABLED` + Saathi Desk referral | Zero |
| **Bhandar** (Warehouse / WDRA) | `bhandar_enabled = false` | **Hard-disabled** — `503 VERTICAL_DISABLED` + Saathi Desk referral | Zero |
| **Finance** (Regulated lenders) | `finance_enabled = false` | **Hard-disabled** — `503 VERTICAL_DISABLED` + Saathi Desk referral | Zero |
| **WhatsApp** (Business API) | `whatsapp_enabled = false` | **Hard-disabled** — adapter uninitialized, zero credentials loaded | Zero |
| **Arattai** (Business API) | `arattai_enabled = false` | **Hard-disabled** — adapter uninitialized, zero credentials loaded | Zero |
| **PSP Checkout** | `psp_checkout_enabled = false` | Deferred — two-party cash acknowledgement + manual FPO reconciliation | Zero |
| **OTP Provider** | `otp_provider_enabled = false` | Deferred — guest general info + FPO-assisted readback verification | Zero |

---

## 2. Mandatory Gate Criteria Before Flipping Any Hard-Disabled Flag

No flag in `PILOT_LAUNCH_FLAGS` may be flipped from `false` to `true` until **all four gates** (Contract, Policy/Legal, Technical/Integration Tests, and Operational Readiness) are marked complete with dated artifact links and dual-control approval (Engineering Owner + Compliance/Product Owner).

### 2.1 Beej (Seed Verification / SATHI & Producer Registries)
- [ ] **Signed Contract / Written API Permission:** Written authorization from SATHI (`seedtrace.gov.in`) or participating state/producer registries permitting automated lot/tag lookups (public portal access does NOT imply API permission).
- [ ] **Live Policy Verification:** Legal & compliance review confirming copy never claims physical bag genuineness (`physical_authenticity: NOT_ESTABLISHED`), handles `SOURCE_UNAVAILABLE` without green badges, and treats QR payloads as untrusted data.
- [ ] **Integration & Adversarial Tests:** Golden test group `KR-11` (`SEED-01` through `SEED-07`) passing against certified partner sandbox, including QR prompt-injection tests, lot mismatch, stale evidence expiry, and outage fallback.
- [ ] **Operational Readiness:** Licensed dealer / public authority complaint escalation contacts verified in Saathi Desk runbook.

### 2.2 Bhandar (Warehouse Intake & Official Receipt / WDRA & Repositories)
- [ ] **Signed Contract / Written API Permission:** Executed agreements with registered WDRA warehouses and authorized repository interfaces (e-NWR) defining intake SLA, assay/weighment proof, and receipt verification callbacks.
- [ ] **Live Policy Verification:** Verification that KhetRaah never issues receipts locally, marks stale capacity as inquiry-only, and keeps deposit, release, and pledge states separate.
- [ ] **Integration & Adversarial Tests:** Golden test group `KR-12` (`WH-01` through `WH-05`) passing against certified partner sandbox, including duplicate official receipt key rejection (`official_receipt_keys`) and assay rejection recovery.
- [ ] **Operational Readiness:** Warehouse operator workspace onboarding and dispute SLA staffed.

### 2.3 Finance (Pledge Loan Referrals / Regulated Entities)
- [ ] **Signed Contract / Written API Permission:** Executed LSP/DLA/referral agreement with RBI-regulated lending entity (RE) specifying actual offer/KFS delivery, webhook signing, and complaint escalation.
- [ ] **Live Policy Verification:** Legal counsel sign-off under **RBI Digital Lending Directions 2025** (`KhetRaah_Product_PRD_v2.0.md:L288`) confirming zero custody of funds, zero underwriting/sanction claims, purpose-specific explicit consent, and neutral offer sorting.
- [ ] **Integration & Adversarial Tests:** Golden test group `KR-13` (`FIN-01` through `FIN-07`) passing against certified lender sandbox, including withdrawn consent blocking, missing KFS rejection, expired offer rejection, and out-of-order partner status reconciliation.
- [ ] **Operational Readiness:** Prerequisite `bhandar_enabled = true` with live verified official receipts; grievance escalation contact published.

### 2.4 WhatsApp (WhatsApp Business Platform)
- [ ] **Signed Contract / Written API Permission:** Approved WhatsApp Business Solution Provider (BSP) / Meta account with **written eligibility approval under WhatsApp Business Solution Terms** (`whatsapp.com/legal/business-solution-terms/`) addressing AI primary-use restrictions.
- [ ] **Live Policy Verification:** Verified opt-in/opt-out templates, 24-hour service window enforcement, quiet hours, and raw-body HMAC signature validation.
- [ ] **Integration & Adversarial Tests:** Golden test group `KR-17` (`CH-03`, `CH-05`) passing against WhatsApp sandbox, including closed-window free-form send denial and PWA fallback.
- [ ] **Operational Readiness:** Secrets provisioned via KMS (never committed to repo) and `ChannelAdapterRegistry` credential gate updated.

### 2.5 Arattai (Arattai Business Conversational API)
- [ ] **Signed Contract / Written API Permission:** Signed Arattai Business partner contract confirming pricing, media limits, webhook signature scheme, and template capabilities.
- [ ] **Live Policy Verification:** Live verification of Arattai's **48-hour conversational service window** (`help.arattaibusiness.in/portal/en/kb/articles/how-the-arattai-48-hour-service-window-works`) and outbound template constraints.
- [ ] **Integration & Adversarial Tests:** Golden test group `KR-17` (`CH-03`, `CH-05`) passing against Arattai sandbox, including 48-hour window expiration denial and PWA fallback.
- [ ] **Operational Readiness:** Secrets provisioned via KMS and channel monitoring alerts configured.

### 2.6 PSP Checkout & OTP Provider (Deferred Pilot External Connectors)
- [ ] **PSP Checkout (`psp_checkout_enabled`):** Signed merchant/PSP agreement, accountant-approved chart of accounts for fees/taxes/settlements, and `KR-15` (`OPS-05`, `OPS-09`) replay/signature/balanced-journal integration tests passing. Until signed, two-party cash acknowledgement + manual FPO reconciliation remains canonical.
- [ ] **OTP Provider (`otp_provider_enabled`):** Signed SMS/OTP telecom/DLT data contract, rate-limiting & shared-phone step-up tests (`KR-03`, `ID-01`) passing. Until signed, guest general info + FPO-assisted readback verification remains canonical.

---

## 3. Dual-Control Flag-Flip Procedure

1. Attach signed contract IDs, legal sign-off memo, and CI test run links to a release PR modifying `crates/domain/src/flags.rs` and `services/ai/app/flags.py`.
2. Obtain two independent approvals: **Engineering Lead** + **Compliance / Product Lead**.
3. Run full workspace test suite (`cargo test --workspace`, `pytest services/ai/tests`, `pnpm --dir apps/web build`) and staging canary verification before production rollout.
4. Keep kill-switch runbook ready to revert the flag to `false` immediately on any high-severity safety, policy, or partner outage incident.
