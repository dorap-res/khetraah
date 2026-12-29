import { expect, test, type Page } from "@playwright/test";
import { setSessionCookie } from "./pilot-session";

async function open(page: Page, enabled = true) {
  await setSessionCookie(page, "FARMER");
  const settings = await (
    await page.request.get("/api/v1/assistant/ui")
  ).json();
  await page.route("**/api/v1/assistant/ui", (route) =>
    route.fulfill({
      json: { ...settings, enabled, voice: enabled, vision: enabled },
    }),
  );
  await page.goto("/home");
  await expect(page.locator("textarea")).toBeVisible();
}
async function photos(page: Page) {
  const encoded = await page.evaluate(() =>
    ["#466431", "#d3ca52", "#527458"].map((color) => {
      const canvas = document.createElement("canvas");
      canvas.width = 180;
      canvas.height = 120;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 180, 120);
      ctx.fillStyle = "#294e37";
      ctx.beginPath();
      ctx.ellipse(92, 65, 60, 24, -0.55, 0, Math.PI * 2);
      ctx.fill();
      return canvas.toDataURL().split(",")[1];
    }),
  );
  return encoded.map((x, i) => ({
    name: `test-${i}.png`,
    mimeType: "image/png",
    buffer: Buffer.from(x, "base64"),
  }));
}

test("review two images as a batch with separate approval, retry, and reuse", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const files = await photos(page);
  const field = page.locator("input[type=file]");
  await field.setInputFiles(files);
  await expect(page.locator(".photo-tile")).toHaveCount(3);
  await page.getByRole("button", { name: "Remove photo 2" }).click();
  await expect(page.locator(".photo-tile")).toHaveCount(2);
  await page.locator("textarea").fill("Compare the two leaves");
  await page.screenshot({ path: info.outputPath("photos.png") });
  let sent = 0;
  await page.route("**/api/v1/assistant/photos", (r) => {
    sent++;
    const body = r.request().postDataBuffer()!.toString("latin1");
    expect(body.match(/name="files"/g)).toHaveLength(2);
    expect(body).not.toContain("test-0.png");
    expect(body).toContain("Compare the two leaves");
    return sent === 1
      ? r.fulfill({ status: 502 })
      : r.fulfill({
          json: {
            reply: "Photo 1 is darker. Which crop is this?",
            image_count: 2,
          },
        });
  });
  await page.locator(".send").click();
  await expect(page.getByRole("dialog")).toContainText("selected photos");
  expect(sent).toBe(0);
  await page.keyboard.press("Escape");
  await page.locator(".send").click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.locator("main [role=alert]")).toBeVisible();
  await expect(page.locator("textarea")).toHaveValue("Compare the two leaves");
  await expect(page.locator(".composer .photo-tile")).toHaveCount(2);
  await page.locator(".send").click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.getByRole("log")).toContainText("Which crop");
  await page
    .getByRole("button", { name: "Ask about these photos again" })
    .click();
  await expect(page.locator(".composer .photo-tile")).toHaveCount(2);
  expect(sent).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("attachments stay on the device when AI is unavailable; corrupt batches are rejected", async ({
  page,
}) => {
  await open(page, false);
  const files = await photos(page);
  const field = page.locator("input[type=file]");
  let uploads = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/photos")) uploads++;
  });
  await field.setInputFiles([...files, ...files]);
  await expect(page.locator("main [role=alert]")).toContainText("four photos");
  await field.setInputFiles([
    { name: "bad.png", mimeType: "image/png", buffer: Buffer.from("oops") },
  ]);
  await expect(page.locator("main [role=alert]")).toContainText("JPEG");
  await field.setInputFiles(files);
  await expect(page.locator(".photo-tile")).toHaveCount(3);
  await page.locator(".send").click();
  await expect(page.getByRole("log")).toContainText("Photo 3: 180 × 120");
  expect(uploads).toBe(0);
});

test("clarify, approve and cancel a real pilot request without sharing it with chat", async ({
  page,
}, info) => {
  await open(page);
  let dispatched = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/labour/dispatch")) dispatched++;
  });
  const input = page.locator("textarea");
  await input.fill("I need workers");
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText("How many workers");
  await input.fill("तीन");
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText("Which day");
  const date = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  await input.fill(date);
  await input.press("Enter");
  await expect(page.locator(".chat-plan")).toContainText("₹1,500");
  await page.getByRole("button", { name: "Review crew request" }).click();
  await expect(
    page.getByRole("button", { name: "Submit request" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(dispatched).toBe(0);
  await page.getByRole("button", { name: "Review crew request" }).click();
  await page.getByRole("checkbox").first().check();
  await page.getByRole("checkbox").last().check();
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.locator(".action-receipt")).toContainText(
    "Waiting for crew confirmation",
  );
  expect(dispatched).toBe(1);
  await page.screenshot({ path: info.outputPath("receipt.png") });
  await page.getByRole("button", { name: "Cancel request" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel request", exact: true })
    .click();
  await expect(page.locator(".action-receipt").last()).toContainText(
    "Cancelled",
  );
  await page.route("**/api/v1/assistant/chat", (r) => {
    expect(r.request().postDataJSON().messages).toEqual([
      { role: "user", content: "When to water?" },
    ]);
    return r.fulfill({ json: { reply: "What crop?" } });
  });
  await input.fill("When to water?");
  await input.press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.getByRole("log")).toContainText("What crop?");
});

test("spoken or typed cancellation requests require a separate decision", async ({
  page,
}) => {
  await open(page, false);
  let mutations = 0;
  const ticket = {
    dispatch_id: "abc-test",
    status: "AWAITING_PROVIDER_ACCEPTANCE",
    work_date: "2027-01-01",
    crew_name: "Test crew",
    workers_allocated: 3,
    total_wage_paise: 150000,
  };
  await page.route("**/labour/dispatches", (r) =>
    r.fulfill({ json: [ticket] }),
  );
  await page.route("**/labour/dispatches/*/cancel", (r) => {
    mutations++;
    return r.fulfill({ json: { ...ticket, status: "CANCELLED" } });
  });
  const input = page.locator("textarea");
  await input.fill("Cancel my crew request");
  await input.press("Enter");
  await expect(page.locator(".action-receipt")).toContainText("Test crew");
  expect(mutations).toBe(0);
  await page.getByRole("button", { name: "Cancel request" }).click();
  await page.keyboard.press("Escape");
  expect(mutations).toBe(0);
  await page.getByRole("button", { name: "Cancel request" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel request", exact: true })
    .click();
  await expect(page.locator(".action-receipt").last()).toContainText(
    "Cancelled",
  );
  expect(mutations).toBe(1);
});
