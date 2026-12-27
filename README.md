# KhetRaah

An invite-only farm assistant with a FastAPI service, a Next.js PWA and a separate synthetic evaluation harness. The pilot stores compliance state and retry keys **in memory**. Use one API process: restarting discards that state. The PostgreSQL migrations and smoke tests are a separate schema check, not runtime persistence. Pilot identities and approval records are synthetic, not clearance to go live.

## Run locally

From the repository root with Python 3.11+ and Node as specified in `.nvmrc`:

```bash
uv sync --extra dev
npm --prefix apps/web ci
# Set SARVAM_API_KEY in the API process environment before starting it.
uv run --extra dev python -m uvicorn khetraah_api.main:app --host 127.0.0.1 --port 8080
```

In a second terminal, run `npm --prefix apps/web run dev`. Open http://127.0.0.1:3000 and enter `KHED-FARMER-01` or `KHED-OPS-DPO` for local staged testing. The API docs are at http://127.0.0.1:8080/docs. Alternatively activate a virtual environment and use `pip install -e ".[dev]"`. Both processes need the same `SESSION_SIGNING_SECRET` when overriding the local default. Do not deploy the staged identities or default secret. To override all demo invites, point `PILOT_INVITES_FILE` at a private JSON file outside the repository with the shape of `src/khetraah_api/pilot_invites.json`. `TENANT_BRAND_NAME` and `TENANT_ALLOWED_DOMAIN` set the initial tenant. Restart the API after changing these settings.

### Try the crew desk without an AI key

1. Sign in as `KHED-FARMER-01` and type “4 workers tomorrow” or “उद्या ४ कामगार”. Choose **Check cost and dates**. The shortcut only fills a draft, using a local rule for a worker count and today/tomorrow. You can also open **Farm work** directly.
2. With the staged ₹500 daily wage, four workers cost ₹2,000 for one day. Enter ₹1,500 to see the gap and optionally switch to three workers. The budget stays on the device. Estimates exclude any other costs. Check the selected date, crew and two permissions before confirming the request.
3. In another browser profile, sign in as `KHED-OPS-DPO` and open **Crew desk**. In a pilot demonstration, simulate receiving the crew’s reply and enter a test register reference. An operator records acceptance or decline; the platform does not contact a crew, verify a phone call, make a payment or guarantee attendance.
4. Refresh **My crew requests** as the farmer to see the result. A pending request is cancellable and does not reserve anyone. Only accepted requests reduce the pilot ledger’s remaining capacity for that day. Sign in as `KHED-FARMER-02` to try a conflicting request and see an alternative day.

Work dates follow Indian Standard Time and span today through the next 29 days. The pilot allows one pending or accepted request per farmer, crew and date. Consent, eligibility and remaining capacity are rechecked when accepting. No job data survives an API restart. Chat and recorded speech still require Sarvam; the crew desk, estimates and status checks do not.

### Workspace and assistant

The private workspace uses the KhetRaah wordmark and Harvest Ledger palette. The public invitation screen identifies the configured tenant. The install manifest uses the tenant name until trademark clearance is recorded.

On desktop, **New chat** starts a separate thread and the sidebar lists recent conversations. On a phone, open the side panel for recent conversations and use the bottom navigation for farm tools. Language changes preserve your draft. **Speak** appends an editable transcript; **Listen** reads an answer in the language in which it was written.

