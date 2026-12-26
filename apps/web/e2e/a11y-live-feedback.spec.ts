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

async function mockComplianceApi(page: Page) {
  await page.route("**/api/v1/**", async (route) => {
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
      return route.fulfill({ json: MOCK_CONSENTS });
    }
    if (method === "GET" && path === "/api/v1/finance/checklist") {
      return route.fulfill({ json: MOCK_CHECKLIST });
    }
    if (method === "GET" && path === "/api/v1/ops/audit") {
      return route.fulfill({ json: [] });
    }
    if (method === "POST" && path === "/api/v1/consents") {
      return route.fulfill({
        json: { consent_id: "consent_new_001", status: "ACTIVE" },
      });
    }
    if (method === "POST" && path === "/api/v1/labour/dispatch") {
      return route.fulfill({
        json: { dispatch_id: "disp_001", status: "DISPATCHED" },
      });
    }
    if (method === "POST" && path === "/api/v1/labour/grievances") {
      return route.fulfill({
        json: { grievance_id: "grv_001", shield: "ANTI_RETALIATION_ACTIVE" },
      });
    }
    if (method === "POST" && path === "/api/v1/finance/hypothetical-estimate") {
      return route.fulfill({
        json: { indicative_loan_paise: 3250000, hypothetical_only: true },
      });
    }
    if (method === "POST" && path === "/api/v1/finance/manual-handoff") {
      return route.fulfill({
        json: { receipt_id: "mh_001", status: "NOT_SUBMITTED" },
      });
    }
    if (method === "POST" && path === "/api/v1/finance/referrals") {
      return route.fulfill({
        status: 403,
        json: { detail: "FIN-04 outbound lender referral blocked: NO_OUTBOUND_REFERRAL." },
      });
    }
    if (method === "POST" && path.endsWith("/withdraw")) {
      return route.fulfill({
        json: { consent_id: "consent_001", status: "WITHDRAWN" },
      });
    }
    if (method === "POST" && path === "/api/v1/privacy/deletions") {
      return route.fulfill({
        json: { deletion_id: "del_001", propagated: true },
      });
    }
    if (method === "POST" && path === "/api/v1/privacy/export") {
      return route.fulfill({
        json: { export_id: "exp_001", records: 3 },
      });
    }
    if (method === "PUT" && path === "/api/v1/ops/retention-policy") {
      return route.fulfill({ json: { status: "UPDATED" } });
    }
    if (method === "POST" && path.includes("/ops/partners/") && path.endsWith("/revoke")) {
      return route.fulfill({ json: { status: "REVOKED" } });
    }
    if (method === "POST" && path === "/api/v1/ops/legal-holds") {
      return route.fulfill({ json: { hold_id: "hold_001", active: true } });
    }

    return route.fulfill({ status: 404, json: { detail: "Unhandled mock route" } });
  });
}

