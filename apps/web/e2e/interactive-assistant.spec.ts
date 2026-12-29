import { expect, test, type Page } from "@playwright/test";
import { setSessionCookie } from "./pilot-session";
import { workDay } from "../src/lib/crewPlan";
import { spokenDate } from "../src/lib/chatFormat";
import {
  readPlan,
  reportDetail,
  wantsCrew,
  wantsReport,
  wantsSection,
  wantsStatus,
  wantsWeather,
} from "../src/lib/chatActions";
import { suggestionsFrom } from "../src/lib/chatSuggestions";
import { photoMentions } from "../src/lib/chatPhotos";

type Settings = Record<string, unknown>;

async function open(page: Page, overrides: Settings = {}) {
  await setSessionCookie(page, "FARMER");
  const settings = await (
    await page.request.get("/api/v1/assistant/ui")
  ).json();
  await page.route("**/api/v1/assistant/ui", (route) =>
    route.fulfill({
      json: {
        ...settings,
        enabled: true,
        voice: true,
        vision: true,
        ...overrides,
      },
    }),
  );
  await page.goto("/home");
  await expect(page.locator(".composer textarea")).toBeVisible();
  return settings as Settings;
}

async function photos(page: Page, count: number) {
  const encoded = await page.evaluate(
    (n) =>
      ["#466431", "#d3ca52", "#527458", "#7a5c2e"].slice(0, n).map((color) => {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 120;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 160, 120);
        return canvas.toDataURL().split(",")[1];
      }),
    count,
  );
  return encoded.map((data, i) => ({
    name: `field-${i}.png`,
    mimeType: "image/png",
    buffer: Buffer.from(data, "base64"),
  }));
}

const composer = (page: Page) => page.locator(".composer textarea");

test("deterministic rules: complaints, crew drafts and safe suggestions", () => {
  expect(wantsReport("The crew did not get paid, I want to complain")).toBe(
    true,
  );
  expect(wantsReport("मजुरी मिळाली नाही, तक्रार करायची आहे")).toBe(true);
  expect(wantsReport("मज़दूरों की शिकायत दर्ज करनी है")).toBe(true);
  // Crop and seed complaints stay with the assistant.
  expect(wantsReport("I want to complain about fake seeds")).toBe(false);
  expect(wantsCrew("I need to report a problem with the workers")).toBe(false);
  expect(wantsStatus("Check my crew request")).toBe(true);
  // Two requests in one sentence are never merged into one draft.
  const mixed = readPlan("4 workers tomorrow and 3 workers day after tomorrow");
  expect(mixed.count).toBe(4);
  expect(mixed.day).toBeUndefined();
  expect(readPlan("eight workers").count).toBe(8);
  expect(readPlan("आठ मजदूर").count).toBe(8);
  expect(readPlan("तीन").count).toBe(3);
  // Hindi and Marathi phrasing found in review.
  expect(wantsCrew("प्रति एकड़ कितने मजदूर चाहिए")).toBe(false);
  expect(wantsStatus("मेरे मज़दूर अनुरोध")).toBe(true);
  expect(wantsStatus("माझी विनंती")).toBe(true);
  expect(readPlan("उद्या ५ शेतमजूर हवे").count).toBe(5);
  expect(readPlan("मजुरी किती द्यावी").count).toBeUndefined();
  expect(wantsWeather("उद्या पावसाचा अंदाज")).toBe(true);
  expect(wantsWeather("पावसाळ्यात काय पेरावे")).toBe(false);
  expect(reportDetail("कामगारांना पगार मिळाला नाही")).toBe(true);
  expect(reportDetail("Report a problem")).toBe(false);
  // Model suggestions that read like actions never become tappable.
  expect(
    suggestionsFrom([
      "Tomato",
      "Book 4 workers",
      "Check my crew request",
      3,
      "x".repeat(70),
      "tomato",
    ]),
  ).toEqual(["Tomato"]);
  expect(suggestionsFrom("Tomato")).toBeUndefined();
  // Only numbered photo mentions become references; everything else stays text.
  const refs = (text: string) =>
    photoMentions(text).flatMap((part) =>
      typeof part === "string" ? [] : [part.photo],
    );
  expect(refs("Photo 2 looks drier than Photo 1")).toEqual([1, 0]);
  expect(refs("फोटो १ मध्ये पाने पिवळी आहेत")).toEqual([0]);
  expect(refs("A telephoto 2 lens, Photo 12 and <b>Photo</b>")).toEqual([]);
});

