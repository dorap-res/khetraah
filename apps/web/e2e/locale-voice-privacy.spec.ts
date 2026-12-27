import { setSessionCookie } from "./pilot-session";
import path from "node:path";
import { expect, Page, test } from "@playwright/test";

const PROTOTYPE_FILE_URL = `file://${path.resolve(
  __dirname,
  "../../../KhetRaah_Harvest_Ledger_Prototype.html"
)}`;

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
    crew_name: "Sahyadri Harvest Crew",
    region: "MH-PUNE-KHED",
    capacity: 6,
    wage_paise: 65000,
    statutory_min_wage_paise: 55000,
    labour_terms_version: "COUNSEL-LAB-2026-01",
  },
];

const MOCK_CONSENTS = [
  {
    consent_id: "consent_001",
    subject_id: "farmer_pilot_001",
    purpose: "LABOUR_BOOKING",
    recipient: "Sahyadri Harvest Crew",
    status: "ACTIVE",
    policy_version: "COUNSEL-DPDP-2026-01",
  },
];

const MOCK_CHECKLIST = {
  finance_gate_status: "NO_OUTBOUND_REFERRAL",
  outbound_referral_enabled: false,
  educational_checklist: ["Verify WDRA warehouse receipt authenticity."],
  borrower_rights_notices: ["No credentials or bureau pulls are collected."],
  official_manual_pathway: "Visit local regulated bank branch directly.",
};

async function mockComplianceApi(
  page: Page,
  onConsentPost?: (body: Record<string, unknown>) => void
) {
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const pathname = url.pathname;

    if (method === "GET" && pathname === "/api/v1/ops/compliance") {
      return route.fulfill({ json: MOCK_COMPLIANCE });
    }
    if (method === "GET" && pathname === "/api/v1/labour/crews") {
      return route.fulfill({ json: MOCK_CREWS });
    }
    if (method === "GET" && pathname === "/api/v1/consents") {
      return route.fulfill({ json: MOCK_CONSENTS });
    }
    if (method === "GET" && pathname === "/api/v1/finance/checklist") {
      return route.fulfill({ json: MOCK_CHECKLIST });
    }
    if (method === "GET" && pathname === "/api/v1/ops/audit") {
      return route.fulfill({ json: [] });
    }
    if (method === "POST" && pathname === "/api/v1/consents") {
      const payload = req.postDataJSON() as Record<string, unknown>;
      onConsentPost?.(payload);
      return route.fulfill({
        json: { consent_id: "consent_new_001", status: "ACTIVE" },
      });
    }
    if (method === "POST" && pathname === "/api/v1/labour/dispatch") {
      return route.fulfill({
        json: { dispatch_id: "disp_001", status: "DISPATCHED" },
      });
    }
    return route.fulfill({ status: 404, json: { detail: "Unhandled mock route" } });
  });
}

