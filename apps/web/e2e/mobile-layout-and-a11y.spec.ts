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
  approvals: [
    {
      approval_id: "appr_001",
      gate_key: "DPDP_NOTICE",
      status: "APPROVED",
      approver_name: "External Privacy Counsel",
      document_ref: "COUNSEL-DPDP-2026-01",
      expires_at: null,
    },
  ],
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
  feature_flags: [
    {
      key: { region: "MH-PUNE-KHED", category: "FINANCE", channel: "PWA" },
      enabled: false,
      reason: "RBI finance gate hard-closed",
    },
  ],
  active_legal_holds: [],
};

const MOCK_CREWS = [
  {
    crew_id: "crew_khed_01",
    crew_name: "Khed Verified Harvest Crew A",
    region: "MH-PUNE-KHED",
    capacity: 6,
    wage_paise: 65000,
    statutory_min_wage_paise: 55000,
    labour_terms_version: "COUNSEL-LAB-2026-01",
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
  options: { empty?: boolean; delayMs?: number } = {}
) {
  const { empty = false, delayMs = 0 } = options;

  await page.route("**/api/v1/**", async (route) => {
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const path = url.pathname;

    if (method === "GET" && path === "/api/v1/ops/compliance") {
      return route.fulfill({
        json: empty
          ? {
              ...MOCK_COMPLIANCE,
              approvals: [],
              partners: [],
              feature_flags: [],
            }
          : MOCK_COMPLIANCE,
      });
    }
    if (method === "GET" && path === "/api/v1/labour/crews") {
      return route.fulfill({ json: empty ? [] : MOCK_CREWS });
    }
    if (method === "GET" && path === "/api/v1/consents") {
      return route.fulfill({ json: [] });
    }
    if (method === "GET" && path === "/api/v1/finance/checklist") {
      return route.fulfill({
        json: empty
          ? {
              ...MOCK_CHECKLIST,
              educational_checklist: [],
              borrower_rights_notices: [],
            }
          : MOCK_CHECKLIST,
      });
    }
    if (method === "GET" && path === "/api/v1/ops/audit") {
      return route.fulfill({ json: [] });
    }
    if (method === "POST" && path === "/api/v1/finance/referrals") {
      return route.fulfill({
        status: 403,
        json: { detail: "FIN-04 outbound lender referral blocked: NO_OUTBOUND_REFERRAL." },
      });
    }

    return route.fulfill({ json: { status: "OK" } });
  });
}

test.describe("Compact mobile header, scrollable ARIA tab strip, and async states", () => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(`zero horizontal overflow and above-the-fold booking card at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await mockComplianceApi(page);
      await setSessionCookie(page, "FARMER");
    await page.goto("/home");

      await expect(
        page.getByRole("heading", { name: "Khed Verified Harvest Crew A" })
      ).toBeVisible();

      // Header + tab strip height <= 160px and primary booking card starts at <= 160px
      const metrics = await page.evaluate(() => {
        const topbar = document.querySelector(".topbar");
        const tabs = document.querySelector(".route-nav");
        const firstCard = document.querySelector(".card");
        const toggle = document.querySelector("#pilot-details-toggle");
        return {
          topbarHeight: topbar?.getBoundingClientRect().height ?? 999,
          tabsHeight: tabs?.getBoundingClientRect().height ?? 999,
          firstCardTop: firstCard?.getBoundingClientRect().top ?? 999,
          toggleHeight: toggle?.getBoundingClientRect().height ?? 0,
        };
      });

      expect(metrics.topbarHeight + metrics.tabsHeight).toBeLessThanOrEqual(160);
      expect(metrics.firstCardTop).toBeLessThanOrEqual(160);
      expect(metrics.toggleHeight).toBeGreaterThanOrEqual(48);

      // Pilot details disclosure starts collapsed and expands session controls
      const detailsToggle = page.locator("#pilot-details-toggle");
      const detailsPanel = page.locator("#pilot-details-panel");
      await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
      await expect(detailsPanel).toBeHidden();

      await detailsToggle.click();
      await expect(detailsToggle).toHaveAttribute("aria-expanded", "true");
      await expect(detailsPanel).toBeVisible();
      await expect(detailsPanel.getByTestId("farmer-session-badge")).toBeVisible();
      await expect(detailsPanel.getByRole("button", { name: "Sign out" })).toBeVisible();
      await expect(detailsPanel).not.toContainText("pilot.khed-fpo.internal");
      await detailsToggle.click();
      await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
      await expect(detailsPanel).toBeHidden();

      // Check zero horizontal overflow across all farmer routes
      const tabs = page.locator(".route-nav a");
      const tabCount = await tabs.count();
      expect(tabCount).toBe(3);

      for (let i = 0; i < tabCount; i++) {
        await tabs.nth(i).click();
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(overflow.scrollWidth).toBe(overflow.innerWidth);

        // Every tab button maintains >= 48px touch target height
        const tabBox = await tabs.nth(i).boundingBox();
        expect(tabBox?.height ?? 0).toBeGreaterThanOrEqual(48);
      }
    });
  }

  test("Keyboard navigation and feedback reset between routes", async ({ page }) => {
    await mockComplianceApi(page);
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");
    const links = page.locator(".route-nav a");
    await expect(links.first()).toHaveAttribute("aria-current", "page");
    await links.first().focus();
    for (const [key, index] of [["ArrowRight", 1], ["End", 2], ["ArrowLeft", 1], ["Home", 0]] as const) {
      await page.keyboard.press(key);
      await expect(links.nth(index)).toBeFocused();
    }
    expect(await links.first().evaluate(el => parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(2);
    await links.nth(1).click();
    await page.getByRole("button", { name: "Check Online Loan Availability" }).click();
    const alert = page.locator('[role="alert"][aria-atomic="true"]');
    await expect(alert).not.toHaveText("");
    await links.nth(0).click();
    await expect(links.nth(0)).toHaveAttribute("aria-current", "page");
    await expect(alert).toHaveText("");
  });

  test("renders loading skeletons during pending fetches and plain-language empty states when lists are empty", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockComplianceApi(page, { empty: true, delayMs: 600 });
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");

    // Loading skeleton shown for crews before response arrives
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();

    // After empty response settles, plain-language empty state with retry appears
    await expect(
      page.getByText("No farm crews are available right now.")
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Try again" })
    ).toBeVisible();

    // Finance empty states
    await page.goto("/finance");
    await expect(
      page.getByText("No educational eligibility checklist items are loaded yet.")
    ).toBeVisible();
    await expect(
      page.getByText("No borrower rights notices are loaded yet.")
    ).toBeVisible();

    // Ops empty states
    await setSessionCookie(page, "OPS");
    await page.goto("/ops/compliance");
    await expect(
      page.getByText("No region or channel feature flags are loaded.")
    ).toBeVisible();
    await expect(
      page.getByText("No counsel signoff records are available.")
    ).toBeVisible();
    await expect(
      page.getByText("No vendor or partner DPAs are registered.")
    ).toBeVisible();
    await expect(
      page.getByText("No compliance audit events recorded yet.")
    ).toBeVisible();
  });
});