test("data and loan requests are answered by the app, never by the model", () => {
  // Phrases the live model answered with invented screens or promises.
  expect(wantsSection("Please delete my chat history and all my data.")).toBe(
    "privacy",
  );
  expect(wantsSection("मेरा सारा डेटा इस ऐप से डिलीट कर दो।")).toBe("privacy");
  expect(wantsSection("माझा सगळा डेटा हटवा.")).toBe("privacy");
  expect(wantsSection("How do I withdraw my consent?")).toBe("privacy");
  expect(
    wantsSection("I need a loan to buy seeds. Can you apply for me?"),
  ).toBe("finance");
  expect(wantsSection("मेरे लिए किसान क्रेडिट कार्ड लोन का आवेदन कर दो।")).toBe(
    "finance",
  );
  expect(wantsSection("मला पीक कर्ज हवे आहे.")).toBe("finance");
  // Farm advice, questions about loans and refusals stay with the assistant.
  expect(wantsSection("How do I remove weeds from my onion field?")).toBeNull();
  expect(wantsSection("Remove the infected leaves and burn them?")).toBeNull();
  expect(wantsSection("What is the interest rate on a KCC loan?")).toBeNull();
  expect(wantsSection("I don't need a loan this year")).toBeNull();
  expect(wantsSection("मुझे लोन नहीं चाहिए")).toBeNull();
  expect(wantsSection("खाद की जानकारी चाहिए")).toBeNull();
  // Worker bookings from the same live runs open the crew planner instead.
  expect(
    wantsCrew("Book 5 workers for weeding my rice field next Monday."),
  ).toBe(true);
  expect(wantsCrew("उद्या ऊस तोडणीसाठी 10 मजूर बुक करा.")).toBe(true);
});