test.describe("Prototype: state, locale, focus, status banner, and soil mismatch", () => {
  test("switches locale to Marathi and Hindi while preserving #helptext draft and focus", async ({
    page,
  }) => {
    await page.goto(PROTOTYPE_FILE_URL);

    // Navigate to Help / profile via sidebar button using keyboard Enter
    const helpNav = page.locator('#navigation button[data-focus-id="nav-help"]');
    await helpNav.focus();
    await page.keyboard.press("Enter");

    // Focus must stay on the active nav button, NOT reset to BODY
    const activeTagAfterNav = await page.evaluate(
      () => document.activeElement?.tagName
    );
    expect(activeTagAfterNav).not.toBe("BODY");
    await expect(helpNav).toBeFocused();

    // Type a support draft in #helptext
    const draftMessage = "पूर्व शेतातील सिंचन पंप बंद आहे";
    await page.locator("#helptext").fill(draftMessage);

    // Switch language to Marathi
    const localeSelect = page.locator("#locale");
    await localeSelect.focus();
    await localeSelect.selectOption("Marathi");

    await expect(page.locator("html")).toHaveAttribute("lang", "mr");
    await expect(page.locator("#helptext")).toHaveValue(draftMessage);
    await expect(page.locator("#help-draft-status")).toBeVisible();
    await expect(localeSelect).toBeFocused();

    // Check localized heading on Home screen
    await page.locator('#navigation button[data-focus-id="nav-home"]').click();
    await expect(page.locator("#content h2").first()).toContainText("नमस्कार");

    // Switch to Hindi and confirm #helptext still preserved
    await page.locator('#navigation button[data-focus-id="nav-help"]').click();
    await page.locator("#locale").selectOption("Hindi");
    await expect(page.locator("html")).toHaveAttribute("lang", "hi");
    await expect(page.locator("#helptext")).toHaveValue(draftMessage);

    await page.locator('#navigation button[data-focus-id="nav-home"]').click();
    await expect(page.locator("#content h2").first()).toContainText("नमस्ते");
  });

  test("announces status for all five previously silent actions and shows inline soil mismatch recovery", async ({
    page,
  }) => {
    await page.goto(PROTOTYPE_FILE_URL);
    const statusBanner = page.locator(
      '#status-banner[role="status"][aria-live="polite"]'
    );

    // 1. Soil mismatch inline error + recovery actions
    await page.locator('#navigation button[data-focus-id="nav-soil"]').click();
    await page.locator("#plot-confirm").selectOption("West field — mismatch");

    const mismatchPanel = page.locator('#soil-mismatch-error[role="alert"]');
    await expect(mismatchPanel).toBeVisible();
    await expect(mismatchPanel).toContainText("Plot mismatch");
    await expect(
      mismatchPanel.getByRole("button", { name: "Re-select East field" })
    ).toBeVisible();
    await expect(
      mismatchPanel.getByRole("button", { name: "Request FPO coordinator help" })
    ).toBeVisible();

    // Recovery action 1: Re-select East field clears the inline error
    await mismatchPanel
      .getByRole("button", { name: "Re-select East field" })
      .click();
    await expect(mismatchPanel).toHaveCount(0);

    // 2. toggleSeedMismatch announces status
    await page.locator('#navigation button[data-focus-id="nav-seed"]').click();
    await page
      .getByRole("button", { name: "Preview SEED-04 mismatch warning" })
      .click();
    await expect(statusBanner).toContainText("SEED-04");

    // 3. intakeRequest announces status
    await page
      .locator('#navigation button[data-focus-id="nav-warehouse"]')
      .click();
    await page.getByRole("button", { name: "Request intake review" }).click();
    await expect(statusBanner).toContainText("Warehouse intake");

    // 4 & 5. acceptIntake and verifyReceipt in Provider workspace announce status
    await page.locator('[data-role="provider"]').click();
    await page
      .locator('#navigation button[data-focus-id="nav-intake"]')
      .click();
    await page
      .getByRole("button", { name: "Accept sample appointment" })
      .click();
    await expect(statusBanner).toContainText("intake accepted");

    await page
      .getByRole("button", { name: "Simulate verified receipt source" })
      .click();
    await expect(statusBanner).toContainText("warehouse receipt verified");

    // 6. completeMachine announces status (confirm orders -> breakdown -> replacement -> accept -> complete)
    await page.locator('[data-role="farmer"]').click();
    await page
      .locator('#right button[data-focus-id="right-confirm-orders"]')
      .click();
    await page
      .locator('#right button[data-focus-id="right-break-machine"]')
      .click();
    await page
      .locator('#navigation button[data-focus-id="nav-machine"]')
      .click();
    await page.getByRole("button", { name: "Review revised quote" }).click();
    await page.locator("#replacement-consent").check();
    await page.locator("#confirm-replacement").click();

    await page.locator('[data-role="provider"]').click();
    await page.getByRole("button", { name: "Accept sample job" }).click();
    await page
      .getByRole("button", { name: "Simulate two-party completion" })
      .click();
    await expect(statusBanner).toContainText("Sample machine work completed");
  });
});