test.describe("Live feedback announcer and field-level error binding", () => {
  test("mounts persistent live regions on initial render and keeps static banners non-live", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await page.goto("/");

    const statusRegion = page.locator('[role="status"][aria-live="polite"][aria-atomic="true"]');
    const alertRegion = page.locator('[role="alert"][aria-live="assertive"][aria-atomic="true"]');

    await expect(statusRegion).toHaveCount(1);
    await expect(alertRegion).toHaveCount(1);
    await expect(statusRegion).toHaveText("");
    await expect(alertRegion).toHaveText("");

    // Tab 1 static banner must not have live-region attributes
    const tab1StaticBanner = page.locator(".banner-ok", { hasText: "Active Pilot Signoffs:" });
    await expect(tab1StaticBanner).toBeVisible();
    await expect(tab1StaticBanner).not.toHaveAttribute("role", /.+/);
    await expect(tab1StaticBanner).not.toHaveAttribute("aria-live", /.+/);

    // Tab 2 static banners must not have live-region attributes
    await page.getByRole("tab", { name: /2\. Storage & Finance/ }).click();
    const rbiBanner = page.locator(".banner-danger", {
      hasText: "RBI Finance Gate Hard-Closed",
    });
    const hypotheticalBanner = page.locator(".banner-warning", {
      hasText: "Hypothetical Only:",
    });
    await expect(rbiBanner).toBeVisible();
    await expect(rbiBanner).not.toHaveAttribute("role", /.+/);
    await expect(rbiBanner).not.toHaveAttribute("aria-live", /.+/);
    await expect(hypotheticalBanner).toBeVisible();
    await expect(hypotheticalBanner).not.toHaveAttribute("role", /.+/);
    await expect(hypotheticalBanner).not.toHaveAttribute("aria-live", /.+/);
  });

  test("Tab 1: binds aria-invalid and aria-describedby on unchecked consents, re-announces repeats, and clears on check", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await page.goto("/");

    const alertRegion = page.locator('[role="alert"][aria-live="assertive"][aria-atomic="true"]');
    const statusRegion = page.locator('[role="status"][aria-live="polite"][aria-atomic="true"]');
    const dpdpCheckbox = page.locator("#dpdp-ack-checkbox");
    const labourCheckbox = page.locator("#labour-ack-checkbox");
    const bookBtn = page.getByRole("button", { name: "Grant Consent & Book Crew" });

    await expect(dpdpCheckbox).not.toBeChecked();
    await expect(labourCheckbox).not.toBeChecked();
    await labourCheckbox.check();
    await bookBtn.focus();
    await bookBtn.click();

    // Alert announces without moving focus
    await expect(alertRegion).toContainText(
      "Please review and acknowledge both the DPDP privacy notice and Mazdoor labour terms before booking."
    );
    await expect(bookBtn).toBeFocused();
    const firstAnnouncementId = await alertRegion.getAttribute("data-announcement-id");
    expect(Number(firstAnnouncementId)).toBeGreaterThan(0);

    // DPDP checkbox has aria-invalid and aria-describedby linked to visible inline error
    await expect(dpdpCheckbox).toHaveAttribute("aria-invalid", "true");
    await expect(dpdpCheckbox).toHaveAttribute("aria-describedby", "dpdp-ack-checkbox-error");
    await expect(page.locator("#dpdp-ack-checkbox-error")).toBeVisible();
    await expect(labourCheckbox).not.toHaveAttribute("aria-invalid", "true");

    // Clicking a second time with same unchecked box increments announcement counter and re-renders text
    await bookBtn.click();
    await expect(alertRegion).toContainText(
      "Please review and acknowledge both the DPDP privacy notice and Mazdoor labour terms before booking."
    );
    const secondAnnouncementId = await alertRegion.getAttribute("data-announcement-id");
    expect(Number(secondAnnouncementId)).toBeGreaterThan(Number(firstAnnouncementId));
    await expect(bookBtn).toBeFocused();

    // Re-checking DPDP clears aria-invalid, aria-describedby, and inline error
    await dpdpCheckbox.check();
    await expect(dpdpCheckbox).not.toHaveAttribute("aria-invalid", "true");
    await expect(dpdpCheckbox).not.toHaveAttribute("aria-describedby", /.+/);
    await expect(page.locator("#dpdp-ack-checkbox-error")).toHaveCount(0);

    // Unchecking Mazdoor checkbox binds its field error and clears when checked
    await labourCheckbox.uncheck();
    await bookBtn.click();
    await expect(labourCheckbox).toHaveAttribute("aria-invalid", "true");
    await expect(labourCheckbox).toHaveAttribute("aria-describedby", "labour-ack-checkbox-error");
    await expect(page.locator("#labour-ack-checkbox-error")).toBeVisible();

    await labourCheckbox.check();
    await expect(labourCheckbox).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#labour-ack-checkbox-error")).toHaveCount(0);

    // Successful booking announces politely and renders semantic region without aria-live on <pre>
    await bookBtn.click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm & Book Crew" }).click();
    await expect(statusRegion).toContainText(
      "Crew booking dispatched under verified labour & DPDP controls."
    );
    const crewCard = page.locator(".card", { hasText: "Book Verified Mazdoor Crew" });
    const grievanceCard = page.locator(".card", {
      hasText: "Non-Retaliatory Worker / Service Grievance",
    });
    const bookingRegion = crewCard.locator('[role="region"][aria-labelledby="booking-result-heading"]');
    await expect(bookingRegion).toBeVisible();
    await expect(bookingRegion.locator("pre.mono")).not.toHaveAttribute("aria-live", /.+/);
    await expect(
      grievanceCard.locator('[role="region"][aria-labelledby="booking-result-heading"]')
    ).toHaveCount(0);

    // Grievance submission announces politely and renders inside the grievance card without clearing booking receipt
    await page.getByRole("button", { name: "Submit Protected Grievance" }).click();
    await expect(statusRegion).toContainText(
      "Non-retaliatory grievance logged with anti-retaliation shield."
    );
    const grievanceRegion = grievanceCard.locator(
      '[role="region"][aria-labelledby="grievance-result-heading"]'
    );
    await expect(grievanceRegion).toBeVisible();
    await expect(grievanceRegion.locator("pre.mono")).not.toHaveAttribute("aria-live", /.+/);
    await expect(bookingRegion).toBeVisible();
  });

  test("preserves >= 4.5:1 hover contrast on button variants and inherits body font on form controls", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await page.goto("/");

    const parseRgb = (color: string): [number, number, number] => {
      const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!match) {
        throw new Error(`Unexpected color format: ${color}`);
      }
      return [Number(match[1]), Number(match[2]), Number(match[3])];
    };

    const relativeLuminance = ([r, g, b]: [number, number, number]): number => {
      const toLinear = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    };

    const contrastRatio = (fg: string, bg: string): number => {
      const l1 = relativeLuminance(parseRgb(fg));
      const l2 = relativeLuminance(parseRgb(bg));
      const lighter = Math.max(l1, l2);
      const darker = Math.min(l1, l2);
      return (lighter + 0.05) / (darker + 0.05);
    };

    // Form controls and buttons inherit body sans-serif font stack
    const fonts = await page.evaluate(() => {
      const bodyFont = getComputedStyle(document.body).fontFamily;
      const numberInputFont = getComputedStyle(document.querySelector("#workersCount")!).fontFamily;
      const textareaFont = getComputedStyle(document.querySelector("#grievanceText")!).fontFamily;
      const secondaryBtnFont = getComputedStyle(
        document.querySelector(".btn-secondary")!
      ).fontFamily;
      const tabBtnFont = getComputedStyle(document.querySelector(".tab-btn")!).fontFamily;
      return { bodyFont, numberInputFont, textareaFont, secondaryBtnFont, tabBtnFont };
    });
    expect(fonts.numberInputFont).toBe(fonts.bodyFont);
    expect(fonts.textareaFont).toBe(fonts.bodyFont);
    expect(fonts.secondaryBtnFont).toBe(fonts.bodyFont);
    expect(fonts.tabBtnFont).toBe(fonts.bodyFont);

    // Secondary button hover keeps soft sage surface with dark ink text >= 4.5:1 contrast
    const grievanceBtn = page.getByRole("button", { name: "Submit Protected Grievance" });
    await grievanceBtn.hover();
    const secondaryHover = await grievanceBtn.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { color: cs.color, bg: cs.backgroundColor };
    });
    expect(contrastRatio(secondaryHover.color, secondaryHover.bg)).toBeGreaterThanOrEqual(4.5);

    // Danger button hover stays dark crimson red with white text >= 4.5:1 contrast
    await page.getByRole("tab", { name: /2\. Storage & Finance/ }).click();
    const dangerBtn = page.getByRole("button", { name: "Verify FIN-04 Live Referral Blocked" });
    await dangerBtn.hover();
    const dangerHover = await dangerBtn.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { color: cs.color, bg: cs.backgroundColor };
    });
    const [r, g, b] = parseRgb(dangerHover.bg);
    expect(r).toBeGreaterThan(g * 2);
    expect(r).toBeGreaterThan(b * 2);
    expect(contrastRatio(dangerHover.color, dangerHover.bg)).toBeGreaterThanOrEqual(4.5);
  });

  test("Tabs 2, 3, and 4: announce status and error outcomes and wrap JSON output panels in non-live regions", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await page.goto("/");

    const statusRegion = page.locator('[role="status"][aria-live="polite"][aria-atomic="true"]');
    const alertRegion = page.locator('[role="alert"][aria-live="assertive"][aria-atomic="true"]');

    // Tab 2: Finance
    await page.getByRole("tab", { name: /2\. Storage & Finance/ }).click();
    await page.getByRole("button", { name: "Calculate Hypothetical Estimate" }).click();
    await expect(statusRegion).toContainText(
      "Hypothetical finance estimate calculated for WHEAT (educational illustration only)."
    );
    const financeRegion = page.locator('[role="region"][aria-labelledby="finance-output-heading"]');
    await expect(financeRegion).toBeVisible();
    await expect(financeRegion.locator("pre.mono")).not.toHaveAttribute("aria-live", /.+/);

    await page.getByRole("button", { name: "Generate NOT_SUBMITTED Handoff Receipt" }).click();
    await expect(statusRegion).toContainText(
      "Manual handoff receipt generated (NOT_SUBMITTED — zero outbound referral)."
    );

    const blockedBtn = page.getByRole("button", { name: "Verify FIN-04 Live Referral Blocked" });
    await blockedBtn.focus();
    await blockedBtn.click();
    await expect(alertRegion).toContainText(
      "FIN-04 outbound lender referral blocked: NO_OUTBOUND_REFERRAL."
    );
    await expect(blockedBtn).toBeFocused();

    // Tab 3: Privacy & Data Rights
    await page.getByRole("tab", { name: /3\. Privacy & Data Rights/ }).click();
    const privacyRegion = page.locator('[role="region"][aria-labelledby="privacy-output-heading"]');
    await expect(privacyRegion).toBeVisible();
    await expect(privacyRegion.getByText("AWAITING ACTION")).toBeVisible();

    await page.getByRole("button", { name: "Export My Data" }).click();
    await expect(statusRegion).toContainText(
      "Personal data export generated and displayed in the rights execution output."
    );

    await expect(privacyRegion.locator("pre.mono")).not.toHaveAttribute("aria-live", /.+/);
    await page.getByRole("button", { name: "Withdraw Consent Immediately" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Withdraw Consent" }).click();
    await expect(statusRegion).toContainText(
      "Consent withdrawn — future partner sharing immediately blocked."
    );

    await page
      .getByRole("button", { name: "Request Deletion (Purge Eligible Media & Drafts)" })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm Deletion" }).click();
    await expect(statusRegion).toContainText(
      "Deletion propagated across object storage, search index, and cache."
    );

    // Tab 4: Ops Compliance Control Plane
    await page.getByRole("tab", { name: /4\. Ops Compliance Control Plane/ }).click();
    await page.getByRole("button", { name: "Save Retention Policy" }).click();
    await expect(statusRegion).toContainText(
      "DPDP retention schedule updated at runtime without code redeployment."
    );

    await page.getByRole("button", { name: "Place Dispute Legal Hold" }).click();
    await expect(statusRegion).toContainText(
      "Legal hold placed on dispute_case_001 for farmer_pilot_001."
    );

    await page.getByRole("button", { name: "Revoke Partner Immediately" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Revoke Partner" }).click();
    await expect(statusRegion).toContainText("Partner 'sarvam_ai' revoked immediately.");
  });
});