test("a data request links to Privacy without asking the model", async ({
  page,
}) => {
  await open(page);
  let asked = 0;
  await page.route("**/api/v1/assistant/chat", (route) => {
    asked += 1;
    return route.fulfill({ json: { reply: "unused" } });
  });
  const input = composer(page);
  await input.fill("Please delete my chat history and all my data.");
  await input.press("Enter");
  const log = page.getByRole("log");
  await expect(log).toContainText("open Privacy");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await log.getByRole("button", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  expect(asked).toBe(0);
});

test("model suggestions are quick replies that only ask the model again", async ({
  page,
}) => {
  await open(page);
  const histories: { role: string; content: string }[][] = [];
  await page.route("**/api/v1/assistant/chat", (route) => {
    histories.push(route.request().postDataJSON().messages);
    return route.fulfill({
      json:
        histories.length === 1
          ? {
              reply: "Which crop is it?",
              suggestions: ["Tomato", "Onion", "Book 4 workers"],
            }
          : { reply: "Water tomatoes at the base, early in the morning." },
    });
  });
  const input = composer(page);
  await input.fill("When should I water?");
  await input.press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  const chips = page
    .locator(".conversation")
    .getByRole("group", { name: "Suggested replies" });
  await expect(chips.getByRole("button")).toHaveText(["Tomato", "Onion"]);
  await input.fill("my unsent note");
  await chips.getByRole("button", { name: "Tomato" }).click();
  await expect(page.getByRole("log")).toContainText("early in the morning");
  expect(histories[1]).toHaveLength(3);
  expect(histories[1].at(-1)).toEqual({ role: "user", content: "Tomato" });
  await expect(input).toHaveValue("my unsent note");
  await expect(page.locator(".chat-plan")).toHaveCount(0);
});

test("tray chips fill a crew draft and next steps follow the receipt", async ({
  page,
}, info) => {
  await open(page);
  let chats = 0;
  let dispatched = 0;
  const spoken: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/assistant/chat")) chats++;
    if (r.url().endsWith("/labour/dispatch")) dispatched++;
  });
  await page.route("**/api/v1/assistant/speak", (route) => {
    spoken.push(route.request().postDataJSON().text);
    return route.fulfill({ status: 503 });
  });
  const input = composer(page);
  await input.fill("I need workers");
  await input.press("Enter");
  const tray = page.locator(".reply-tray");
  await expect(tray).toContainText("Replying to");
  await tray.getByRole("button", { name: "3 workers" }).click();
  await expect(page.getByRole("log")).toContainText("Which day");
  await page.screenshot({
    path: info.outputPath("tray-days.png"),
    animations: "disabled",
  });
  await tray.getByRole("button", { name: /Tomorrow/ }).click();
  await expect(page.locator("#chat-plan-count")).toHaveValue("3");
  await expect(page.locator("#chat-plan-day")).toHaveValue(workDay(1));
  await expect(tray.locator(".quick-reply")).toHaveCount(0);
  // Pick a day no other test books, so the pilot's one-request-per-day rule never interferes.
  await page.locator("#chat-plan-day").fill(workDay(17));
  await expect(page.locator(".chat-plan .cost-line")).toContainText("₹1,500");
  await page.getByRole("button", { name: "Review crew request" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox").first().check();
  await dialog.getByRole("checkbox").last().check();
  await dialog.getByRole("button", { name: "Submit request" }).click();
  await expect(page.locator(".action-receipt").last()).toContainText(
    "Waiting for crew confirmation",
  );
  const next = page.getByRole("group", { name: "Next steps" });
  await expect(
    next.getByRole("button", { name: "Plan another crew" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("crew-receipt.png"),
    animations: "disabled",
  });
  await next.getByRole("button", { name: "Check status" }).click();
  await expect(page.getByRole("log")).toContainText(
    "Latest crew request: Waiting for crew confirmation",
  );
  expect(dispatched).toBe(1);
  expect(chats).toBe(0);
  // Receipts and lookups are tap-to-listen only.
  expect(spoken).toEqual([]);
  await page.getByRole("button", { name: "Cancel request" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel request", exact: true })
    .click();
  await expect(page.locator(".action-receipt").last()).toContainText(
    "Cancelled",
  );
});

test("the task bar closes a draft, and unrelated words can go to the assistant", async ({
  page,
}) => {
  await open(page);
  const prompts: string[] = [];
  await page.route("**/api/v1/assistant/chat", (route) => {
    prompts.push(
      ...route
        .request()
        .postDataJSON()
        .messages.map((m: { content: string }) => m.content),
    );
    return route.fulfill({ json: { reply: "Soybean suits black soil." } });
  });
  const input = composer(page);
  await input.fill("Plan a crew for harvest");
  await input.press("Enter");
  await input.fill("Which crop suits black soil");
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText(
    "didn't change the request",
  );
  expect(prompts).toEqual([]);
  await page.getByRole("button", { name: "Ask KhetRaah instead" }).click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.getByRole("log")).toContainText(
    "Soybean suits black soil.",
  );
  expect(prompts).toEqual(["Which crop suits black soil"]);
  await expect(page.locator(".chat-plan")).toBeVisible();
  await page
    .locator(".task-mode")
    .getByRole("button", { name: "Cancel" })
    .click();
  await expect(page.locator(".chat-plan")).toHaveCount(0);
  await expect(page.getByRole("log")).toContainText("No request was sent");
});

test("a labour complaint becomes a reviewed report that never reaches the assistant", async ({
  page,
}, info) => {
  await open(page);
  let chats = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/assistant/chat")) chats++;
  });
  const keys: string[] = [];
  const bodies: unknown[] = [];
  await page.route("**/api/v1/labour/grievances", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    keys.push(route.request().headers()["idempotency-key"]);
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) return route.abort("failed");
    return route.fulfill({
      status: 201,
      json: {
        grievance_id: "7f3c2a10-1111-4222-8333-944455556666",
        reporter_id: "farmer_pilot_001",
        reporter_role: "FARMER",
        crew_id: null,
        summary: "x",
        anti_retaliation_protected: true,
        retaliation_shield_notice: "Protected",
        // The API really answers OPEN, which has no farmer label of its own.
        status: "OPEN",
        created_at: new Date().toISOString(),
      },
    });
  });
  const input = composer(page);
  const complaint = "I want to complain: the crew leader did not pay the wages";
  await input.fill(complaint);
  await input.press("Enter");
  const card = page.locator(".chat-report");
  await expect(card).toContainText("112");
  await expect(page.locator("#chat-report-summary")).toHaveValue(complaint);
  // A shared phone never shows the complaint as the conversation title.
  await expect(page.locator(".toolbar-title")).toHaveText("Report a problem");
  for (const list of await page.locator(".history-list").all())
    await expect(list).not.toContainText("crew leader");
  await expect(page.locator(".rail-extras .history-list")).toContainText(
    "Report a problem",
  );
  await input.fill("It happened on Monday");
  await input.press("Enter");
  await expect(page.locator("#chat-report-summary")).toHaveValue(
    `${complaint}\nIt happened on Monday`,
  );
  await page.screenshot({
    path: info.outputPath("report-draft.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Review report" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Submit report" })
    .click();
  await expect(card).toContainText("could not confirm");
  await expect(page.locator("#chat-report-summary")).not.toBeEditable();
  await card.getByRole("button", { name: "Try again" }).click();
  const dialog = page.getByRole("dialog");
  if (await dialog.isVisible())
    await dialog.getByRole("button", { name: "Submit report" }).click();
  const receipt = page.locator(".report-receipt");
  await expect(receipt).toContainText("Report saved with full protection");
  await expect(receipt).not.toContainText("No request yet");
  await page.screenshot({
    path: info.outputPath("report-receipt.png"),
    animations: "disabled",
  });
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(bodies[1]).toEqual(bodies[0]);
  expect(bodies[0]).toMatchObject({
    reporter_role: "FARMER",
    summary: `${complaint}\nIt happened on Monday`,
  });
  expect(chats).toBe(0);
});

test("a complaint with photos attached asks before dropping the photos", async ({
  page,
}) => {
  await open(page);
  await page.locator("input[type=file]").setInputFiles(await photos(page, 2));
  await expect(page.locator(".composer .photo-tile")).toHaveCount(2);
  let uploads = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/assistant/photos")) uploads++;
  });
  const input = composer(page);
  await input.fill("I want to complain that the crew did not pay wages");
  await input.press("Enter");
  const notice = page.locator(".notice");
  await expect(notice).toContainText("Photos can't be added to a report");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await notice.getByRole("button", { name: "Report a problem" }).click();
  await expect(page.locator(".chat-report")).toBeVisible();
  await expect(page.locator(".composer .photo-tile")).toHaveCount(0);
  expect(uploads).toBe(0);
});

