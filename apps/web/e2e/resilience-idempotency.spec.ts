import { setSessionCookie } from "./pilot-session";
import { expect, Page, test } from "@playwright/test";

const MOCK_COMPLIANCE = {
  tenant: {
    tenant_brand_name: "Khed FPO Pilot Desk",
    allowed_domain: "pilot.khed-fpo.internal",
    invite_only: true,
    public_store_listing_enabled: false,
    trademark_clearance_approved: false,
    pilot_disclaimer: "Invite-only pilot",
  },
  retention_policy: {
    policy_version: 1,
    raw_media_days: 30,
    unverified_drafts_days: 30,
    transcripts_days: 180,
    ai_checkpoint_ttl_hours: 24,
    audit_and_financial_days: 2555,
    updated_by: "ops_dpo_khed",
    reason: "Initial DPDP schedule",
  },
  approvals: [],
  partners: [
    {
      partner_id: "sarvam_ai",
      partner_name: "Sarvam AI",
      kind: "SPEECH_AI",
      status: "APPROVED",
      dpa_document_ref: "DPA-SARVAM-2026-01",
      hosting_region: "ap-south-1",
      dpdp_controls_validated: true,
      no_training_on_farmer_data: true,
      revoked_reason: null,
    },
  ],
  feature_flags: [],
  active_legal_holds: [],
};

const MOCK_CREWS = [
  {
    crew_id: "crew_khed_01",
    crew_name: "Sahyadri Harvest Crew",
    region: "MH-PUNE-KHED",
    capacity: 6,
    wage_paise: 65000,
    statutory_min_wage_paise: 55000,
    labour_terms_version: "COUNSEL-LAB-2026-01",
  },
];

async function setupBaseMocks(page: Page) {
  await page.route("**/api/v1/**", async (route) => {
    if (route.request().url().includes("/api/v1/assistant/")) return route.continue();
    if (route.request().url().includes("/privacy/retention-policy"))
      return route.continue();
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const path = url.pathname;

    if (method === "GET" && path === "/api/v1/ops/compliance") {
      return route.fulfill({ json: MOCK_COMPLIANCE });
    }
    if (method === "GET" && path === "/api/v1/labour/crews") {
      return route.fulfill({ json: MOCK_CREWS });
    }
    if (method === "GET" && path === "/api/v1/consents") {
      return route.fulfill({ json: [] });
    }
    if (method === "GET" && path === "/api/v1/finance/checklist") {
      return route.fulfill({
        json: {
          finance_gate_status: "NO_OUTBOUND_REFERRAL",
          outbound_referral_enabled: false,
          educational_checklist: ["Verify WDRA receipt."],
          borrower_rights_notices: ["No credentials collected."],
          official_manual_pathway: "Visit local bank branch.",
        },
      });
    }
    if (method === "GET" && path === "/api/v1/ops/audit") {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: "Not mocked" } });
  });
}

