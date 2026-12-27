import { expect, test } from "@playwright/test";
import { setSessionCookie } from "./pilot-session";

test("a farmer plans within budget, a cooperative records a reply, and other farmers see reduced capacity", async ({
  page,
  browser,
}, info) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/assistant/chat")) sent.push(r.url());
  });
  await page.goto("/start");
  await page.locator("#inviteCode").fill("KHED-FARMER-02");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("textarea").fill("उद्या ४ कामगार");
  await page.locator("textarea").press("Enter");
  await expect(page.locator("#workersCount")).toHaveValue("4");
  // Use a separate day from any other test running in the same pilot.
  const nextWeek = new Date(Date.now() + 7 * 86400000)
    .toISOString()
    .slice(0, 10);
  await page.getByLabel("Work date", { exact: true }).fill(nextWeek);
  await page.getByLabel("Daily wage budget").fill("1500");
  await expect(page.locator(".crew-estimate")).toContainText("₹2,000");
  await expect(page.locator(".budget-difference")).toContainText("Over budget");
  await expect(page.locator(".budget-difference")).toContainText("₹500");
  await page.getByRole("button", { name: "Use this count" }).click();
  await expect(page.locator("#workersCount")).toHaveValue("3");
  await expect(page.locator(".crew-estimate")).toContainText("₹1,500");
  await page.screenshot({ path: info.outputPath("crew-plan.png") });
  await page.locator("#dpdp-ack-checkbox").check();
  await page.locator("#labour-ack-checkbox").check();
  await page.getByRole("button", { name: /Confirm & Book Crew/ }).click();
  await expect(page.getByRole("dialog")).toContainText("₹1,500");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm & Book Crew" })
    .click();
  await expect(page.getByTestId("crew-ticket").first()).toContainText(
    "Waiting for crew confirmation",
  );
  const ops = await browser.newPage();
  const other = await browser.newPage();
  try {
    await setSessionCookie(ops, "OPS");
    await ops.goto("/ops/crews");
    const job = ops
      .getByTestId("crew-ticket")
      .filter({ hasText: "farmer_pilot_002" })
      .first();
    await expect(
      job.getByRole("button", { name: "Record acceptance" }),
    ).toBeDisabled();
    await job.getByRole("textbox").fill("Pilot call log 21");
    await job.getByRole("button", { name: "Record acceptance" }).click();
    await ops
      .getByRole("dialog")
      .getByRole("button", { name: "Record acceptance" })
      .click();
    await expect(ops.getByRole("status")).toContainText(
      "Crew response recorded",
    );
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page.getByTestId("crew-ticket").first()).toContainText(
      "Crew accepted",
    );
    await expect(
      page.getByRole("button", { name: "Cancel request" }),
    ).toHaveCount(0);
    await setSessionCookie(other, "FARMER");
    await other.goto("/work?workers=4");
    await other.getByLabel("Work date", { exact: true }).fill(nextWeek);
    await expect(other.locator(".crew-estimate")).toContainText(
      "Not enough workers",
    );
    await other.getByRole("button", { name: /Try another day/ }).click();
    await expect(other.locator(".crew-estimate")).not.toContainText(
      "Not enough workers",
    );
    expect(sent).toHaveLength(0);
  } finally {
    await ops.close();
    await other.close();
  }
});

test("typing worker needs offers an editable local plan without acting on crop quantities", async ({
  page,
}) => {
  await setSessionCookie(page, "FARMER");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/home");
  const input = page.locator("textarea");
  await input.fill("4 acres tomorrow");
  await expect(page.locator(".crew-shortcut")).toHaveCount(0);
  for (const words of [
    "four workers tomorrow",
    "कल चार मजदूर",
    "उद्या चार कामगार",
  ]) {
    await input.fill(words);
    await expect(page.locator(".crew-shortcut")).toContainText("Workers: 4");
  }
  await page.locator(".crew-shortcut").click();
  await expect(page.locator("#workersCount")).toHaveValue("4");
  await expect(page.locator("#dpdp-ack-checkbox")).not.toBeChecked();
  await expect(page.locator("#labour-ack-checkbox")).not.toBeChecked();
  await expect(page.locator(".crew-estimate")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});