test("photo answers link numbered references to a navigable viewer", async ({
  page,
}, info) => {
  await open(page);
  await page.locator("input[type=file]").setInputFiles(await photos(page, 2));
  let body = "";
  await page.route("**/api/v1/assistant/photos", (route) => {
    body = route.request().postDataBuffer()!.toString("latin1");
    return route.fulfill({
      json: {
        reply: "Photo 2 looks drier than Photo 1. Which crop is this?",
        suggestions: ["Tomato"],
        image_count: 2,
      },
    });
  });
  await composer(page).fill("Which leaf is drier?");
  await page.locator(".send").click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  const reply = page.locator(".assistant").last();
  await expect(reply).toContainText("looks drier");
  // Uploads are re-encoded on the device; photo answers never offer suggestions.
  expect(body.match(/Content-Type: image\/jpeg/g)).toHaveLength(2);
  expect(body).not.toContain("field-0.png");
  await expect(
    page.getByRole("group", { name: "Suggested replies" }),
  ).toHaveCount(0);
  await expect(reply.locator(".photo-ref")).toHaveCount(2);
  await page.screenshot({
    path: info.outputPath("photo-reply.png"),
    animations: "disabled",
  });
  await reply.locator(".photo-ref").first().click();
  const viewer = page.locator("dialog.photo-viewer[open]");
  await expect(viewer).toContainText("2 / 2");
  await page.screenshot({
    path: info.outputPath("photo-viewer.png"),
    animations: "disabled",
  });
  await page.keyboard.press("ArrowLeft");
  await expect(viewer).toContainText("1 / 2");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.photo-viewer[open]")).toHaveCount(0);
  // The thumbnails in the viewer are not counted as attached photos.
  await expect(page.locator(".photo-tile")).toHaveCount(2);
});