test.describe("PWA: localized shell, dynamic consent locale, voice readback, and shared-phone lock", () => {
  test("switches between English, Marathi, and Hindi, updates html lang and consent API locale payload", async ({
    page,
  }) => {
    const consentPayloads: Array<Record<string, unknown>> = [];
    await mockComplianceApi(page, (body) => consentPayloads.push(body));
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");

    await expect(page.locator("html")).toHaveAttribute("lang", "en-IN");

    // Switch to Marathi
    await page.locator('button[data-locale="mr-IN"]').click();
    await expect(page.locator("html")).toHaveAttribute("lang", "mr-IN");
    await expect(page.locator("h1.brand-title")).toContainText("खेड FPO");
    await expect(page.locator(".route-nav a").first()).toContainText("शेतीचे काम");

    // Book a crew in Marathi and verify POST /api/v1/consents sends locale: "mr-IN"
    await page.locator("#dpdp-ack-checkbox").check();
    await page.locator("#labour-ack-checkbox").check();
    await page.getByRole("button", { name: /संमती द्या आणि टोळी बुक करा/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /निश्चित करा आणि बुक करा/ }).click();

    await expect.poll(() => consentPayloads.length).toBeGreaterThanOrEqual(1);
    expect(consentPayloads[0].locale).toBe("mr-IN");

    // Switch to Hindi and verify html lang + UI copy + consent locale
    await page.locator('button[data-locale="hi-IN"]').click();
    await expect(page.locator("html")).toHaveAttribute("lang", "hi-IN");
    await expect(page.locator("h1.brand-title")).toContainText("खेड FPO");
    await expect(page.locator(".route-nav a").first()).toContainText("खेती का काम");

    await page.getByRole("button", { name: /पुष्टि करें और टोली बुक करें/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /पुष्टि करें और बुक करें/ }).click();

    await expect.poll(() => consentPayloads.length).toBeGreaterThanOrEqual(2);
    expect(consentPayloads[1].locale).toBe("hi-IN");
  });

  test("supports on-tap voice readback with graceful inline transcript fallback and no auto-play", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      // Simulate a device where speechSynthesis is unavailable to test graceful fallback
      Object.defineProperty(window, "speechSynthesis", {
        value: undefined,
        configurable: true,
      });
    });

    await mockComplianceApi(page);
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");

    // Transcript must NOT auto-open or auto-play before user taps Listen
    await expect(page.locator("#voice-transcript-fallback")).toHaveCount(0);

    // Switch to Marathi and tap Listen
    await page.locator('button[data-locale="mr-IN"]').click();
    await page.locator("#voice-readback-btn").click();

    const transcript = page.locator("#voice-transcript-fallback");
    await expect(transcript).toBeVisible();
    await expect(transcript).toHaveAttribute("data-fallback", "true");
    await expect(transcript).toContainText("पूर्व शेत");
  });

  test("locks shared-phone session to mask Finance and Consent panels until step-up PIN unlock", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");

    // Activate shared-phone lock from header pill
    const headerLock = page.locator("#header-lock-btn");
    await expect(headerLock).toHaveAttribute("aria-pressed", "false");
    await headerLock.click();
    await expect(headerLock).toHaveAttribute("aria-pressed", "true");

    // Tab 2 (Finance): sensitive estimate form must be hidden behind masked panel
    await page.getByRole("link", { name: /2\. Storage & Finance/ }).click();
    await expect(page.locator("#declaredVal")).toHaveCount(0);
    await expect(page.getByTestId("privacy-masked-panel")).toBeVisible();

    // Tab 3 (Privacy & Data): consents and export/delete must be masked
    await page.getByRole("link", { name: /3\. Privacy & Data/ }).click();
    await expect(page.getByRole("button", { name: "Download My Data Summary" })).toHaveCount(0);
    await expect(page.getByTestId("privacy-masked-panel")).toBeVisible();

    // Click unlock CTA -> step-up PIN dialog opens
    await page.getByRole("button", { name: "Unlock shared-phone session" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Wrong PIN stays locked and shows error
    await dialog.locator('input[type="password"]').fill("0000");
    await dialog.getByRole("button", { name: "Unlock Session" }).click();
    await expect(dialog).toContainText("Incorrect PIN");
    await expect(headerLock).toHaveAttribute("aria-pressed", "true");

    // Correct PIN (1234) unlocks sensitive panels
    await dialog.locator('input[type="password"]').fill("1234");
    await dialog.getByRole("button", { name: "Unlock Session" }).click();
    await expect(headerLock).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: "Download My Data Summary" })).toBeVisible();
  });

  test("maintains zero horizontal overflow and >=48px touch targets at 320px width", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await mockComplianceApi(page);
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");

    await page.locator("#pilot-details-toggle").click();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    for (const selector of [
      "#header-lock-btn",
      'button[data-locale="en-IN"]',
      'button[data-locale="hi-IN"]',
      'button[data-locale="mr-IN"]',
      "#voice-readback-btn",
      "#privacy-switch-btn",
    ]) {
      const box = await page.locator(selector).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(48);
    }
  });
});
