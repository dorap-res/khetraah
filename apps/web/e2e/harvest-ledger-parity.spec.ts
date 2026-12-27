import { setSessionCookie } from "./pilot-session";
import { expect, Page, test } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PROTOTYPE_URL = pathToFileURL(
  resolve(__dirname, "../../../KhetRaah_Harvest_Ledger_Prototype.html")
).href;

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
    crew_name: "Khed Verified Harvest Crew A",
    region: "MH-PUNE-KHED",
    capacity: 6,
    wage_paise: 50000,
    statutory_min_wage_paise: 45000,
    labour_terms_version: "COUNSEL-LAB-2026-01",
  },
];

async function mockComplianceApi(page: Page) {
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/ops/compliance") {
      return route.fulfill({ json: MOCK_COMPLIANCE });
    }
    if (path === "/api/v1/labour/crews") {
      return route.fulfill({ json: MOCK_CREWS });
    }
    if (path === "/api/v1/consents") {
      return route.fulfill({ json: [] });
    }
    if (path === "/api/v1/finance/checklist") {
      return route.fulfill({
        json: {
          finance_gate_status: "NO_OUTBOUND_REFERRAL",
          outbound_referral_enabled: false,
          educational_checklist: [],
          borrower_rights_notices: [],
          official_manual_pathway: "Visit local regulated bank branch directly.",
        },
      });
    }
    if (path === "/api/v1/ops/audit") {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: "Unhandled mock route" } });
  });
}

