# KhetRaah

An invite-only farm assistant with a FastAPI service, a Next.js PWA and a separate synthetic evaluation harness. The pilot stores compliance state and retry keys **in memory**. Use one API process: restarting discards that state. The PostgreSQL migrations and smoke tests are a separate schema check, not runtime persistence. Pilot identities and approval records are synthetic, not clearance to go live.

## Try a local demo

Install [uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org/) with npm, then run one command in the repository root:

```bash
uv run --locked python scripts/demo.py
```

Open **http://127.0.0.1:3210/start** in a private browser window. Choose a sample farmer or operations account. In a farmer session, select **Check weather**, search for a town in India and choose a forecast date. Review the proposed worker count and price before submitting. In a separate browser profile, open **Crew desk** or **Integrations** as operations staff.

The launcher installs missing web dependencies, builds an isolated web app, starts both services on loopback and generates a temporary session secret. When `SARVAM_API_KEY` is set in your environment or in the repository's `.env`, the demo uses Sarvam for chat, voice and photos, and those requests are billed to that key. Only the API receives the key and any `SARVAM_CHAT_MODEL`, `SARVAM_VISION_MODEL` or `SARVAM_STT_MODEL`; nothing else is taken from `.env`. Pass `--no-sarvam` to keep Sarvam off, or `--ollama` to choose a local model instead. The launcher does not publish an automation key or install a model. The first build requires internet access to install packages. On exit, the temporary app and in-memory bookings are discarded. Use `--port 3211 --api-port 8788` if the default ports are busy, or `--check` to smoke-test startup and exit. Demo accounts are not for public deployments.

**Open-source integrations:** [Ollama for local chat and photos, Open-Meteo forecasts and a read-only Node-RED feed](docs/INTEGRATIONS.md). General AI needs Sarvam or a running local model. Without either, crew scheduling, forecast search, finance estimates and local photo checks still work.

## Run locally

From the repository root with Python 3.11+ and Node as specified in `.nvmrc`:

```bash
uv sync --extra dev
npm --prefix apps/web ci
# Once: copy .env.example to .env and set SARVAM_API_KEY in it.
uv run --extra dev python -m uvicorn khetraah_api.main:app --host 127.0.0.1 --port 8080
```

For local development the API reads `.env` from the directory it starts in (the repository root above) and never overrides a variable that is already set in its environment. The web server reads only `SESSION_SIGNING_SECRET` and `SESSION_COOKIE_SECURE` from that file, so both verify the same session cookie. Neither reads it when `APP_ENV` is set to anything other than `development` or `local`. Point `KHETRAAH_ENV_FILE` at another file, or set it to an empty value to turn this off (PowerShell and `cmd` cannot set an empty variable; name a file that does not exist instead).

In a second terminal, run `npm --prefix apps/web run dev`. Open http://127.0.0.1:3000 and enter `KHED-FARMER-01` or `KHED-OPS-DPO` for local staged testing. The API docs are at http://127.0.0.1:8080/docs. Alternatively activate a virtual environment and use `pip install -e ".[dev]"`. Both processes need the same `SESSION_SIGNING_SECRET` when overriding the local default; a value in `.env` reaches both. Do not deploy the staged identities or default secret. To override all demo invites, point `PILOT_INVITES_FILE` at a private JSON file outside the repository with the shape of `src/khetraah_api/pilot_invites.json`. `TENANT_BRAND_NAME` and `TENANT_ALLOWED_DOMAIN` set the initial tenant. Restart the API after changing these settings.

### Troubleshooting chat

If chat, voice and photo answers are unavailable, check that `SARVAM_API_KEY` is set in `.env` or in the API's environment, and that the API was started from the repository root, where it looks for `.env`. Its startup log reports how many variables it loaded from the file, never their names or values. Restart after changing settings. Exported process variables take precedence over the file. If you export `SESSION_SIGNING_SECRET` instead of keeping it in `.env`, use the same value in the web server environment. Never put the Sarvam key in the web app.

A failed provider request logs only the endpoint, upstream status and a fixed reason. For `authentication_failed` (401) check the server key; for `billing_required` (402) check credits; for `access_denied` (403) check permissions. For `request_rejected` or `endpoint_or_model_not_found`, verify the selected model supports Sarvam v2 chat. For `rate_limited` (429), wait before resending. A `connection_failed` or `timeout` indicates a transport problem. No automatic retry is made for a potentially billable call.

### Try the crew desk without an AI key

1. Sign in as `KHED-FARMER-01` and type “4 workers tomorrow” or “उद्या ४ कामगार”. Choose **Check cost and dates**. The shortcut only fills a draft, using a local rule for a worker count and today/tomorrow. You can also open **Farm work** directly.
2. With the staged ₹500 daily wage, four workers cost ₹2,000 for one day. Enter ₹1,500 to see the gap and optionally switch to three workers. The budget stays on the device. Estimates exclude any other costs. Check the selected date, crew and two permissions before confirming the request.
3. In another browser profile, sign in as `KHED-OPS-DPO` and open **Crew desk**. In a pilot demonstration, simulate receiving the crew’s reply and enter a test register reference. An operator records acceptance or decline; the platform does not contact a crew, verify a phone call, make a payment or guarantee attendance.
4. Refresh **My crew requests** as the farmer to see the result. A pending request is cancellable and does not reserve anyone. Only accepted requests reduce the pilot ledger’s remaining capacity for that day. Sign in as `KHED-FARMER-02` to try a conflicting request and see an alternative day.

