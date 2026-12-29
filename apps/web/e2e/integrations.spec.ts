import { test, expect } from "@playwright/test";
import { setSessionCookie } from "./pilot-session";
import { workDay } from "../src/lib/crewPlan";

for (const width of [320, 1280]) {
  test(`weather compares crew dates without sending a model prompt or booking at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 800 });
    await setSessionCookie(page, "FARMER");
    let searches = 0;
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && !request.url().includes("/weather/"))
        writes.push(request.url());
    });
    await page.route("**/api/v1/weather/places", (route) => {
      expect(route.request().postDataJSON()).toEqual({ town: "Town" });
      searches++;
      return route.fulfill({
        json: [
          {
            name: "Town",
            admin1: "Maharashtra",
            admin2: "",
            latitude: 20,
            longitude: 70,
          },
        ],
      });
    });
    await page.route("**/api/v1/weather/week", (route) => {
      expect(route.request().postDataJSON()).toEqual({
        latitude: 20,
        longitude: 70,
      });
      return route.fulfill({
        json: {
          source: "https://open-meteo.com/",
          timezone: "Asia/Kolkata",
          fetched_at: new Date().toISOString(),
          days: Array.from({ length: 7 }, (_, i) => ({
            date_local: workDay(i),
            high_c: 31,
            precipitation_probability: i === 0 ? null : 12 * i,
            precipitation_mm: i,
          })),
        },
      });
    });
    await page.goto("/home");
    const text = page.locator("textarea");
    await text.fill("Check weather for 3 workers tomorrow");
    await text.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(searches).toBe(0);
    await dialog.getByLabel("Town or city").fill("Town");
    await dialog.getByRole("button", { name: "Search" }).click();
    await dialog.getByRole("button", { name: /Town, Maharashtra/ }).click();
    const days = dialog.locator(".day-options button");
    await expect(days).toHaveCount(7);
    await expect(days.first()).toContainText("—");
    await expect(days.first()).toContainText("Workers:");
    await expect(days.nth(1)).toHaveAttribute("aria-pressed", "true");
    await days.nth(3).click();
    await expect(page.locator(".chat-plan input[type=date]")).toHaveValue(
      workDay(3),
    );
    await expect(page.locator(".chat-plan input[type=number]")).toHaveValue(
      "3",
    );
    await expect(page.locator(".chat-plan .cost-line")).toContainText("₹1,500");
    await page.locator(".weather-action").click();
    await expect(days.nth(3)).toContainText("Workers:");
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    await page.screenshot({ path: info.outputPath("weather.png") });
    await page.keyboard.press("Escape");
    expect(searches).toBe(1);
    expect(writes).toEqual([]);
  });
}

test("operator preview and JSON export work when external access is off", async ({
  page,
}, info) => {
  await setSessionCookie(page, "OPS");
  await page.goto("/ops/integrations");
  await page.getByLabel("Workers", { exact: true }).fill("3");
  await expect(page.locator(".capacity-row")).toHaveCount(7);
  await expect(page.locator(".capacity-row").first()).toContainText("₹1,500");
  await expect(page.getByText(/External access is off/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("integrations.png") });
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download JSON" }).click();
  expect((await download).suggestedFilename()).toBe("capacity.json");
  const flow = await page.request.get("/capacity-flow.json");
  expect(
    (await flow.json()).some(
      (node: { type: string }) => node.type === "http request",
    ),
  ).toBe(true);
});

test("local text-only AI uses local permission and never sends pictures or speech to hosted services", async ({
  page,
}) => {
  await setSessionCookie(page, "FARMER");
  const config = await (await page.request.get("/api/v1/assistant/ui")).json();
  await page.route("**/api/v1/assistant/ui", (r) =>
    r.fulfill({
      json: {
        ...config,
        provider: "ollama_local",
        enabled: true,
        voice: false,
        vision: false,
        consent: {
          ...config.consent,
          recipient: "ollama_local",
          field_scope: ["messages"],
        },
      },
    }),
  );
  await page.route("**/api/v1/assistant/chat", (r) =>
    r.fulfill({ json: { reply: "Local answer" } }),
  );
  await page.goto("/home");
  await expect(
    page.getByRole("button", { name: "Record a question" }),
  ).toHaveCount(0);
  await page.locator("textarea").fill("When to irrigate?");
  await page.locator("textarea").press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Ollama");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.getByRole("log")).toContainText("Local answer");
  await expect(page.locator(".listen")).toHaveCount(0);
});
