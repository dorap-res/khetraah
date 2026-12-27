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
  partners: [],
  feature_flags: [],
  active_legal_holds: [],
};

const MOCK_CREWS = [
  {
    crew_id: "crew_khed_01",
    crew_name: "Khed Verified Harvest Crew A",
    region: "Khed, Pune",
    capacity: 6,
    wage_paise: 50000,
    statutory_min_wage_paise: 45000,
    labour_terms_version: "COUNSEL-LAB-2026-01",
  },
];

async function setupMocks(
  page: Page,
  capturedConsentPayloads: Record<string, unknown>[],
) {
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
          educational_checklist: ["Keep your warehouse receipt safe."],
          borrower_rights_notices: ["No bank login details are collected."],
          official_manual_pathway: "Visit your local bank branch.",
        },
      });
    }
    if (method === "GET" && path === "/api/v1/ops/audit") {
      return route.fulfill({ json: [] });
    }
    if (method === "POST" && path === "/api/v1/consents") {
      capturedConsentPayloads.push(
        req.postDataJSON() as Record<string, unknown>,
      );
      return route.fulfill({
        json: { consent_id: "consent_loc_001", status: "ACTIVE" },
      });
    }
    if (method === "POST" && path === "/api/v1/labour/dispatch") {
      return route.fulfill({
        json: {
          dispatch_id: "disp_loc_001",
          status: "AWAITING_PROVIDER_ACCEPTANCE",
          workers_allocated: 4,
          wage_paise_per_worker: 50000,
          total_wage_paise: 200000,
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: "Not found" } });
  });
}

test.describe("Localized farmer presenter layer & explicit consent flow", () => {
  test("switches language toggle across EN/MR/HI, updates <html lang>, and sends active locale in consent payload", async ({
    page,
  }) => {
    const consentPayloads: Record<string, unknown>[] = [];
    await setupMocks(page, consentPayloads);
    await setSessionCookie(page, "FARMER");
    await page.goto("/work");

    // Initial state: en-IN, unchecked consent boxes, disabled booking button
    await expect(page.locator("html")).toHaveAttribute("lang", "en-IN");
    const switcher = page.getByTestId("language-switcher");
    await expect(switcher).toBeVisible();

    // Verify >= 48px touch targets on language buttons
    const langButtons = switcher.locator("button");
    await expect(langButtons).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      const box = await langButtons.nth(i).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(48);
    }

    // Switch to Marathi
    await switcher.getByRole("button", { name: "मराठी" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "mr-IN");
    await expect(page.getByRole("link", { name: /शेतीकाम/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /अर्थ/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /गोपनीयता/ })).toBeVisible();

    // Check both consent boxes and book in Marathi
    await page.locator("#dpdp-ack-checkbox").check();
    await page.locator("#labour-ack-checkbox").check();
    await page
      .getByRole("button", { name: /संमती द्या आणि टोळी बुक करा/ })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "निश्चित करा आणि बुक करा" })
      .click();

    await expect.poll(() => consentPayloads.length).toBe(1);
    expect(consentPayloads[0].locale).toBe("mr-IN");
    await expect(page.getByTestId("booking-receipt-card")).toBeVisible();
    await expect(page.getByTestId("booking-receipt-card")).toContainText(
      /₹(2,000|२,०००)/,
    );

    // Switch to Hindi and verify <html lang> & tabs update
    await switcher.getByRole("button", { name: "हिंदी" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "hi-IN");
    await expect(page.getByRole("link", { name: /खेती/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /वित्त/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /गोपनीयता/ })).toBeVisible();
  });

  test("shows plain localized retry error instead of technical jargon on network failure", async ({
    page,
  }) => {
    await page.route("**/api/v1/**", async (route) => {
      if (route.request().url().includes("/api/v1/assistant/"))
        return route.continue();
      if (route.request().url().includes("/privacy/retention-policy"))
        return route.continue();
      const url = new URL(route.request().url());
      if (url.pathname === "/api/v1/labour/grievances") {
        return route.abort("connectionrefused");
      }
      if (url.pathname === "/api/v1/labour/crews") {
        return route.fulfill({ json: MOCK_CREWS });
      }
      if (url.pathname === "/api/v1/ops/compliance") {
        return route.fulfill({ json: MOCK_COMPLIANCE });
      }
      return route.fulfill({ json: [] });
    });

    await setSessionCookie(page, "FARMER");
    await page.goto("/work");
    await page.locator("#grievanceText").fill("Verify wages");
    await page.getByRole("button", { name: "Submit Issue" }).click();

    const alertRegion = page.locator(
      '[role="alert"][aria-live="assertive"][aria-atomic="true"]',
    );
    await expect(alertRegion).toContainText(
      "We could not connect right now. Please check your internet and try again.",
    );
    await expect(alertRegion).not.toContainText("compliance API");
  });

  test("farmer tabs contain zero internal taxonomy codes (FIN-04, NOT_SUBMITTED, NO_OUTBOUND_REFERRAL)", async ({
    page,
  }) => {
    await setupMocks(page, []);
    await setSessionCookie(page, "FARMER");
    await page.goto("/work");

    for (const tabPattern of [/Farm work/, /Finance/, /Privacy/]) {
      await page.getByRole("link", { name: tabPattern }).click();
      const bodyText = await page.locator("main").innerText();
      expect(bodyText).not.toContain("FIN-04");
      expect(bodyText).not.toContain("NOT_SUBMITTED");
      expect(bodyText).not.toContain("NO_OUTBOUND_REFERRAL");
      expect(bodyText).not.toContain("compliance API");
      await expect(page.locator("pre")).toHaveCount(0);
    }
  });
});
