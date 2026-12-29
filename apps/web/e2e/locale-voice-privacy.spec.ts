import { test, expect } from "@playwright/test";
import { setSessionCookie } from "./pilot-session";

test.beforeEach(async ({ page }) => {
  await setSessionCookie(page, "FARMER");
  const config = await (await page.request.get("/api/v1/assistant/ui")).json();
  await page.route("**/api/v1/assistant/ui", (route) =>
    route.fulfill({
      json: { ...config, enabled: true, voice: true, vision: true },
    }),
  );
});

test("requires explicit consent, sends the selected locale and only reads a reply on tap", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("**/api/v1/assistant/chat", (route) => {
    const body = route.request().postDataJSON();
    calls.push(body.locale);
    expect(body.messages).toEqual([{ role: "user", content: "माझे पीक" }]);
    return route.fulfill({ json: { reply: "कोणते पीक?" } });
  });
  await page.route("**/api/v1/assistant/speak", (route) => {
    calls.push("speak");
    return route.fulfill({ status: 503 });
  });
  await page.goto("/home");
  await page.locator("textarea").waitFor();
  await page.screenshot({ path: test.info().outputPath("home.png") });
  await page.locator('[data-locale="mr-IN"]').click();
  await page.locator("textarea").fill("माझे पीक");
  await page.locator("textarea").press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Sarvam AI");
  expect(calls).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.locator("textarea")).toHaveValue("माझे पीक");
  await page.locator(".send").click();
  await page.getByRole("dialog").locator("button").last().click();
  await expect(page.getByRole("log")).toContainText("कोणते पीक?");
  expect(calls).toEqual(["mr-IN"]);
  await page.locator(".listen").click();
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("log")).toContainText("कोणते पीक?");
  expect(calls).toEqual(["mr-IN", "speak"]);
  await page.locator(".new").click();
  await expect(page.getByRole("log")).toHaveCount(0);
});

test("lock ends the session and removes the private draft", async ({
  page,
}) => {
  await page.goto("/home");
  await page.locator("textarea").fill("private draft");
  await page.getByRole("button", { name: "Shared-phone lock" }).click();
  await expect(page).toHaveURL(/\/start$/);
  await page.goto("/privacy");
  await expect(page).toHaveURL(/start\?reason=auth_required/);
  await expect(page.locator("body")).not.toContainText("private draft");
});

test("a failed chat restores the draft instead of creating a synthetic response", async ({
  page,
}) => {
  await page.route("**/api/v1/assistant/chat", (route) =>
    route.fulfill({ status: 502 }),
  );
  await page.goto("/home");
  await page.locator("textarea").fill("soil moisture");
  await page.locator(".send").click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(page.locator("textarea")).toHaveValue("soil moisture");
  await expect(page.locator(".assistant")).toHaveCount(0);
});

test("voice input waits for permission and leaves the transcript editable until send", async ({
  page,
}) => {
  // Supply an in-memory media stream; never request access to a real microphone.
  await page.addInitScript(() => {
    const stream = new MediaStream();
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => stream,
    });
    class Recorder extends EventTarget {
      stream = stream;
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["sample"]) });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, "MediaRecorder", { value: Recorder });
  });
  let readbacks = 0;
  await page.route("**/api/v1/assistant/speak", (route) => {
    readbacks++;
    expect(route.request().postDataJSON().text).toBe("Which soil type?");
    return route.fulfill({ status: 503 });
  });
  let sent = 0;
  await page.route("**/api/v1/assistant/chat", (route) => {
    sent++;
    return route.fulfill({ json: { reply: "Which soil type?" } });
  });
  await page.route("**/api/v1/assistant/transcribe", (route) =>
    route.fulfill({ json: { transcript: "Soil moisture" } }),
  );
  await page.goto("/home");
  await page.getByRole("button", { name: "Record a question" }).click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await page.getByRole("button", { name: /Tap to stop/ }).click();
  await expect(page.locator("textarea")).toHaveValue("Soil moisture");
  expect(sent).toBe(0);
  await page.locator("textarea").fill("Can I check soil moisture?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("log")).toContainText("Which soil type?");
  expect(sent).toBe(1);
  await expect.poll(() => readbacks).toBe(1);
  await page.getByRole("button", { name: "Mute spoken replies" }).click();
  await page.getByRole("button", { name: "Record a question" }).click();
  await page.getByRole("button", { name: /Tap to stop/ }).click();
  await expect(page.locator("textarea")).toHaveValue("Soil moisture");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".assistant")).toHaveCount(2);
  expect(readbacks).toBe(1);
});