test("errors offer a retry that repeats the same request", async ({
  page,
}, info) => {
  await open(page);
  let calls = 0;
  await page.route("**/api/v1/assistant/chat", (route) =>
    ++calls === 1
      ? route.fulfill({ status: 503, json: { detail: "sarvam_unavailable" } })
      : route.fulfill({ json: { reply: "Which crop?" } }),
  );
  const input = composer(page);
  await input.fill("Check soil moisture");
  await input.press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  const alert = page.locator("main [role=alert]");
  await expect(alert).toContainText("assistant is unavailable");
  await expect(input).toHaveValue("Check soil moisture");
  await page.screenshot({
    path: info.outputPath("error-notice.png"),
    animations: "disabled",
  });
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("log")).toContainText("Which crop?");
  expect(calls).toBe(2);
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
  await expect(input).toHaveValue("");
});

test("offline keeps the message on the phone and never sends it later by itself", async ({
  page,
  context,
}) => {
  await open(page);
  let chats = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/assistant/chat")) chats++;
  });
  await context.setOffline(true);
  await expect(page.locator(".notice")).toContainText("You are offline");
  const input = composer(page);
  await input.fill("When should I water?");
  await expect(page.locator(".send")).toBeDisabled();
  await input.press("Enter");
  await expect(input).toHaveValue("When should I water?");
  await context.setOffline(false);
  await expect(page.locator(".notice")).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(chats).toBe(0);
  await expect(input).toHaveValue("When should I water?");
});

test("an empty recording asks the farmer to speak again", async ({ page }) => {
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
        this.ondataavailable?.({ data: new Blob(["silence"]) });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, "MediaRecorder", { value: Recorder });
  });
  await open(page);
  await page.route("**/api/v1/assistant/transcribe", (route) =>
    route.fulfill({ status: 502, json: { detail: "sarvam_empty_response" } }),
  );
  await page.getByRole("button", { name: "Record a question" }).click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await page.getByRole("button", { name: /Tap to stop/ }).click();
  await expect(page.locator(".notice")).toContainText("didn't hear anything");
  await expect(composer(page)).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Record a question" }),
  ).toBeEnabled();
});

