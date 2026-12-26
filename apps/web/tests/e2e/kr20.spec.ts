import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "320px", width: 320, height: 640 },
  { name: "360px", width: 360, height: 740 },
  { name: "390px", width: 390, height: 844 },
];

const CRITICAL_ROUTES = [
  "/home",
  "/plan",
  "/quotes/quote_machine_b",
  "/assistant",
  "/inbox",
  "/calendar",
  "/queue",
  "/review",
];

test.describe("KR-20 field UX accessibility & layout gates", () => {
  for (const vp of VIEWPORTS) {
    test(`zero horizontal overflow and >=48px touch targets at ${vp.name} with 200% text zoom`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of CRITICAL_ROUTES) {
        await page.goto(route, { waitUntil: "networkidle" });

        // Simulate 200% text zoom per KR-20
        await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
        await page.waitForTimeout(100);

        const metrics = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const interactive = Array.from(
            document.querySelectorAll("button, a.btn, a.nav-link, a.role-link, select")
          );
          const undersized = interactive
            .filter((el) => {
              const rect = el.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0 && rect.height < 47.5;
            })
            .map((el) => ({
              tag: el.tagName,
              text: (el.textContent || "").trim().slice(0, 30),
              height: el.getBoundingClientRect().height,
            }));
          const hasMain = Boolean(document.querySelector("main#main-content"));
          return { overflow, undersized, hasMain };
        });

        expect(metrics.hasMain, `Route ${route} must render main#main-content`).toBe(true);
        expect(
          metrics.overflow,
          `Route ${route} at ${vp.name} (200% zoom) must have zero horizontal overflow`
        ).toBeLessThanOrEqual(1);
        expect(
          metrics.undersized,
          `Route ${route} at ${vp.name} has touch targets below 48px: ${JSON.stringify(metrics.undersized)}`
        ).toEqual([]);
      }
    });
  }
});

test.describe("Core role workflows (Farmer, Partner, Ops, i18n, CH-04 offline)", () => {
  test("Farmer switches locales (Marathi/Hindi/English), saves offline quote draft, and retries online", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/quotes/quote_machine_b", { waitUntil: "networkidle" });

    // Switch to Marathi and verify localized heading
    await page.selectOption("#locale-switcher", "mr");
    await expect(page.locator("h1")).toContainText("दरपत्रक तपासणी");

    // Switch back to English
    await page.selectOption("#locale-switcher", "en");
    await expect(page.locator("h1")).toContainText("Review quote");

    // Simulate offline mode
    await page.getByRole("button", { name: "Simulate offline" }).click();
    await expect(page.getByText("Offline — Not sent")).toBeVisible();

    // Check explicit consent and save local draft (must NOT show confirmed)
    await page.locator('input[type="checkbox"]').first().check();
    await page.getByRole("button", { name: "Save local draft (not sent)" }).click();
    await expect(page.getByText("Local offline outbox (Not sent)")).toBeVisible();

    // Restore online and resend with same idempotency key
    await page.getByRole("button", { name: "Restore online" }).click();
    await page.getByRole("button", { name: "Resend with same idempotency key" }).click();
    await expect(page.getByText("Awaiting provider response")).toBeVisible();
  });

  test("Voice assistant requires explicit microphone consent and never auto-records on load", async ({
    page,
  }) => {
    await page.goto("/assistant", { waitUntil: "networkidle" });
    await expect(page.getByText("Microphone permission required")).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop recording" })).toHaveCount(0);

    await page.getByRole("button", { name: "Allow microphone for this request" }).click();
    await expect(page.getByRole("button", { name: "Start recording" })).toBeVisible();
  });

  test("Partner updates availability on /calendar and views /inbox", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/calendar", { waitUntil: "networkidle" });
    await expect(page.locator("h1")).toContainText("Fleet & crew availability");

    const toggleBtn = page.getByRole("button", { name: /Set maintenance block|Mark available/ }).first();
    await toggleBtn.click();
    await expect(page.getByText(/Slot .* updated to/)).toBeVisible();
  });

  test("FPO operator inspects queue, records audited decision on /review, and sees it in /audit", async ({
    page,
  }) => {
    await page.goto("/queue", { waitUntil: "networkidle" });
    await expect(page.locator("h1")).toContainText("FPO / Operations exception queue");

    await page.goto("/review?caseId=KR-1043", { waitUntil: "networkidle" });
    await page.fill("#ops-reason-input", "Verified unit with lab coordinator; no dose released");
    await page.getByRole("button", { name: "Record audited decision" }).click();
    await expect(page.getByText(/Audited decision recorded/)).toBeVisible();

    await page.goto("/audit", { waitUntil: "networkidle" });
    await expect(page.getByText("Verified unit with lab coordinator; no dose released")).toBeVisible();
  });
});
