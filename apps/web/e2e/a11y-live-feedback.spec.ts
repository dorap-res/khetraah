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
    region: "Khed, Pune",
    capacity: 6,
    wage_paise: 50000,
    statutory_min_wage_paise: 45000,
    labour_terms_version: "COUNSEL-LAB-2026-01",
  },
];

const MOCK_CONSENTS = [
  {
    consent_id: "consent_001",
    subject_id: "farmer_pilot_001",
    purpose: "LABOUR_BOOKING",
    recipient: "Khed Verified Harvest Crew A",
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
        json: {
          dispatch_id: "disp_001",
          status: "AWAITING_PROVIDER_ACCEPTANCE",
          workers_allocated: 4,
          wage_paise_per_worker: 50000,
          total_wage_paise: 200000,
        },
      });
    }
    if (method === "POST" && path === "/api/v1/labour/grievances") {
      return route.fulfill({
        json: {
          grievance_id: "grv_001",
          status: "OPEN_ANTI_RETALIATION",
          anti_retaliation_protected: true,
          summary: "Requesting safety shade and wage receipt verification",
        },
      });
    }
    if (method === "POST" && path === "/api/v1/finance/hypothetical-estimate") {
      return route.fulfill({
        json: {
          commodity: "WHEAT",
          declared_value_paise: 5000000,
          indicative_principal_paise: 3250000,
          indicative_interest_paise: 152260,
          indicative_total_repayable_paise: 3402260,
          tenure_days: 180,
          is_live_offer: false,
        },
      });
    }
    if (method === "POST" && path === "/api/v1/finance/manual-handoff") {
      return route.fulfill({
        json: {
          handoff_id: "mh_001",
          submission_status: "NOT_SUBMITTED",
          commodity: "WHEAT",
          warehouse_receipt_ref: "WDRA-MH-2026-001",
          outbound_referral_sent: false,
        },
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
        json: {
          consent: {
            consent_id: "consent_001",
            recipient: "Khed Verified Harvest Crew A",
            status: "WITHDRAWN",
          },
          future_sharing_blocked: true,
          active_legal_holds: [],
        },
      });
    }
    if (method === "POST" && path === "/api/v1/privacy/deletions") {
      return route.fulfill({
        json: {
          rights_case_id: "del_001",
          purged_object_storage_ids: ["media_1"],
          purged_search_index_ids: ["idx_1"],
          purged_cache_ids: [],
          preserved_under_legal_hold_ids: [],
        },
      });
    }
    if (method === "POST" && path === "/api/v1/privacy/export") {
      return route.fulfill({
        json: {
          export_id: "exp_001",
          consents: MOCK_CONSENTS,
          artifacts: [{ artifact_id: "a1" }, { artifact_id: "a2" }],
          active_legal_holds: [],
        },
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

test.describe("Live feedback announcer and farmer presenter regions", () => {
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

    // Tab 2 static banners must not have live-region attributes
    await page.getByRole("tab", { name: /2\. Storage & Finance/ }).click();
    const fallbackBanner = page.locator(".banner-danger", {
      hasText: "Online loans are not active yet:",
    });
    const estimateBanner = page.locator(".banner-warning", {
      hasText: "Estimate only:",
    });
    await expect(fallbackBanner).toBeVisible();
    await expect(fallbackBanner).not.toHaveAttribute("role", /.+/);
    await expect(fallbackBanner).not.toHaveAttribute("aria-live", /.+/);
    await expect(estimateBanner).toBeVisible();
    await expect(estimateBanner).not.toHaveAttribute("role", /.+/);
    await expect(estimateBanner).not.toHaveAttribute("aria-live", /.+/);
  });

  test("Tab 1: disables booking until both consents are checked and renders plain booking receipt", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await page.goto("/");

    const statusRegion = page.locator('[role="status"][aria-live="polite"][aria-atomic="true"]');
    const dpdpCheckbox = page.locator("#dpdp-ack-checkbox");
    const labourCheckbox = page.locator("#labour-ack-checkbox");
    const bookBtn = page.getByRole("button", { name: /Confirm & Book Crew/ });

    await expect(dpdpCheckbox).not.toBeChecked();
    await expect(labourCheckbox).not.toBeChecked();
    await expect(bookBtn).toBeDisabled();

    await dpdpCheckbox.check();
    await expect(bookBtn).toBeDisabled();

    await labourCheckbox.check();
    await expect(bookBtn).toBeEnabled();

    await bookBtn.click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm & Book Crew" }).click();
    await expect(statusRegion).toContainText(
      "Booking request sent to Khed Verified Harvest Crew A. Waiting for crew confirmation."
    );
    const bookingRegion = page.locator('[role="region"][aria-labelledby="booking-result-heading"]');
    await expect(bookingRegion).toBeVisible();
    await expect(bookingRegion).toContainText("₹2,000");
    await expect(bookingRegion.locator("pre")).toHaveCount(0);

    await page.getByRole("button", { name: "Submit Issue" }).click();
    await expect(statusRegion).toContainText(
      "Your issue report has been saved with full protection."
    );
  });

  test("Tabs 2, 3, and 4: announce status outcomes, render zero <pre> on farmer tabs, and keep JSON in Ops", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await page.goto("/");

    const statusRegion = page.locator('[role="status"][aria-live="polite"][aria-atomic="true"]');
    const alertRegion = page.locator('[role="alert"][aria-live="assertive"][aria-atomic="true"]');

    // Tab 2: Finance
    await page.getByRole("tab", { name: /2\. Storage & Finance/ }).click();
    await page.getByRole("button", { name: "Calculate Credit Estimate" }).click();
    await expect(statusRegion).toContainText(
      "Credit estimate ready for WHEAT. This is an estimate only."
    );
    const financeRegion = page.locator('[role="region"][aria-labelledby="finance-output-heading"]');
    await expect(financeRegion).toBeVisible();
    await expect(financeRegion).toContainText("₹32,500");
    await expect(page.locator("pre")).toHaveCount(0);

    await page.getByRole("button", { name: "Save Branch Visit Checklist" }).click();
    await expect(statusRegion).toContainText(
      "Branch visit checklist saved. Nothing was sent to any lender."
    );
    await expect(page.locator("pre")).toHaveCount(0);

    const checkLoanBtn = page.getByRole("button", { name: "Check Online Loan Availability" });
    await checkLoanBtn.focus();
    await checkLoanBtn.click();
    await expect(alertRegion).toContainText(
      "Online loan referrals are closed right now. Visit your local bank branch directly."
    );
    await expect(checkLoanBtn).toBeFocused();
    await expect(page.locator("pre")).toHaveCount(0);

    // Tab 3: Privacy & Data
    await page.getByRole("tab", { name: /3\. Privacy & Data/ }).click();
    const privacyRegion = page.locator('[role="region"][aria-labelledby="privacy-output-heading"]');
    await expect(privacyRegion).toBeVisible();
    await expect(privacyRegion).toContainText("No request yet");

    await page.getByRole("button", { name: "Download My Data Summary" }).click();
    await expect(statusRegion).toContainText("Your data summary is ready below.");
    await expect(page.locator("pre")).toHaveCount(0);

    await page.getByRole("button", { name: /Stop Sharing/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Stop Sharing" }).click();
    await expect(statusRegion).toContainText(
      "Sharing stopped. Future data sharing with this crew is blocked."
    );
    await expect(page.locator("pre")).toHaveCount(0);

    await page.getByRole("button", { name: "Request Data Deletion" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete My Data" }).click();
    await expect(statusRegion).toContainText(
      "Your deletion request is complete. Eligible items were removed."
    );
    await expect(page.locator("pre")).toHaveCount(0);

    // Tab 4: Ops Desk (raw JSON inspection allowed here only)
    await page.getByRole("tab", { name: /4\. Ops Desk/ }).click();
    await page.getByRole("button", { name: "Save Retention Policy" }).click();
    await expect(statusRegion).toContainText(
      "DPDP retention schedule updated at runtime without code redeployment."
    );

    await page.getByRole("button", { name: "Place Dispute Legal Hold" }).click();
    await expect(statusRegion).toContainText(
      "Legal hold placed on dispute_case_001 for farmer_pilot_001."
    );

    await page.getByRole("button", { name: /Revoke Partner Immediately/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Revoke Partner" }).click();
    await expect(statusRegion).toContainText("Partner 'sarvam_ai' revoked immediately.");
  });
});