test.describe("Resilient API client, idempotency, and safe recovery UX", () => {
  test("offline state renders actionable red banner, crews recovery card, disabled submit with amber notice, and zero uncaught errors", async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (err) => pageErrors.push(err));

    await page.route("**/api/v1/labour/**", (route) =>
      route.abort("internetdisconnected"),
    );
    await setSessionCookie(page, "FARMER");
    await page.goto("/work");

    const offlineBanner = page.getByTestId("offline-alert-banner");
    await expect(offlineBanner).toBeVisible();
    await expect(offlineBanner).toContainText(
      "You are offline. Reconnect to send new requests.",
    );
    await expect(
      offlineBanner.getByRole("button", { name: "Try again" }),
    ).toBeVisible();

    const recoveryCard = page.getByTestId("crews-recovery-card");
    await expect(recoveryCard).toBeVisible();
    await expect(recoveryCard).toContainText(
      "Verified farm crews will appear once your connection returns.",
    );
    await expect(
      recoveryCard.getByRole("button", { name: "Reload Crews" }),
    ).toBeVisible();

    const submitGrievanceBtn = page.getByRole("button", {
      name: "Submit Issue",
    });
    await expect(submitGrievanceBtn).toBeDisabled();
    await expect(
      page.getByText("Not sent while offline. Reconnect to submit your issue."),
    ).toBeVisible();

    // Retry while still offline does not throw uncaught exceptions
    await offlineBanner.getByRole("button", { name: "Try again" }).click();
    await recoveryCard.getByRole("button", { name: "Reload Crews" }).click();
    expect(pageErrors).toHaveLength(0);
  });

  test("blocks empty grievance with inline FieldError and never sends fallback text", async ({
    page,
  }) => {
    let grievancePostCount = 0;
    await setupBaseMocks(page);
    await page.route("**/api/v1/labour/grievances", async (route) => {
      if (route.request().url().includes("/api/v1/assistant/"))
        return route.continue();
      if (route.request().url().includes("/privacy/retention-policy"))
        return route.continue();
      grievancePostCount += 1;
      await route.fulfill({ json: { grievance_id: "should_not_happen" } });
    });
    await setSessionCookie(page, "FARMER");
    await page.goto("/work");

    await page.getByRole("button", { name: "Submit Issue" }).click();
    await expect(page.locator("#grievanceText-error")).toBeVisible();
    await expect(page.locator("#grievanceText")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(grievancePostCount).toBe(0);
  });

  test("blocks over-capacity booking before calling POST /api/v1/consents", async ({
    page,
  }) => {
    let consentPostCount = 0;
    await setupBaseMocks(page);
    await page.route("**/api/v1/consents", async (route) => {
      if (route.request().url().includes("/api/v1/assistant/"))
        return route.continue();
      if (route.request().url().includes("/privacy/retention-policy"))
        return route.continue();
      if (route.request().method() === "POST") {
        consentPostCount += 1;
        return route.fulfill({ json: { consent_id: "orphaned_consent" } });
      }
      return route.fulfill({ json: [] });
    });
    await setSessionCookie(page, "FARMER");
    await page.goto("/work");

    await page.locator("#dpdp-ack-checkbox").check();
    await page.locator("#labour-ack-checkbox").check();
    await page.locator("#workersCount").fill("9");
    await page.getByRole("button", { name: "Confirm & Book Crew" }).click();

    await expect(page.locator("#workersCount-error")).toBeVisible();
    await expect(page.locator("#workersCount-error")).toContainText(
      "maximum capacity of 6",
    );
    expect(consentPostCount).toBe(0);
  });

  test("rejects 0-day retention, clears prior green banner, and surfaces RFC 9457 ProblemDetails on 422", async ({
    page,
  }) => {
    let putCount = 0;
    await setupBaseMocks(page);
    await page.route("**/api/v1/ops/retention-policy", async (route) => {
      if (route.request().url().includes("/api/v1/assistant/"))
        return route.continue();
      if (route.request().url().includes("/privacy/retention-policy"))
        return route.continue();
      putCount += 1;
      const body = route.request().postDataJSON() as {
        raw_media_days?: number;
      };
      if (body.raw_media_days === 1) {
        return route.fulfill({
          status: 422,
          json: {
            title: "Invalid request",
            status: 422,
            code: "VALIDATION_ERROR",
            detail: "Retention policy rejected by server validation.",
            next: "REVIEW_DPDP_POLICY",
          },
        });
      }
      return route.fulfill({ json: { status: "UPDATED" } });
    });
    await setSessionCookie(page, "OPS");
    await page.goto("/ops/compliance");

    const statusRegion = page.locator(
      '[role="status"][aria-live="polite"][aria-atomic="true"]',
    );
    const alertRegion = page.locator(
      '[role="alert"][aria-live="assertive"][aria-atomic="true"]',
    );

    await page.getByLabel("Reason for change").fill("Policy review");
    await page.getByRole("button", { name: "Save retention policy" }).click();
    await expect(statusRegion).toContainText("Retention policy updated");

    // 0-day retention clears green banner and shows inline validation error
    await page.locator("#rawMediaDays").fill("0");
    await page.getByLabel("Reason for change").fill("Policy review");
    await page.getByRole("button", { name: "Save retention policy" }).click();
    await expect(statusRegion).toHaveText("");
    await expect(page.locator("#rawMediaDays-error")).toBeVisible();
    await expect(alertRegion).toContainText("at least 1 day");

    // Server HTTP 422 ProblemDetails surfaces title, detail, and suggested action
    await page.locator("#rawMediaDays").fill("1");
    await page.getByLabel("Reason for change").fill("Policy review");
    await page.getByRole("button", { name: "Save retention policy" }).click();
    await expect(alertRegion).toContainText("Invalid request");
    await expect(alertRegion).toContainText(
      "Retention policy rejected by server validation.",
    );
    await expect(alertRegion).toContainText("Review dpdp policy");
    expect(putCount).toBe(2);

    // Switching tabs clears active error banner
    await setSessionCookie(page, "FARMER");
    await page.goto("/work");
    await expect(alertRegion).toHaveText("");
  });

  test("attaches UUID Idempotency-Key header and reuses it when retrying after network failure", async ({
    page,
  }) => {
    const seenKeys: string[] = [];
    let shouldFail = true;
    await setupBaseMocks(page);
    await page.route("**/api/v1/labour/grievances", async (route) => {
      if (route.request().url().includes("/api/v1/assistant/"))
        return route.continue();
      if (route.request().url().includes("/privacy/retention-policy"))
        return route.continue();
      const key = route.request().headers()["idempotency-key"];
      if (key) seenKeys.push(key);
      if (shouldFail) {
        shouldFail = false;
        return route.abort("failed");
      }
      return route.fulfill({
        status: 201,
        json: {
          grievance_id: "grv_retry_1",
          status: "OPEN_ANTI_RETALIATION",
          summary: "Need drinking water shade",
          anti_retaliation_protected: true,
        },
      });
    });
    await setSessionCookie(page, "FARMER");
    await page.goto("/work");

    await page.locator("#grievanceText").fill("Need drinking water shade");
    await page.getByRole("button", { name: "Submit Issue" }).click();

    // First attempt failed with network error -> offline banner appears
    await expect(page.getByTestId("offline-alert-banner")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("offline-alert-banner")).toHaveCount(0);

    // Retry submits with the exact same Idempotency-Key
    await page.getByRole("button", { name: "Submit Issue" }).click();
    const statusRegion = page.locator(
      '[role="status"][aria-live="polite"][aria-atomic="true"]',
    );
    await expect(statusRegion).toContainText(
      "Your issue report has been saved",
    );

    expect(seenKeys).toHaveLength(2);
    expect(seenKeys[0]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(seenKeys[0]).toBe(seenKeys[1]);
  });

  test("Legal Hold confirmation dialog supports Escape dismissal without calling API", async ({
    page,
  }) => {
    let legalHoldCalls = 0;
    await setupBaseMocks(page);
    await page.route("**/api/v1/ops/legal-holds", async (route) => {
      if (route.request().url().includes("/api/v1/assistant/"))
        return route.continue();
      if (route.request().url().includes("/privacy/retention-policy"))
        return route.continue();
      legalHoldCalls += 1;
      await route.fulfill({ json: { hold_id: "hold_1" } });
    });
    await setSessionCookie(page, "OPS");
    await page.goto("/ops/compliance");

    await expect(page.getByLabel("Subject ID")).toBeVisible();
    for (const input of await page.locator("form:nth-of-type(2) input").all())
      await input.fill("Case");
    await page.getByRole("button", { name: "Place legal hold" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Place legal hold");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(legalHoldCalls).toBe(0);
  });
});
