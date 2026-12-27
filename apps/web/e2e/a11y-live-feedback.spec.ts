import { createHmac } from "node:crypto";
import { expect, Page, test } from "@playwright/test";

const SESSION_COOKIE_NAME = "khetraah_session";
const DEV_SESSION_SECRET =
  process.env.SESSION_SIGNING_SECRET ??
  "khetraah-pilot-dev-session-secret-change-me";

function createSignedSessionCookie(role: "FARMER" | "OPS") {
  const payload =
    role === "FARMER"
      ? {
          actor_id: "farmer_pilot_001",
          display_name: "Ramesh Patil",
          location: "Khed",
          role: "FARMER",
          exp: Math.floor(Date.now() / 1000) + 3600,
        }
      : {
          actor_id: "ops_dpo_khed",
          display_name: "Anita Kulkarni (DPO)",
          location: "Khed FPO Ops",
          role: "OPS",
          exp: Math.floor(Date.now() / 1000) + 3600,
        };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sigB64 = createHmac("sha256", DEV_SESSION_SECRET)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

async function setSessionCookie(page: Page, role: "FARMER" | "OPS") {
  const baseURL = new URL(
    process.env.PLAYWRIGHT_BASE_URL ??
      `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? 3100}`
  );
  await page.context().addCookies([
    {
      name: SESSION_COOKIE_NAME,
      value: createSignedSessionCookie(role),
      domain: baseURL.hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

const MOCK_RETENTION = {
  policy_version: 1,
  raw_media_days: 30,
  unverified_drafts_days: 30,
  transcripts_days: 180,
  ai_checkpoint_ttl_hours: 24,
  audit_and_financial_days: 2555,
  updated_by: "ops_dpo_khed",
  reason: "Initial DPDP schedule",
};

const MOCK_COMPLIANCE = {
  tenant: {
    tenant_brand_name: "Khed FPO Pilot Desk",
    allowed_domain: "pilot.khed-fpo.internal",
    invite_only: true,
    public_store_listing_enabled: false,
    trademark_clearance_approved: false,
    pilot_disclaimer: "Invite-only pilot",
  },
  retention_policy: MOCK_RETENTION,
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

const MOCK_AUDIT = [
  {
    event_id: "evt_001",
    occurred_at: "2026-12-26T09:00:00Z",
    actor_id: "ops_dpo_khed",
    action: "ops.retention_policy_updated",
    resource_type: "DPDP_RETENTION",
    resource_id: "v2",
    outcome: "UPDATED",
    reason: "Updated DPDP retention schedule via Ops console",
  },
];

async function mockComplianceApi(
  page: Page,
  options: { recordedPaths?: string[] } = {}
) {
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const path = url.pathname;
    options.recordedPaths?.push(`${method} ${path}`);

    if (method === "GET" && path === "/api/v1/ops/compliance") {
      return route.fulfill({ json: MOCK_COMPLIANCE });
    }
    if (method === "GET" && path === "/api/v1/privacy/retention-policy") {
      return route.fulfill({ json: MOCK_RETENTION });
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
      return route.fulfill({ json: MOCK_AUDIT });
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
          status: "DISPATCHED",
          workers_allocated: 4,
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
          outbound_referral_sent: false,
          funds_handled_by_platform: false,
        },
      });
    }
    if (method === "POST" && path === "/api/v1/finance/referrals") {
      return route.fulfill({
        status: 403,
        json: {
          code: "NO_OUTBOUND_REFERRAL",
          detail:
            "FIN-04 outbound lender referral blocked: NO_OUTBOUND_REFERRAL.",
        },
      });
    }
    if (method === "POST" && path.endsWith("/withdraw")) {
      return route.fulfill({
        json: {
          consent: { consent_id: "consent_001", recipient: "Khed Verified Harvest Crew A" },
          future_sharing_blocked: true,
          external_erasure_promised: false,
          active_legal_holds: [],
        },
      });
    }
    if (method === "POST" && path === "/api/v1/privacy/deletions") {
      return route.fulfill({
        json: {
          rights_case_id: "del_001",
          purged_object_storage_ids: ["media_voice_001"],
          purged_search_index_ids: [],
          purged_cache_ids: [],
          preserved_under_legal_hold_ids: [],
          external_erasure_promised: false,
        },
      });
    }
    if (method === "POST" && path === "/api/v1/privacy/export") {
      return route.fulfill({
        json: {
          export_id: "exp_001",
          subject_id: "farmer_pilot_001",
          consents: MOCK_CONSENTS,
          artifacts: [],
          active_legal_holds: [],
          retention_policy: MOCK_RETENTION,
        },
      });
    }
    if (method === "PUT" && path === "/api/v1/ops/retention-policy") {
      return route.fulfill({ json: { ...MOCK_RETENTION, policy_version: 2 } });
    }
    if (
      method === "POST" &&
      path.includes("/ops/partners/") &&
      path.endsWith("/revoke")
    ) {
      return route.fulfill({ json: { status: "REVOKED" } });
    }
    if (method === "POST" && path === "/api/v1/ops/legal-holds") {
      return route.fulfill({ json: { hold_id: "hold_001", active: true } });
    }

    return route.fulfill({
      status: 404,
      json: { detail: "Unhandled mock route" },
    });
  });
}

test.describe("Role-gated route groups, session isolation, and live feedback", () => {
  test("redirects anonymous visitors from / and /ops/compliance to /start without rendering ops controls", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/start/);
    await expect(
      page.getByRole("heading", { name: "Sign in with Pilot Invite Code" })
    ).toBeVisible();

    await page.goto("/ops/compliance");
    await expect(page).toHaveURL(/\/start/);
    await expect(page.getByText("Revoke Partner Immediately")).toHaveCount(0);
    await expect(page.getByText("Save Retention Policy")).toHaveCount(0);
  });

  test("farmer session redirects / to /home, isolates farmer UI, blocks /ops/compliance, and never fetches ops endpoints", async ({
    page,
  }) => {
    const recordedPaths: string[] = [];
    await mockComplianceApi(page, { recordedPaths });
    await setSessionCookie(page, "FARMER");

    await page.goto("/");
    await expect(page).toHaveURL(/\/home$/);

    // Header matches Stitch mockup: farmer desk title, farmer identity badge, sign out button
    await expect(
      page.getByRole("heading", { level: 1, name: "Khed FPO Farmer Desk" })
    ).toBeVisible();
    await expect(page.getByTestId("farmer-session-badge")).toHaveText(
      "Ramesh Patil · Khed"
    );
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

    // Zero internal metadata, trademark text, or finance gate pills in farmer header
    await expect(page.getByText("pilot.khed-fpo.internal")).toHaveCount(0);
    await expect(page.getByText(/Trademark Clearance/i)).toHaveCount(0);
    await expect(page.getByText("NO_OUTBOUND_REFERRAL")).toHaveCount(0);

    // Navigation lists only the 3 farmer sections
    const navLinks = page.locator('nav[aria-label="Farmer Desk Sections"] a');
    await expect(navLinks).toHaveCount(3);
    await expect(navLinks.nth(0)).toHaveText("Farm Work");
    await expect(navLinks.nth(1)).toHaveText("Storage & Finance");
    await expect(navLinks.nth(2)).toHaveText("Privacy & Data");

    // Farmer navigating directly to /ops/compliance is redirected to /start with access-denied message
    await page.goto("/ops/compliance");
    await expect(page).toHaveURL(/\/start\?reason=ops_required/);
    await expect(
      page.getByText(/Operations authorization is required/i)
    ).toBeVisible();
    await expect(page.getByText("Revoke Partner Immediately")).toHaveCount(0);

    // Farmer routes must never fetch /api/v1/ops/*
    expect(
      recordedPaths.some((p) => p.includes("/api/v1/ops/"))
    ).toBe(false);
  });

  test("Farmer /home: binds aria-invalid and aria-describedby on unchecked consents, re-announces repeats, and books crew", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");

    const alertRegion = page.locator(
      '[role="alert"][aria-live="assertive"][aria-atomic="true"]'
    );
    const statusRegion = page.locator(
      '[role="status"][aria-live="polite"][aria-atomic="true"]'
    );
    const dpdpCheckbox = page.locator("#dpdp-ack-checkbox");
    const labourCheckbox = page.locator("#labour-ack-checkbox");
    const bookBtn = page.getByRole("button", {
      name: "Grant Consent & Book Crew",
    });

    await expect(statusRegion).toHaveCount(1);
    await expect(alertRegion).toHaveCount(1);
    await expect(dpdpCheckbox).not.toBeChecked();
    await expect(labourCheckbox).not.toBeChecked();

    await labourCheckbox.check();
    await bookBtn.focus();
    await bookBtn.click();

    await expect(alertRegion).toContainText(
      "Please review and acknowledge both the DPDP privacy notice and Mazdoor labour terms before booking."
    );
    await expect(bookBtn).toBeFocused();
    const firstAnnouncementId = await alertRegion.getAttribute(
      "data-announcement-id"
    );
    expect(Number(firstAnnouncementId)).toBeGreaterThan(0);

    await expect(dpdpCheckbox).toHaveAttribute("aria-invalid", "true");
    await expect(dpdpCheckbox).toHaveAttribute(
      "aria-describedby",
      "dpdp-ack-checkbox-error"
    );
    await expect(page.locator("#dpdp-ack-checkbox-error")).toBeVisible();

    await bookBtn.click();
    const secondAnnouncementId = await alertRegion.getAttribute(
      "data-announcement-id"
    );
    expect(Number(secondAnnouncementId)).toBeGreaterThan(
      Number(firstAnnouncementId)
    );

    await dpdpCheckbox.check();
    await expect(dpdpCheckbox).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#dpdp-ack-checkbox-error")).toHaveCount(0);

    await bookBtn.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm & Book Crew" })
      .click();
    await expect(statusRegion).toContainText(
      "Crew booking dispatched under verified labour & DPDP controls."
    );

    await page
      .getByRole("button", { name: "Submit Protected Grievance" })
      .click();
    await expect(statusRegion).toContainText(
      "Non-retaliatory grievance logged with anti-retaliation shield."
    );
  });

  test("Farmer /finance and /privacy work end-to-end without QA buttons or ops calls", async ({
    page,
  }) => {
    const recordedPaths: string[] = [];
    await mockComplianceApi(page, { recordedPaths });
    await setSessionCookie(page, "FARMER");

    // Finance page
    await page.goto("/finance");
    const statusRegion = page.locator(
      '[role="status"][aria-live="polite"][aria-atomic="true"]'
    );
    await expect(
      page.getByRole("button", { name: "Verify FIN-04 Live Referral Blocked" })
    ).toHaveCount(0);

    await page
      .getByRole("button", { name: "Calculate Hypothetical Estimate" })
      .click();
    await expect(statusRegion).toContainText(
      "Hypothetical finance estimate calculated for WHEAT (educational illustration only)."
    );

    await page
      .getByRole("button", { name: "Generate NOT_SUBMITTED Handoff Receipt" })
      .click();
    await expect(statusRegion).toContainText(
      "Manual handoff receipt generated (NOT_SUBMITTED — zero outbound referral)."
    );

    // Privacy page
    await page.goto("/privacy");
    await expect(page.getByText("farmer_pilot_001")).toHaveCount(0);

    await page.getByRole("button", { name: "Export My Data" }).click();
    await expect(statusRegion).toContainText(
      "Personal data export generated and displayed in the rights execution output."
    );

    await page
      .getByRole("button", { name: "Withdraw Consent Immediately" })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Withdraw Consent" })
      .click();
    await expect(statusRegion).toContainText(
      "Consent withdrawn — future partner sharing immediately blocked."
    );

    await page
      .getByRole("button", {
        name: "Request Deletion (Purge Eligible Media & Drafts)",
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm Deletion" })
      .click();
    await expect(statusRegion).toContainText(
      "Deletion propagated across object storage, search index, and cache."
    );

    expect(
      recordedPaths.some((p) => p.includes("/api/v1/ops/"))
    ).toBe(false);
  });

  test("Ops session can manage compliance controls on /ops/compliance and view /ops/audit", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await setSessionCookie(page, "OPS");

    await page.goto("/ops/compliance");
    const statusRegion = page.locator(
      '[role="status"][aria-live="polite"][aria-atomic="true"]'
    );
    const alertRegion = page.locator(
      '[role="alert"][aria-live="assertive"][aria-atomic="true"]'
    );

    await expect(page.getByTestId("ops-session-badge")).toContainText(
      "Anita Kulkarni (DPO)"
    );

    await page.getByRole("button", { name: "Save Retention Policy" }).click();
    await expect(statusRegion).toContainText(
      "DPDP retention schedule updated at runtime without code redeployment."
    );

    await page
      .getByRole("button", { name: "Place Dispute Legal Hold" })
      .click();
    await expect(statusRegion).toContainText(
      "Legal hold placed on dispute_case_001 for farmer_pilot_001."
    );

    await page
      .getByRole("button", { name: "Revoke Partner Immediately" })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Revoke Partner" })
      .click();
    await expect(statusRegion).toContainText(
      "Partner 'sarvam_ai' revoked immediately."
    );

    await page
      .getByRole("button", { name: "Verify FIN-04 Live Referral Blocked" })
      .click();
    await expect(alertRegion).toContainText(
      "FIN-04 outbound lender referral blocked: NO_OUTBOUND_REFERRAL."
    );

    // Navigate to Audit Log page
    await page.getByRole("link", { name: "Audit Log" }).click();
    await expect(page).toHaveURL(/\/ops\/audit$/);
    await expect(
      page.getByText("ops.retention_policy_updated")
    ).toBeVisible();
    await expect(page.getByText("ops_dpo_khed")).toBeVisible();
  });
});