- Credentials belong only in the API environment. See `.env.example`; env files are not loaded automatically by the API. Do not use a `NEXT_PUBLIC_` variable for a secret.
- Sarvam Conversations answers text questions, Saaras transcribes voice clips and Bulbul reads responses aloud. The first chat or microphone action requires consent. Review a transcript before sending it. Withdrawing in Privacy or revoking Sarvam in Operations blocks further processing. No provider key means chat and voice are unavailable; the farm tools still work.
- The chat is read-only and cannot book a crew or make a finance decision. Only the last five exchanges and new question go to the model, not session or farm records. Threads and drafts stay in memory in the signed-in farmer workspace. New chat starts a separate thread. Reloading, locking or signing out clears all threads. No chat history is written to browser storage. Lock ends the signed session; re-enter an invite code to resume.
- `GET /api/v1/assistant/ui` combines tenant configuration and service availability with `src/khetraah_assistant/content/`. To change wording without a frontend build, copy the four JSON catalogs to a directory and set `KHETRAAH_CONTENT_DIR` to its absolute path. Reload the page to pick up edits. Keep the same keys and numbered substitutions. No live model or real field data is used for automated tests.

## Staged Compliance Gates for Non-Lending Pilot Launch

This repository implements the staged Gate G3 compliance architecture that unblocks an invitation-only FPO pilot for non-lending farm execution (`Mazdoor` labour, `Yantra` machinery, `Bhandar` storage) while keeping regulated lender referrals (`FIN-01` through `FIN-07`) hard-closed (`NO_OUTBOUND_REFERRAL`) until RBI counsel and regulated-entity contracts are signed.

### Key Capabilities

1. **Hard-Closed Finance Feature Flags (`FIN-01`–`FIN-07`, `OPS-06`)**
   - Feature flags scoped by `(region, category, channel)` default to closed.
   - All live lender endpoints require an active feature flag, active RBI Digital Lending Directions 2025 counsel signoff, signed Regulated Entity contract, and unrevoked lender partner record.
2. **Truthful Finance Fallback (`FIN-02`)**
   - Educational eligibility checklist, clearly labeled integer-paise hypothetical calculator (`is_hypothetical: true`, `is_live_offer: false`), and manual handoff receipts explicitly marked `NOT_SUBMITTED` with zero outbound transmission.
   - Rejects any financial credential fields (`PIN`, `OTP`, `Aadhaar`, `CVV`, banking passwords).
3. **Parameterized DPDP Retention & Data Rights (`ID-03`, `OPS-06`, `OPS-10`)**
   - Configurable retention windows (defaults: `30` days raw media, `30` days unverified drafts, `180` days transcripts) updatable at runtime by Ops without code redeployment.
   - Explicit consent capture and immediate withdrawal (blocking future sharing, logging auditable rights events, never falsely promising external third-party erasure).
   - Deterministic deletion propagation across object storage, search indexes, and caches while preserving records under active legal holds with plain-language explanations.
4. **Mazdoor Labour Compliance Gate (`LAB-01`, `LAB-06`)**
   - Gates crew onboarding and dispatch on active counsel-reviewed labour terms, adult verification, statutory minimum wage floor, and zero continuous worker location surveillance.
   - Non-retaliatory worker and farmer grievance intake.
5. **Vendor DPA Register & Pilot Brand Isolation**
   - Tracks Sarvam AI and India-region cloud DPAs (explicitly requiring validated DPDP controls beyond India hosting region alone) with runtime partner/source revocation.
   - Isolates pilot branding behind configurable tenant labels (`Khed FPO Pilot Desk`, `invite_only: true`, `public_store_listing_enabled: false`) until trademark and domain clearance are archived.
6. **AI Policy Guard**
   - Blocks AI-originated automated wage, lending, or access decisions and promises of external third-party erasure.

### Verification

```bash
# Python backend (FastAPI), eval harness and dev tools
pip install -e ".[dev]"      # or: uv sync --extra dev

# Format check, lint, tests
ruff format --check src tests
ruff check src tests
pytest -v

# 900-utterance AI evaluation gate and G3/G4/G5 pilot blocker check
make eval

# Browser integration (activate the Python environment, leave ports 8080 and 3100 free)
npm --prefix apps/web run build
npm --prefix apps/web run test:e2e

# Full CI-equivalent suite
make check
```

See `docs/compliance/approval-register.md` and `db/migrations/0001_compliance_gates.sql` for the compliance register and schema.
