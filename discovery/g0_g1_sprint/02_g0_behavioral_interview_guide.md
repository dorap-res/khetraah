# G0 Behavioral Discovery Interview Guide & Voice Capture Protocol

**References:** `KhetRaah_Product_PRD_v2.0.md:L64, L73`, `KhetRaah_Engineering_Buildbook_v2.0.md:L492`

## 1. Mandatory Sample Quotas (G0 Gate)

| Cohort | Minimum Count | Mandatory Representation & Focus |
|---|---|---|
| **Farm Operators** | **35** | Must include **women farmers**, **tenant/sharecropper operators**, and **shared-phone households**. Never presume land ownership or male household head. |
| **Observed Live Bookings** | **10** | Real end-to-end labour/machinery bookings observed in field: time from request to confirmation, calls made, quoted vs. final cost, cancellations/delays. |
| **Local Providers** | **10** | Independent crew leads & machinery owners: travel/idle time, seasonal bottlenecks, cancellation losses, payout preferences. |
| **FPO Coordinators** | **3** | Exception handling, spreadsheet/phone bottlenecks, economic buyer willingness, delegated assistance patterns. |
| **Agronomists** | **2** | Soil Health Card readability, local crop terminology, regional units, safe advisory boundaries. |

## 2. Explicit Consent & PII-Minimization Script (Mandatory Before Recording)

Read aloud in the participant's preferred language (**Marathi**, **Hindi**, or **English**) and record verbal confirmation (plus signed/thumbprint consent form ID) **before** starting any audio capture:

> *"We are studying how farmers and local providers arrange farm labour, tractor/machine rentals, and soil or seed checks. Your participation is completely voluntary. We will NOT store your name, phone number, or Aadhaar with your voice recording. We only keep a pseudonymized code for your village and speaker ID to test voice recognition in Marathi, Hindi, and English. We are NOT offering loans, guaranteed credit, or nationwide services today. You may stop or withdraw your consent at any time. Do you consent to participate and have your voice recorded for research?"*

- Record `consent_id` and `consent_recorded_at` before saving any audio clip.
- Strip personal names, phone numbers, and exact household addresses from transcripts and metadata before upload.
- Assign pseudonymized `speaker_id` (e.g. `spk_<hash>`) and `village_id` (`vil_<code_hash>`) for strict speaker-and-village evaluation holdouts.

## 3. Farmer Behavioral Interview Protocol (35 Farmers)

1. **Context Without Assumptions:** Ask who operates the plot, what units they use locally (e.g. acre, guntha, bigha, quintal), and whether the phone is shared across household members. Do **not** ask for land title proof or assume a male head of household.
2. **Last Real Booking Walkthrough:** Ask the farmer to show or recount their most recent real labour or machinery booking (and any missed/failed booking):
   - Total elapsed minutes from first outreach to confirmed arrival
   - Number of phone calls or in-person visits required
   - Quoted price (INR) vs. final paid amount (INR) and reasons for any delta
   - What happened if the provider was late, broke down, or cancelled
3. **Soil, Seed & Storage Evidence Check:** Ask to see an existing Soil Health Card, seed packet/tag, or warehouse receipt (only if willingly shown) to observe readability and trust gaps.
4. **Shared-Phone Privacy Observation:** Observe how notifications, call logs, or financial details are handled on shared devices; note what information must remain neutral/private.
5. **Unaided Voice Booking Task (Marathi / Hindi / English):**
   - Ask the farmer to speak naturally in their preferred language/dialect outdoors (capturing realistic background noise) as if requesting a tractor, labour crew, soil check, or seed check.
   - Note local crop names, local unit words, and whether the farmer understands readbacks of dates, quantities, and total cost vs. estimate.
6. **Economic Buyer & Dispute Questions:** Ask who pays for coordination, when, how (cash vs. UPI), and how disputes are resolved today.

## 4. Provider, FPO Coordinator & Agronomist Modules

- **Providers (10):** Document daily travel/idle minutes, peak-season turn-aways, no-show/cancellation rates, wage/fuel/transport pricing structure, and reaction to clustered/routed bookings.
- **FPO Coordinators (3):** Document current booking coordination volume, failure modes, staff time spent on manual reconciliation, and FPO willingness to pay as primary economic buyer.
- **Agronomists (2):** Validate local crop calendars, common Soil Health Card unit/extraction errors, unsafe dosage risks, and native Marathi/Hindi agricultural vocabulary.

## 5. Strict Non-Promises Reminder

Field researchers must **never** promise:
- Nationwide machine or labour availability
- Live loan offers, credit sanctions, or guaranteed e-NWR financing
- Automated pesticide/fertilizer dosage prescriptions