test("chat threads stay separate and follow the farmer through the workspace", async ({
  page,
}, info) => {
  const prompts: string[][] = [];
  await page.route("**/api/v1/assistant/chat", (route) => {
    prompts.push(
      route
        .request()
        .postDataJSON()
        .messages.map((m: { content: string }) => m.content),
    );
    return route.fulfill({
      json: {
        reply:
          "Check the soil near the roots. If it is still moist, wait before watering. What crop are you growing?",
      },
    });
  });
  await page.goto("/home");
  await page.getByRole("button", { name: "Irrigation" }).click();
  const input = page.locator("textarea");
  await expect(input).toHaveValue(/water/);
  await input.press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.getByRole("log")).toContainText("Check the soil");
  await page.screenshot({ path: info.outputPath("thread.png") });
  await page.locator(".new").click();
  await input.fill("Grain drying");
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText("Grain drying");
  expect(prompts[1]).toEqual(["Grain drying"]);
  await page.getByRole("link", { name: "Farm work" }).click();
  await expect(page.locator("#workersCount")).toBeVisible();
  await page.getByRole("button", { name: /when my crop needs water/ }).click();
  await expect(page.getByRole("log")).not.toContainText("Grain drying");
  await expect(page.getByRole("log")).toContainText("Check the soil");
  await input.fill("Tomatoes");
  await input.press("Enter");
  await expect(page.locator(".listen")).toHaveCount(2);
  expect(prompts[2]).toHaveLength(3);
  await page.getByRole("button", { name: "Delete chat" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete chat" })
    .click();
  await expect(page.getByRole("log")).toContainText("Grain drying");
  await page.reload();
  await expect(page.locator("textarea")).toBeVisible();
  await expect(page.getByRole("log")).toHaveCount(0);
});

test("phone composer, language, session drawer and draft switching work at 390px", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/home");
  await expect(
    page.getByRole("button", { name: "Record a question" }),
  ).toBeInViewport();
  await page.screenshot({ path: info.outputPath("mobile-chat.png") });
  await page.locator("textarea").fill("Field notes");
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.locator("textarea")).toHaveValue("");
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Field notes" })
    .click();
  await expect(page.locator("textarea")).toHaveValue("Field notes");
  await page.locator('[data-locale="hi-IN"]').click();
  await expect(page.locator("textarea")).toHaveValue("Field notes");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("provider limits preserve the session, consent and retryable draft", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/v1/assistant/chat", (route) => {
    calls++;
    if (calls === 1)
      return route.fulfill({
        status: 503,
        json: { detail: "sarvam_authentication_failed" },
      });
    if (calls === 2)
      return route.fulfill({
        status: 429,
        json: { detail: "sarvam_rate_limited" },
      });
    return route.fulfill({ json: { reply: "Which crop?" } });
  });
  await page.goto("/home");
  const input = page.locator("textarea");
  await input.fill("Check soil moisture");
  await input.press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.locator("main [role=alert]")).toContainText(
    "assistant is unavailable",
  );
  await expect(input).toHaveValue("Check soil moisture");
  await input.press("Enter");
  await expect(page.locator("main [role=alert]")).toContainText(
    "Too many requests",
  );
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText("Which crop?");
  expect(calls).toBe(3);
});
