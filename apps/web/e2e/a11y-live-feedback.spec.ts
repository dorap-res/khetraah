import { expect, test } from "@playwright/test";
import { setSessionCookie } from "./pilot-session";

test("anonymous and farmer sessions cannot access ops pages", async ({
  page,
}) => {
  await page.goto("/ops/compliance");
  await expect(page).toHaveURL(/start\?reason=auth_required/);
  await expect(page.locator("#inviteCode")).toBeVisible();
  await setSessionCookie(page, "FARMER");
  await page.goto("/ops/audit");
  await expect(page).toHaveURL(/start\?reason=ops_required/);
  await expect(page.locator("nav")).toHaveCount(0);
});

test("a real invite starts a farmer session and the chat exposes no ops actions", async ({
  page,
}) => {
  const ops: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/ops/")) ops.push(r.url());
  });
  await page.goto("/");
  await page.locator("#inviteCode").fill("KHED-FARMER-01");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByTestId("farmer-session-badge")).toContainText(
    "Ramesh",
  );
  await expect(page.getByRole("status")).toContainText("not configured");
  expect(ops).toEqual([]);
});

test("booking requires both consents and confirmation before dispatch", async ({
  page,
}) => {
  await setSessionCookie(page, "FARMER");
  await page.goto("/work");
  const book = page.getByRole("button", { name: /Confirm & Book Crew/ });
  await expect(book).toBeDisabled();
  await page.locator("#dpdp-ack-checkbox").check();
  await expect(book).toBeDisabled();
  await page.locator("#labour-ack-checkbox").check();
  await book.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("₹");
  await dialog.getByRole("button", { name: /Confirm & Book Crew/ }).click();
  await expect(page.getByTestId("booking-receipt-card")).toContainText("₹");
  await expect(page.locator("[role=status][aria-live=polite]")).not.toBeEmpty();
});

test("finance estimates require entered values and privacy export renders the response", async ({
  page,
}) => {
  await setSessionCookie(page, "FARMER");
  await page.goto("/finance");
  await expect(page.locator("#receiptRef")).toHaveValue("");
  const submit = page.getByRole("button", {
    name: "Calculate Credit Estimate",
  });
  await expect(submit).toBeDisabled();
  await page.locator("#commodity").fill("Maize");
  await page.locator("#declaredVal").fill("8000");
  await page.locator("#ltv").fill("60");
  await page.getByLabel("Annual rate").fill("6");
  await page.getByLabel("Term in days").fill("90");
  await submit.click();
  await expect(page.locator(".receipt-card")).toContainText("4,800");
  await page.locator('nav a[href="/privacy"]').click();
  await page.getByRole("button", { name: "Download My Data Summary" }).click();
  await expect(page.getByTestId("privacy-outcome-card")).toBeVisible();
});

test("ops can view the compliance snapshot, inspect gate and audit without submitting a referral", async ({
  page,
}) => {
  await setSessionCookie(page, "OPS");
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.url());
  });
  await page.goto("/");
  await expect(page).toHaveURL(/ops\/compliance$/);
  await expect(page.getByLabel("Subject ID")).toHaveValue("");
  await page.getByRole("button", { name: "Check finance gate" }).click();
  await expect(page.locator(".banner[role=status]")).toBeVisible();
  expect(posts).toEqual([]);
  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page.locator("#ops-audit-heading")).toBeVisible();
});