Work dates follow Indian Standard Time and span today through the next 29 days. The pilot allows one pending or accepted request per farmer, crew and date. Consent, eligibility and remaining capacity are rechecked when accepting. No job data survives an API restart. General chat uses Sarvam or a selected local Ollama model. Recorded speech and natural readback use Sarvam. Without hosted voice, **Listen** can read an answer with the phone's or computer's own speech engine on tap; `KHETRAAH_DEVICE_VOICE=0` turns that off. Crew planning, problem reports, estimates, forecasts and status checks work without a model.

### Ask, review and act in a conversation

- Type or say “I need workers”, or choose **Plan a crew**. KhetRaah asks only for what is missing and offers quick replies in a bar above the composer that names the draft you are replying to: worker counts, then **Today**, **Tomorrow** or **Day after tomorrow** with their dates, or **Pick a date**. Tap ✕ or say “cancel” to close the draft. Words that don't change the draft stay local; **Ask KhetRaah instead** sends them to the assistant only if you choose to. You can also edit the fields, check weather or choose a crew. **Review crew request** shows the price, date and two unchecked permissions, and **Hear details** reads the count, date and amount aloud before you decide. Only **Submit request** sends it to the pilot desk. A recorded request is not an accepted booking. If a submit can't be confirmed, the draft locks. A retry reuses the same keys, and if the pilot desk refuses it as a duplicate, KhetRaah shows the request the desk already holds instead of saying nothing was sent. A new request for a crew and date you already asked for says so and links **My crew requests**. The receipt shows its status and next steps such as **Check status** and **Plan another crew**.
- **My crew requests** looks up the latest result. “Cancel my crew request” offers the pending request for review. If several qualify, choose one in Farm work. Cancellation always requires confirmation. The model cannot perform actions, approve payments or make lending decisions.
- Asking KhetRaah to delete your data or to apply for a loan gets the app's own answer and a button to **Privacy** or **Finance**. These requests never reach the model, which cannot delete data or apply for credit.
- **Report a problem**, or a complaint that mentions a crew, workers or wages (“I want to complain, the crew did not pay wages”), opens an editable report with an emergency reminder. Nothing goes to your cooperative until you review and submit it. Reports never reach the AI model, and their text never appears in chat titles, history or readback. If the outcome can't be confirmed, the draft locks and **Try again** repeats the same request with the same retry key; for a few minutes the pilot server replays the first answer instead of recording it again. If you close an unconfirmed report, KhetRaah asks you to check with your cooperative before reporting it again. Photos can't be attached to a report.
- When the assistant needs one more detail it may offer up to four short answers as quick replies. A tap only sends that text to the assistant as your next message. Suggestions that look like actions, money, dosages or identifiers are dropped, and answers about photos never offer them.
- Use **Speak** to dictate. A level meter and timer show the recording, which stops by itself after you pause. Review the transcript before sending; it is never sent automatically. Spoken questions get text and spoken answers unless muted, including the app's own follow-up questions during a spoken request. Answers to photo questions are only read aloud under the chat and voice permission, never under a photo batch's one-time permission. Receipts, lookups and reports are tap-to-listen only. Browser autoplay restrictions may require tapping **Listen**. Voice recording needs microphone permission and HTTPS or a loopback address.
- Attach, take (on a phone), paste or drop up to four JPEG, PNG or WebP photos of up to 20 megapixels. Each photo is resized to at most 1280 pixels and re-encoded on the device without metadata; the 6 MiB per photo and 12 MiB combined limits apply to those copies. A photo that can't be read is left out with a notice. Tap a numbered preview to compare photos in a viewer with previous and next controls (arrow keys on a keyboard). Sending shows upload progress, and an answer that mentions “Photo 2” links to that photo. Sharing requires approval for each batch. Only the selected photos are uploaded, and the server re-encodes them again before Sarvam receives them. Use **Ask about these photos again** to explicitly attach the same images to another message.
- In Sarvam mode the server uses the same `SARVAM_API_KEY` for photo questions via Sarvam v2 chat (`gemma4` by default, override with `SARVAM_VISION_MODEL`). Farmers do not enter keys or configure workflows. Without a configured vision model, image checks run on the device and compare only dimensions and brightness, not crop health. Photo observations are not a diagnosis.
- Progress shows what is happening (preparing, sending, reviewing) and for how long, with **Stop** to cancel. Errors keep your draft and offer **Try again**. Offline, the composer keeps your message and nothing is sent later by itself. When you scroll back, **Jump to latest** returns to the newest message.

### Workspace and assistant

The private workspace uses the KhetRaah wordmark and Harvest Ledger palette. The public invitation screen identifies the configured tenant. The install manifest uses the tenant name until trademark clearance is recorded.

On desktop, **New chat** starts a separate thread and the sidebar lists recent conversations. On a phone, open the side panel for recent conversations and use the bottom navigation for farm tools. Language changes preserve your draft. **Speak** appends an editable transcript; **Listen** reads an answer in the language in which it was written.

- Credentials belong only in the API environment. For local development the API also reads the repository's `.env` (see `.env.example`); the web server takes only the session settings from it. Do not use a `NEXT_PUBLIC_` variable for a secret.
- Sarvam Conversations answers text questions, Saaras transcribes voice clips and Bulbul reads responses aloud. The first chat or microphone action requires consent. Review a transcript before sending it. Withdrawing in Privacy or revoking Sarvam in Operations blocks further processing. An explicitly selected Ollama deployment uses local inference instead, with its own consent and no Sarvam voice processing; **Listen** may use the device's own speech engine on tap.
- Only the last five AI exchanges, new question and any explicitly selected photos go to the model. Local action turns, account details and receipts are excluded from model history. Threads, attachments and drafts stay in memory in the signed-in farmer workspace. New chat starts a separate thread. Reloading, locking or signing out clears all threads. No chat history is written to browser storage. Lock ends the signed session; re-enter an invite code to resume.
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
