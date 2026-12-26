# KhetRaah Partner Capability & Approval Register

> Companion to `KhetRaah_Product_PRD_v2.0.md` and `KhetRaah_Engineering_Buildbook_v2.0.md`.  
> Every external connector and third-party messaging channel starts in `MANUAL_FALLBACK` on day one until written partner permission, legal/compliance review, engineering contract tests, and dual sign-off are recorded.

## 1. External Connectors (8)

| Connector ID | Vertical | Day-One Mode | Written Permission Required | Day-One Manual Fallback Behavior | Promotion Gate (`MANUAL_FALLBACK` -> `PRODUCTION`) |
|---|---|---|---|---|---|
| `farms_chc` | Yantra (Machinery) | `MANUAL_FALLBACK` | Written directory/API agreement with FARMS/CHC partner; public portal (`agrimachinery.nic.in`) grants no booking API. | Route to local contracted providers or create FPO-verified manual referral ticket (`AWAITING_PARTNER_CONFIRMATION`). Zero scraping. | Approval ref + Compliance sign-off + Engineering sign-off + Passing contract tests |
| `soil_card` | Mitti (Soil) | `MANUAL_FALLBACK` | Authorized Soil Health Card / approved agronomy knowledge source license + credentialed reviewer roster. | Preserve literal values/units, flag missing units (`NEEDS_CORRECTION`), route to qualified FPO/agronomist review. Never compute dosage from unclear OCR. | Approval ref + Compliance sign-off + Engineering sign-off + Passing contract tests |
| `sathi_seed` | Beej (Seed) | `MANUAL_FALLBACK` | Authorized SATHI / seed producer lookup API agreement; public trace page (`seedtrace.gov.in`) is informational only. | Decode tag/QR strictly as untrusted plain data, return `SOURCE_UNAVAILABLE` with `verified_badge: false`, `physical_authenticity: NOT_ESTABLISHED`, and official manual referral step. | Approval ref + Compliance sign-off + Engineering sign-off + Passing contract tests |
| `wdra_warehouse` | Bhandar (Warehouse) | `MANUAL_FALLBACK` | Registered warehouse intake API & authoritative e-NWR repository verification agreement. | Preserve original unit + normalized kg, treat unverified/stale capacity as `INQUIRY_ONLY`, never issue local receipts (`receipt_issued: false`), route to FPO/warehouse partner confirmation. | Approval ref + Compliance sign-off + Engineering sign-off + Passing contract tests |
| `regulated_lender` | Bhandar (Finance) | `MANUAL_FALLBACK` | Signed regulated lender contract, RBI Digital Lending Directions (2025) counsel sign-off, KFS disclosure verification. | Block all outbound lender referrals (`NO_OUTBOUND_REFERRAL`); show educational checklist/draft only with zero PII shared. | Approval ref + Compliance sign-off + Engineering sign-off + Passing contract tests |
| `psp` | Payments | `MANUAL_FALLBACK` | Contracted PSP merchant agreement, webhook signature verification, settlement/refund reconciliation terms. | Block automated payment settlement; record two-party cash acknowledgement and FPO manual reconciliation (`MANUAL_RECONCILIATION_ONLY`). | Approval ref + Compliance sign-off + Engineering sign-off + Passing contract tests |
| `otp` | Identity | `MANUAL_FALLBACK` | Approved OTP/SMS provider contract, DLT template registration, rate limits, and data processing agreement. | Keep guest or FPO-assisted onboarding available for non-sensitive actions; block sensitive actions (finance referrals, account linking). | Approval ref + Compliance sign-off + Engineering sign-off + Passing contract tests |
| `weather_routing` | Routing / Safety | `MANUAL_FALLBACK` | Licensed weather/routing API contract with regional freshness SLA. | Return `SOURCE_UNAVAILABLE`, use provider-confirmed distance fallback, never emit work-safety weather guarantees. | Approval ref + Compliance sign-off + Engineering sign-off + Passing contract tests |

## 2. Messaging Channels (4)

| Channel ID | Day-One Mode | Service Window | Specific Policy Prerequisites | Fallback Path |
|---|---|---|---|---|
| `pwa` | `PRODUCTION` | Always open (first-party) | Canonical state surface; offline draft outbox; explicit status labels. | N/A (canonical surface) |
| `telegram` | `PRODUCTION` | Bot API session | Webhook secret validation; no inferred phone merge; explicit account link. | PWA deep link |
| `whatsapp` | `MANUAL_FALLBACK` | 24-hour customer service window | Written WhatsApp Business Solution Terms AI primary-use eligibility approval + approved message templates + region/account flag + dual sign-off. | Block free-form outbound; route notification to PWA/Telegram |
| `arattai` | `MANUAL_FALLBACK` | 48-hour conversational service window | Verified Arattai Business contract, pricing, media, and template terms + 48h window policy check + region/account flag + dual sign-off. | Block free-form outbound; route notification to PWA/Telegram |

## 3. Configuration-Driven Activation Procedure (Zero Code Changes)

1. Legal & Compliance records the signed written approval artifact ID (`approval_reference`).
2. Engineering runs the connector/channel contract test suite against the partner sandbox and records `contract_test_run_id`.
3. Operations lead submits a `POST /api/v1/capabilities/promote` request (or updates `config/capabilities.<cluster>.json`) containing:
   - `approval_reference`
   - `compliance_signoff` (distinct approver ID + timestamp + reason)
   - `engineering_signoff` (distinct approver ID + timestamp + reason)
   - `contract_tests_passed: true`
   - Channel-specific policy flags (for WhatsApp / Arattai)
4. The capability registry validates every gate fail-closed before switching the cluster flag to `PRODUCTION`.
