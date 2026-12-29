import { test, expect } from "@playwright/test";

test("KhetRaah uses legible buttons, inherited typography and reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/start");
  const action = page.getByRole("button", { name: "Continue" });
  await action.hover();
  const contrast = await action.evaluate((button) => {
    const style = getComputedStyle(button);
    function lum(rgb: string) {
      return rgb
        .match(/\d+/g)!
        .slice(0, 3)
        .map(Number)
        .map((c) => c / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((total, c, i) => total + c * [0.2126, 0.7152, 0.0722][i], 0);
    }
    const a = lum(style.backgroundColor),
      b = lum(style.color);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await expect(page.locator(".landscape")).toHaveCSS("animation-name", "none");
  const font = await page
    .locator("body")
    .evaluate((body) => getComputedStyle(body).fontFamily);
  await expect(page.locator("input")).toHaveCSS("font-family", font);
  await expect(action).toHaveCSS("font-family", font);
});