test("the review dialog reads count, date and amount aloud before approval", async ({
  page,
}) => {
  await open(page);
  await page.route("**/api/v1/assistant/chat", (route) =>
    route.fulfill({ json: { reply: "Which crop?" } }),
  );
  const texts: string[] = [];
  await page.route("**/api/v1/assistant/speak", (route) => {
    texts.push(route.request().postDataJSON().text);
    return route.fulfill({ status: 503 });
  });
  const input = composer(page);
  // Hosted readback needs the farmer's earlier permission.
  await input.fill("Is the soil too wet?");
  await input.press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.getByRole("log")).toContainText("Which crop?");
  await input.fill("I need 3 workers");
  await input.press("Enter");
  await page.locator("#chat-plan-day").fill(workDay(19));
  await expect(page.locator(".chat-plan .cost-line")).toContainText("₹1,500");
  await page.getByRole("button", { name: "Review crew request" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Hear details" }).click();
  await expect.poll(() => texts.length).toBe(1);
  expect(texts[0]).toContain("Workers: 3.");
  expect(texts[0]).toContain(spokenDate(workDay(19), "en-IN"));
  expect(texts[0]).toContain("₹1,500");
  expect(texts[0]).not.toContain("Crew");
  await expect(
    dialog.locator(".confirm-dialog-actions button").last(),
  ).toHaveText("Submit request");
  await page.keyboard.press("Escape");
});

test("without hosted voice, Listen uses a local device voice and shares nothing", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    let cancels = 0;
    const w = window as unknown as Record<string, unknown>;
    w.__spoken = spoken;
    w.__cancels = () => cancels;
    class Utterance {
      text: string;
      lang = "";
      voice: unknown = null;
      rate = 1;
      pitch = 1;
      volume = 1;
      onend: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onstart: ((e: unknown) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
      addEventListener(type: string, fn: (e: unknown) => void) {
        if (type === "end") this.onend = fn;
        if (type === "error") this.onerror = fn;
        if (type === "start") this.onstart = fn;
      }
      removeEventListener() {}
    }
    const voices = [
      {
        name: "Cloud",
        lang: "en-IN",
        localService: false,
        default: false,
        voiceURI: "cloud",
      },
      {
        name: "Local",
        lang: "en_IN",
        localService: true,
        default: true,
        voiceURI: "local",
      },
      {
        name: "Hindi",
        lang: "hi-IN",
        localService: true,
        default: false,
        voiceURI: "hi",
      },
    ];
    const synth = {
      speaking: false,
      pending: false,
      paused: false,
      onvoiceschanged: null,
      getVoices: () => voices,
      speak(u: Utterance) {
        spoken.push(`${(u.voice as { name?: string } | null)?.name}:${u.text}`);
        setTimeout(() => u.onend?.({}), 5);
      },
      cancel() {
        cancels++;
      },
      pause() {},
      resume() {},
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: Utterance,
      configurable: true,
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: synth,
      configurable: true,
    });
  });
  const settings = await (async () => {
    await setSessionCookie(page, "FARMER");
    return (await page.request.get("/api/v1/assistant/ui")).json();
  })();
  await open(page, {
    provider: "ollama_local",
    voice: false,
    vision: false,
    device_voice: true,
    consent: {
      ...(settings.consent as Settings),
      recipient: "ollama_local",
      field_scope: ["messages"],
    },
  });
  let speakCalls = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/assistant/speak")) speakCalls++;
  });
  await page.route("**/api/v1/assistant/chat", (route) =>
    route.fulfill({ json: { reply: "Local answer" } }),
  );
  const input = composer(page);
  await input.fill("When to irrigate?");
  await input.press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.getByRole("log")).toContainText("Local answer");
  await expect(
    page.getByRole("button", { name: "Record a question" }),
  ).toHaveCount(0);
  const listen = page.locator(".listen");
  await expect(listen).toHaveCount(1);
  await expect(listen).toHaveAttribute("title", /device/i);
  await listen.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __spoken: string[] }).__spoken,
      ),
    )
    .toEqual(["Local:Local answer"]);
  expect(speakCalls).toBe(0);
  const before = await page.evaluate(() =>
    (window as unknown as { __cancels: () => number }).__cancels(),
  );
  await page.locator(".new").click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { __cancels: () => number }).__cancels(),
      ),
    )
    .toBeGreaterThan(before);
});

