import { test, expect } from "@playwright/test";
import { setSessionCookie } from "./pilot-session";

for (const width of [320, 390, 1280]) {
  test(`sign in and KhetRaah reflow at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await page.goto("/start");
    const button = page.getByRole("button", { name: "Continue" });
    await expect(button).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath(`signin-${width}.png`) });
    await setSessionCookie(page, "FARMER");
    await page.goto("/home");
    await expect(page.getByRole("heading")).toBeVisible();
    await expect(page.locator("nav a[aria-current=page]")).toHaveAttribute(
      "href",
      "/home",
    );
    for (const code of ["en-IN", "hi-IN", "mr-IN"]) {
      await page.locator(`[data-locale="${code}"]`).click();
      await expect(page.locator("html")).toHaveAttribute("lang", code);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  });
}

test("arrow keys focus the next section without triggering a navigation", async ({
  page,
}) => {
  await setSessionCookie(page, "FARMER");
  await page.goto("/home");
  await page.locator("nav a").first().press("ArrowRight");
  await expect(page.locator('nav a[href="/work"]')).toBeFocused();
  await expect(page).toHaveURL(/home$/);
});

test("pending and empty crew lists have actionable states", async ({
  page,
}) => {
  await setSessionCookie(page, "FARMER");
  let release!: () => void;
  const hold = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/labour/crews", async (route) => {
    await hold;
    await route.fulfill({ json: [] });
  });
  await page.goto("/work");
  await expect(page.locator(".skeleton-list")).toBeVisible();
  release();
  await expect(page.locator(".empty-state button")).toBeVisible();
});
