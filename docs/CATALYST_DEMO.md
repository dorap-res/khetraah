# Catalyst Development demo

This is a restricted, synthetic evaluation deployment, **not pilot-release approval or production**. Existing compliance and finance gates are unchanged. Each AppSail replica holds its own in-memory state; configure one instance and expect state to reset on restart. Do not enter real farmer data. The API is loopback-only and receives same-origin requests through the PWA.

## Setup

1. In GitHub Settings → Environments create `catalyst-demo` and restrict deployment to `develop`. Generate a Catalyst CLI CI token using `catalyst token:generate` for your authorized Catalyst India account. Save it as the environment secret `CATALYST_TOKEN`; never commit or share it in logs.
2. Pushes to `develop` deploy automatically after the build and authentication smoke test pass. The `catalyst-demo` environment controls access to the deployment token and any reviewer approvals; no extra repository variable is required. Alternatively, run the **Catalyst development demo** manual workflow on develop once the workflow is present on the default branch. Pull requests execute the build and smoke test without credentials.
3. The workflow targets the existing Catalyst project 54564000000178001 (organization 60077360744, India) and creates/deploys the `khetraah-demo` AppSail custom runtime in Development on port 9000. Check the job output and AppSail console for the assigned HTTPS URL.
4. Configure AppSail runtime environment variables: `KHETRAAH_FARMER_INVITE` and optionally `KHETRAAH_OPS_INVITE` with separate random private codes (e.g. generate each with `openssl rand -hex 24`). Set `SESSION_SIGNING_SECRET` to another private random value (32+ characters) to preserve sessions across restarts. If absent, a fresh random signing key is generated; if no invites are configured the login is intentionally disabled. Give reviewers only a farmer invite, not the operations invite.
5. Optional: configure a server-side `SARVAM_API_KEY` after checking the approved provider configuration; never expose it to the frontend. Without provider credentials, AI is disabled. Set `TENANT_ALLOWED_DOMAIN` to the assigned demo domain if necessary. Restart after editing runtime environment variables.
6. Verify the deployed HTTPS /start page, /api/v1/assistant/ui (demo list must be empty), successful login with a configured private invite, and denial of public fixture codes. Check the existing compliance gates and role boundaries before sharing the demo URL.

This deployment uses the Catalyst CLI's custom Docker image support; it is independent of production promotion. No Catalyst, session, invite or provider secret is built into the image.