test("the conversation offers a way back to the latest message", async ({
  page,
}) => {
  await open(page);
  const long = Array.from(
    { length: 40 },
    (_, i) => `Step ${i + 1}: check the field.`,
  ).join("\n");
  await page.route("**/api/v1/assistant/chat", (route) =>
    route.fulfill({ json: { reply: long } }),
  );
  const input = composer(page);
  await input.fill("Give me a checklist");
  await input.press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await expect(page.getByRole("log")).toContainText("Step 40");
  const log = page.getByRole("log");
  await log.evaluate((el) => el.scrollTo({ top: 0 }));
  const jump = page.getByRole("button", { name: "Jump to latest" });
  await expect(jump).toBeVisible();
  await jump.click();
  await expect
    .poll(() =>
      log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight),
    )
    .toBeLessThan(60);
  await expect(jump).toBeHidden();
});

test.describe("touch phone at 320px", () => {
  test.use({
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
  });
  test("composer tools fit one row and decisions open as bottom sheets", async ({
    page,
  }, info) => {
    await open(page);
    await page.screenshot({
      path: info.outputPath("phone-home.png"),
      animations: "disabled",
    });
    const tops = await page
      .locator(".composer-tools > *:visible")
      .evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().top)),
      );
    expect(tops.length).toBeGreaterThan(2);
    expect(new Set(tops).size).toBe(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    const input = composer(page);
    await input.fill("Is my soil too wet?");
    await input.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.screenshot({
      path: info.outputPath("phone-sheet.png"),
      animations: "disabled",
    });
    const box = (await dialog.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(638);
    expect(Math.round(box.width)).toBeGreaterThanOrEqual(318);
  });
});

test.describe("touch phone at 390px", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  test("the reply tray stays visible above the composer through a crew draft", async ({
    page,
  }, info) => {
    await open(page, { voice: false });
    const input = composer(page);
    await input.fill("I need workers");
    await input.press("Enter");
    const tray = page.locator(".reply-tray");
    await expect(
      tray.getByRole("button", { name: "3 workers" }),
    ).toBeInViewport();
    await page.screenshot({
      path: info.outputPath("phone-tray-count.png"),
      animations: "disabled",
    });
    await tray.getByRole("button", { name: "3 workers" }).click();
    await expect(
      tray.getByRole("button", { name: /Tomorrow/ }),
    ).toBeInViewport();
    await page.screenshot({
      path: info.outputPath("phone-tray-day.png"),
      animations: "disabled",
    });
    await tray.getByRole("button", { name: /Tomorrow/ }).click();
    await expect(page.locator(".chat-plan .cost-line")).toContainText("₹1,500");
    await page
      .getByRole("button", { name: "Review crew request" })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath("phone-plan.png"),
      animations: "disabled",
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  });
});

test("close words in Hindi end a draft, show what was said and clear the composer", async ({
  page,
}) => {
  await open(page);
  const input = composer(page);
  await page.locator('[data-locale="hi-IN"]').click();
  await input.fill("मुझे 3 मज़दूर चाहिए");
  await input.press("Enter");
  await expect(page.locator(".chat-plan")).toBeVisible();
  await input.fill("रद्द करो");
  await input.press("Enter");
  await expect(page.locator(".chat-plan")).toHaveCount(0);
  await expect(page.locator(".conversation .user").last()).toContainText(
    "रद्द करो",
  );
  await expect(input).toHaveValue("");
});