function parseRgb(color: string): [number, number, number] {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) {
    throw new Error(`Unable to parse RGB color: ${color}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(parseRgb(fg));
  const l2 = relativeLuminance(parseRgb(bg));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test.describe("Harvest Ledger token & severity parity", () => {
  test("apps/web applies Harvest Ledger colors, Noto Sans typography, 48px checkboxes, and >= 4.5:1 button contrast", async ({
    page,
  }) => {
    await mockComplianceApi(page);
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");

    // Warm cream canvas (#F6F4EA) and deep field-green primary header (#164C36)
    const bodyStyles = await page.evaluate(() => {
      const style = getComputedStyle(document.body);
      return {
        backgroundColor: style.backgroundColor,
        fontFamily: style.fontFamily,
      };
    });
    expect(bodyStyles.backgroundColor).toBe("rgb(246, 244, 234)");
    expect(bodyStyles.fontFamily).toContain("Noto Sans");
    expect(bodyStyles.fontFamily).toContain("Noto Sans Devanagari");

    const topbarBg = await page.locator(".topbar").evaluate((el) => {
      return getComputedStyle(el).backgroundColor;
    });
    expect(topbarBg).toBe("rgb(22, 76, 54)");

    // Form controls inherit Noto Sans + Noto Sans Devanagari and numeric inputs use tabular-nums
    const inputStyles = await page.locator("#workersCount").evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        fontFamily: style.fontFamily,
        fontVariantNumeric: style.fontVariantNumeric,
      };
    });
    expect(inputStyles.fontFamily).toContain("Noto Sans");
    expect(inputStyles.fontFamily).toContain("Noto Sans Devanagari");
    expect(inputStyles.fontVariantNumeric).toContain("tabular-nums");

    const textareaFont = await page.locator("#grievanceText").evaluate((el) => {
      return getComputedStyle(el).fontFamily;
    });
    expect(textareaFont).toContain("Noto Sans");
    expect(textareaFont).toContain("Noto Sans Devanagari");

    // 48px minimum touch targets on checkboxes
    for (const id of ["#dpdp-ack-checkbox", "#labour-ack-checkbox"]) {
      const box = await page.locator(id).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(48);
      expect(box!.height).toBeGreaterThanOrEqual(48);
    }

    // Secondary button contrast >= 4.5:1 in default and hover states
    const secondaryBtn = page.getByRole("button", { name: "Submit Protected Grievance" });
    const secondaryDefault = await secondaryBtn.evaluate((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, bg: style.backgroundColor };
    });
    expect(contrastRatio(secondaryDefault.color, secondaryDefault.bg)).toBeGreaterThanOrEqual(4.5);

    await secondaryBtn.hover();
    const secondaryHover = await secondaryBtn.evaluate((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, bg: style.backgroundColor };
    });
    expect(contrastRatio(secondaryHover.color, secondaryHover.bg)).toBeGreaterThanOrEqual(4.5);

    // Danger button contrast >= 4.5:1 in default and hover states (Tab 4 Ops -> Revoke Partner)
    await setSessionCookie(page, "OPS");
    await page.goto("/ops/compliance");
    const dangerBtn = page.getByRole("button", { name: /Revoke Partner Immediately/ });
    const dangerDefault = await dangerBtn.evaluate((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, bg: style.backgroundColor };
    });
    expect(contrastRatio(dangerDefault.color, dangerDefault.bg)).toBeGreaterThanOrEqual(4.5);

    await dangerBtn.hover();
    const dangerHover = await dangerBtn.evaluate((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, bg: style.backgroundColor };
    });
    expect(contrastRatio(dangerHover.color, dangerHover.bg)).toBeGreaterThanOrEqual(4.5);
  });

  test("KhetRaah_Harvest_Ledger_Prototype.html enforces explicit severities, severity toasts, and inline SVG icons", async ({
    page,
  }) => {
    await page.goto(PROTOTYPE_URL);

    // Farmer navigation tiles and farm service tiles render inline SVG icons with text labels
    const sideNavButtons = page.locator("#navigation button");
    const sideCount = await sideNavButtons.count();
    expect(sideCount).toBeGreaterThan(0);
    for (let i = 0; i < sideCount; i++) {
      const btn = sideNavButtons.nth(i);
      await expect(btn.locator("svg")).toHaveCount(1);
      expect((await btn.innerText()).trim().length).toBeGreaterThan(0);
    }

    const appNavButtons = page.locator(".appnav button");
    const appNavCount = await appNavButtons.count();
    expect(appNavCount).toBe(4);
    for (let i = 0; i < appNavCount; i++) {
      const btn = appNavButtons.nth(i);
      await expect(btn.locator("svg")).toHaveCount(1);
      expect((await btn.innerText()).trim().length).toBeGreaterThan(0);
    }

    const serviceTiles = page.locator(".service");
    const serviceCount = await serviceTiles.count();
    expect(serviceCount).toBe(5);
    for (let i = 0; i < serviceCount; i++) {
      const tile = serviceTiles.nth(i);
      await expect(tile.locator("svg")).toHaveCount(1);
      expect((await tile.innerText()).trim().length).toBeGreaterThan(0);
    }

    // Trigger validation error toast on Voice screen -> must render red .toast.error (not green)
    await page.locator("#navigation button", { hasText: "Speak / type" }).click();
    await page.getByRole("button", { name: "Review interpreted tasks" }).click();
    const toast = page.locator("#toast");
    await expect(toast).toHaveClass(/toast on error/);
    const errorToastBg = await toast.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(errorToastBg).toBe("rgb(251, 233, 228)");

    // Trigger offline warning toast -> must render amber .toast.warn
    await page.getByRole("button", { name: "Test offline mode" }).click();
    await page.getByRole("button", { name: "Confirm sample orders" }).click();
    await expect(toast).toHaveClass(/toast on warn/);
    const warnToastBg = await toast.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(warnToastBg).toBe("rgb(255, 241, 215)");
    await page.getByRole("button", { name: "Restore connection" }).click();

    // Switch to FPO / Operations desk: KR-1043 (Needs correction) and KR-1044 (Source unavailable) -> amber .tag.warn
    await page.locator('button[data-role="ops"]').click();
    const kr1043Tag = page.locator(".work-card", { hasText: "KR-1043" }).locator(".tag");
    await expect(kr1043Tag).toHaveText("Needs correction");
    await expect(kr1043Tag).toHaveClass(/warn/);

    const kr1044Tag = page.locator(".work-card", { hasText: "KR-1044" }).locator(".tag");
    await expect(kr1044Tag).toHaveText("Source unavailable");
    await expect(kr1044Tag).toHaveClass(/warn/);

    // Preview SEED-04 mismatch on Farmer -> Seed check, then verify red .tag.error in both Farmer and Ops
    await page.locator('button[data-role="farmer"]').click();
    await page.locator("#navigation button", { hasText: "Seed check" }).click();
    await page.getByRole("button", { name: "Preview SEED-04 mismatch warning" }).click();
    const seedMismatchTag = page.locator(".card", { hasText: "Sample seed label" }).locator(".tag");
    await expect(seedMismatchTag).toHaveText("Variety / lot mismatch (SEED-04)");
    await expect(seedMismatchTag).toHaveClass(/error/);

    await page.locator('button[data-role="ops"]').click();
    const opsSeedMismatchTag = page.locator(".work-card", { hasText: "KR-1044" }).locator(".tag");
    await expect(opsSeedMismatchTag).toHaveText("Variety / lot mismatch (SEED-04)");
    await expect(opsSeedMismatchTag).toHaveClass(/error/);
  });
});
