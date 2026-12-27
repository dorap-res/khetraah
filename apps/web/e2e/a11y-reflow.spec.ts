import { expect, Page, test } from "@playwright/test";

const LONG_UNBREAKABLE_TOKEN =
  "audit_ref_2026_khed_fpo_dpdp_compliance_verification_token_00000000000000000000000000000000";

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

const TABS = [
  { key: "labour", name: /1\. Farm Work/ },
  { key: "finance", name: /2\. Storage & Finance/ },
  { key: "privacy", name: /3\. Privacy & Data Rights/ },
  { key: "ops", name: /4\. Ops Compliance Control Plane/ },
] as const;

const VIEWPORTS = [
  { label: "320x640", width: 320, height: 640 },
  { label: "390x844", width: 390, height: 844 },
  { label: "1280x800", width: 1280, height: 800 },
] as const;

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
    if (method === "POST" && path === "/api/v1/finance/hypothetical-estimate") {
      return route.fulfill({
        json: {
          indicative_loan_paise: 3250000,
          hypothetical_only: true,
          trace_token: LONG_UNBREAKABLE_TOKEN,
        },
      });
    }
    if (method === "POST" && path === "/api/v1/privacy/export") {
      return route.fulfill({
        json: {
          export_id: "exp_001",
          records: 3,
          checksum: LONG_UNBREAKABLE_TOKEN,
        },
      });
    }

    return route.fulfill({ status: 404, json: { detail: "Unhandled mock route" } });
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const cardBoxes = Array.from(document.querySelectorAll<HTMLElement>(".grid > .card"))
      .filter((el) => el.offsetParent !== null)
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          top: Math.round(rect.top),
          width: Math.round(rect.width),
        };
      });
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      cardBoxes,
    };
  });

  expect(
    metrics.scrollWidth,
    `${contextLabel}: scrollWidth (${metrics.scrollWidth}) must be <= clientWidth (${metrics.clientWidth})`
  ).toBeLessThanOrEqual(metrics.clientWidth);

  for (const box of metrics.cardBoxes) {
    expect(
      box.right,
      `${contextLabel}: card right edge (${box.right}) must fit within clientWidth (${metrics.clientWidth})`
    ).toBeLessThanOrEqual(metrics.clientWidth);
  }

  return metrics;
}

test.describe("WCAG 2.2 SC 1.4.10 Reflow", () => {
  for (const viewport of VIEWPORTS) {
    test(`reflows cleanly with no horizontal overflow at ${viewport.label} across all four tabs`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await mockComplianceApi(page);
      await page.goto("/");

      for (const tab of TABS) {
        await page.getByRole("tab", { name: tab.name }).click();
        await expect(page.getByRole("tabpanel")).toBeVisible();

        const metrics = await assertNoHorizontalOverflow(page, `${viewport.label} / ${tab.key}`);
        expect(metrics.cardBoxes.length).toBeGreaterThanOrEqual(2);

        if (viewport.width === 320) {
          // Single-column stack: all cards align on the same left edge and stack vertically
          const uniqueLefts = new Set(metrics.cardBoxes.map((b) => b.left));
          expect(uniqueLefts.size).toBe(1);
          expect(metrics.cardBoxes[1].top).toBeGreaterThan(metrics.cardBoxes[0].top);
        }

        if (viewport.width === 1280) {
          // Desktop preserves two-column card flow side by side
          expect(metrics.cardBoxes[0].top).toBe(metrics.cardBoxes[1].top);
          expect(metrics.cardBoxes[1].left).toBeGreaterThan(metrics.cardBoxes[0].right);
        }
      }
    });
  }

  test("contains long unbreakable strings inside .mono blocks without causing page overflow at 320x640", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await mockComplianceApi(page);
    await page.goto("/");

    // Tab 2: trigger finance hypothetical estimate and expand technical audit details (<pre class="mono">)
    await page.getByRole("tab", { name: /2\. Storage & Finance/ }).click();
    await page.getByRole("button", { name: "Calculate Hypothetical Estimate" }).click();
    const financeDetails = page.locator("#finance-output-heading").locator("..").locator("details");
    await financeDetails.locator("summary").click();
    await expect(financeDetails.locator("pre.mono")).toBeVisible();
    await assertNoHorizontalOverflow(page, "320x640 / finance with expanded .mono");

    // Tab 3: trigger privacy export and expand technical audit details (<pre class="mono">)
    await page.getByRole("tab", { name: /3\. Privacy & Data Rights/ }).click();
    await page.getByRole("button", { name: "Export My Data" }).click();
    const privacyDetails = page.locator("#privacy-output-heading").locator("..").locator("details");
    await privacyDetails.locator("summary").click();
    await expect(privacyDetails.locator("pre.mono")).toBeVisible();
    await assertNoHorizontalOverflow(page, "320x640 / privacy with expanded .mono");
  });
});