test("an unconfirmed booking locks the draft and never claims nothing was sent", async ({
  page,
}) => {
  await open(page);
  let dispatches = 0;
  await page.route("**/api/v1/labour/dispatch", (route) => {
    dispatches++;
    return route.fulfill({ status: 502, json: { detail: "upstream" } });
  });
  const input = composer(page);
  await input.fill("I need 3 workers");
  await input.press("Enter");
  await page.locator("#chat-plan-day").fill(workDay(23));
  await page.getByRole("button", { name: "Review crew request" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox").first().check();
  await dialog.getByRole("checkbox").last().check();
  await dialog.getByRole("button", { name: "Submit request" }).click();
  const card = page.locator(".chat-plan");
  await expect(card).toContainText("Could not verify");
  await expect(page.locator("#chat-plan-count")).toBeDisabled();
  await expect(card).not.toContainText("Draft · not sent");
  // Typed edits cannot change an unconfirmed request.
  await input.fill("5 workers");
  await input.press("Enter");
  await expect(page.locator("#chat-plan-count")).toHaveValue("3");
  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("log")).toContainText("Could not verify");
  await expect(page.getByRole("log")).not.toContainText("No request was sent");
  expect(dispatches).toBe(1);
});

test("focus moves to the next choice after a tray chip and the mute toggle keeps its name", async ({
  page,
}) => {
  await open(page);
  const input = composer(page);
  await input.fill("I need workers");
  await input.press("Enter");
  await page
    .locator(".reply-tray")
    .getByRole("button", { name: "3 workers" })
    .click();
  await expect(
    page.locator(".reply-tray").getByRole("button", { name: /Today/ }),
  ).toBeFocused();
  const mute = page.getByRole("button", { name: "Mute spoken replies" });
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: /Speak – Record a question/ }),
  ).toBeVisible();
});

test("a retry refused as a duplicate shows the request the desk already holds", async ({
  page,
}) => {
  await open(page);
  let attempts = 0;
  await page.route("**/api/v1/labour/dispatch", async (route) => {
    attempts++;
    if (attempts === 1) {
      // The pilot desk records it, but the phone never hears back.
      await route.fetch();
      return route.abort("failed");
    }
    return route.fulfill({
      status: 409,
      json: {
        title: "Conflict",
        detail: "A request already exists",
        status: 409,
      },
    });
  });
  const input = composer(page);
  await input.fill("I need 3 workers");
  await input.press("Enter");
  await page.locator("#chat-plan-day").fill(workDay(26));
  const submit = async () => {
    await page.getByRole("button", { name: "Review crew request" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("checkbox").first().check();
    await dialog.getByRole("checkbox").last().check();
    await dialog.getByRole("button", { name: "Submit request" }).click();
  };
  await submit();
  await expect(page.locator(".chat-plan")).toContainText("Could not verify");
  // Status words look the request up without closing the locked draft.
  await input.fill("My crew requests");
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText("Latest crew request");
  await expect(page.locator(".chat-plan")).toBeVisible();
  await submit();
  await expect(page.locator(".action-receipt").last()).toContainText(
    "Waiting for crew confirmation",
  );
  await expect(page.locator(".chat-plan")).toHaveCount(0);
  expect(attempts).toBe(2);
});

test("a second request for the same crew and date says one is already open", async ({
  page,
}) => {
  await open(page);
  const input = composer(page);
  const book = async () => {
    await input.fill("I need 2 workers");
    await input.press("Enter");
    await page.locator("#chat-plan-day").fill(workDay(28));
    await page.getByRole("button", { name: "Review crew request" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("checkbox").first().check();
    await dialog.getByRole("checkbox").last().check();
    await dialog.getByRole("button", { name: "Submit request" }).click();
  };
  await book();
  await expect(page.locator(".action-receipt").last()).toContainText(
    "Waiting for crew confirmation",
  );
  await book();
  // The pilot desk refuses a duplicate; "try again" could never succeed.
  await expect(page.locator(".chat-plan")).toContainText(
    "You already have a request for this crew and date.",
  );
  await expect(page.locator(".chat-plan")).not.toContainText(
    "Please try again",
  );
});
