import { expect, test, type Locator, type Page } from "@playwright/test";
import { setSessionCookie } from "./pilot-session";
import { plainReply, replyBlocks, speakable } from "../src/lib/chatFormat";

type Settings = Record<string, unknown>;

// The test API has no Sarvam key: the assistant is switched on here and every answer is
// stubbed, so these tests only check what the phone does with the text.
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
  await expect(composer(page)).toBeVisible();
}

const composer = (page: Page) => page.locator(".composer textarea");
const lastAnswer = (page: Page) =>
  page.locator(".conversation .assistant").last();

async function ask(page: Page, question: string) {
  await composer(page).fill(question);
  await composer(page).press("Enter");
  await page.getByRole("button", { name: "Allow and continue" }).click();
}

// What a model may write: a heading, bold words, a "- " list and a numbered list.
const REPLY = [
  "## Soybean care",
  "Soybean needs **steady moisture** at flowering.",
  "",
  "- **Irrigation**: water every 7 to 10 days",
  "- Weed at 20 and 40 days",
  "* Watch for **yellow mosaic**",
  "",
  "1. Apply 12 kg nitrogen per acre",
  "2) Spray neem oil at 5 ml per litre",
  "",
  "Ask again if the leaves turn yellow.",
].join("\n");

const SPOKEN =
  "Soybean care. Soybean needs steady moisture at flowering. Irrigation: water every 7 to 10 days. Weed at 20 and 40 days. Watch for yellow mosaic. Apply 12 kg nitrogen per acre. Spray neem oil at 5 ml per litre. Ask again if the leaves turn yellow.";

// Markdown or a bullet that reached the voice.
function expectPlainSpeech(text: string) {
  expect(text).not.toContain("**");
  expect(text).not.toContain("#");
  expect(text).not.toContain("`");
  expect(text).not.toMatch(/(?:^|\s)[-*\u2022\u2013]\s/u);
}

async function expectFormatted(answer: Locator) {
  const reply = answer.locator(".reply-text");
  await expect(reply).toHaveAttribute("lang", "en-IN");
  await expect(reply.locator(":scope > p")).toHaveCount(2);
  await expect(reply.locator(":scope > ul")).toHaveCount(1);
  await expect(reply.locator(":scope > ol")).toHaveCount(1);
  await expect(reply.locator("ul > li")).toHaveText([
    "Irrigation: water every 7 to 10 days",
    "Weed at 20 and 40 days",
    "Watch for yellow mosaic",
  ]);
  await expect(reply.locator("ol > li")).toHaveText([
    "Apply 12 kg nitrogen per acre",
    "Spray neem oil at 5 ml per litre",
  ]);
  await expect(reply.locator("strong")).toHaveText([
    "Soybean care",
    "steady moisture",
    "Irrigation",
    "yellow mosaic",
  ]);
  // The heading stays on its own line above the sentence it introduces.
  await expect(reply.locator(":scope > p").first().locator("br")).toHaveCount(
    1,
  );
  const shown = await reply.innerText();
  for (const mark of ["**", "#", "`", "__"]) expect(shown).not.toContain(mark);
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

test("reply text becomes blocks, plain speech and plain copy text", () => {
  expect(replyBlocks(REPLY)).toEqual([
    {
      kind: "p",
      lines: [
        [{ text: "Soybean care", strong: true }],
        [
          { text: "Soybean needs " },
          { text: "steady moisture", strong: true },
          { text: " at flowering." },
        ],
      ],
    },
    {
      kind: "ul",
      start: 1,
      devanagari: false,
      items: [
        {
          lines: [
            [
              { text: "Irrigation", strong: true },
              { text: ": water every 7 to 10 days" },
            ],
          ],
          lists: [],
        },
        { lines: [[{ text: "Weed at 20 and 40 days" }]], lists: [] },
        {
          lines: [
            [{ text: "Watch for " }, { text: "yellow mosaic", strong: true }],
          ],
          lists: [],
        },
      ],
    },
    {
      kind: "ol",
      start: 1,
      devanagari: false,
      items: [
        { lines: [[{ text: "Apply 12 kg nitrogen per acre" }]], lists: [] },
        { lines: [[{ text: "Spray neem oil at 5 ml per litre" }]], lists: [] },
      ],
    },
    { kind: "p", lines: [[{ text: "Ask again if the leaves turn yellow." }]] },
  ]);
  expect(speakable(REPLY)).toBe(SPOKEN);
  expectPlainSpeech(speakable(REPLY));
  expect(plainReply(REPLY)).toBe(
    [
      "Soybean care",
      "Soybean needs steady moisture at flowering.",
      "",
      "- Irrigation: water every 7 to 10 days",
      "- Weed at 20 and 40 days",
      "- Watch for yellow mosaic",
      "",
      "1. Apply 12 kg nitrogen per acre",
      "2. Spray neem oil at 5 ml per litre",
      "",
      "Ask again if the leaves turn yellow.",
    ].join("\n"),
  );

  // Plain answers are shown and spoken exactly as written.
  for (const plain of ["Which soil type?", "Local answer", "कोणते पीक?"]) {
    expect(speakable(plain)).toBe(plain);
    expect(plainReply(plain)).toBe(plain);
  }
  // A single line break stays a line break inside the paragraph.
  expect(replyBlocks("Step 1: check.\nStep 2: water.")).toEqual([
    {
      kind: "p",
      lines: [[{ text: "Step 1: check." }], [{ text: "Step 2: water." }]],
    },
  ]);
  // Indented markers nest; a blank line between items keeps one list.
  const nested = replyBlocks(
    "1. **At sowing:**\n   - DAP 50 kg\n   - Potash 25 kg\n\n2. **At 30 days:**\n   - Urea 25 kg",
  );
  expect(nested).toHaveLength(1);
  expect(nested[0]).toMatchObject({ kind: "ol", start: 1 });
  const steps = nested[0].kind === "ol" ? nested[0].items : [];
  expect(steps.map((item) => item.lists[0]?.items.length)).toEqual([2, 1]);
  expect(
    speakable("1. **At sowing:**\n   - DAP 50 kg\n   - Potash 25 kg"),
  ).toBe("At sowing: DAP 50 kg. Potash 25 kg.");
  // The model's own numbering and digits are kept.
  expect(replyBlocks("Then:\n3. Third\n4. Fourth")[1]).toMatchObject({
    kind: "ol",
    start: 3,
  });
  const marathi = "१. पाणी द्या\n२. तण काढा";
  expect(replyBlocks(marathi)[0]).toMatchObject({
    kind: "ol",
    devanagari: true,
  });
  expect(plainReply(marathi)).toBe(marathi);
  expect(speakable(marathi)).toBe("पाणी द्या. तण काढा.");
  // Stray Markdown never shows: unpaired stars, backticks, __ and rules.
  expect(plainReply("Use **urea and `neem` __oil__\n---\n*Soon*")).toBe(
    "Use urea and neem oil\n\nSoon",
  );
  expect(plainReply("Use 2 * 3 rows")).toBe("Use 2 * 3 rows");
  // Numbers that only look like list markers stay text.
  expect(replyBlocks("2024. A dry year.\n1.5 kg per acre")).toHaveLength(1);
  // A quick-reply line the server left in place is read as words, not symbols.
  expect(speakable("Which soil? Options: loamy | sandy | clay")).toBe(
    "Which soil? Options: loamy, sandy, clay",
  );
  // A table reads row by row.
  expect(
    speakable("| Stage | Dose |\n|---|---|\n| Sowing | 50 kg DAP |"),
  ).toBe("Stage, Dose. Sowing, 50 kg DAP");
});

test("an answer shows paragraphs and lists, and is heard and copied without Markdown", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    const copied: string[] = [];
    (window as unknown as { __copied: string[] }).__copied = copied;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied.push(text);
        },
      },
    });
  });
  await open(page);
  await page.route("**/api/v1/assistant/chat", (route) =>
    route.fulfill({ json: { reply: REPLY } }),
  );
  const spoken: string[] = [];
  await page.route("**/api/v1/assistant/speak", (route) => {
    spoken.push(route.request().postDataJSON().text);
    return route.fulfill({ status: 503 });
  });
  await ask(page, "How do I look after soybean?");
  const answer = lastAnswer(page);
  await expectFormatted(answer);
  await page.screenshot({
    path: info.outputPath("formatted-answer.png"),
    animations: "disabled",
  });
  // A typed question is never read aloud by itself.
  expect(spoken).toEqual([]);
  await answer.locator(".listen").click();
  await expect.poll(() => spoken.length).toBe(1);
  expect(spoken[0]).toBe(SPOKEN);
  expectPlainSpeech(spoken[0]);
  await answer.getByRole("button", { name: "Copy" }).click();
  await expect(answer.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(
    () => (window as unknown as { __copied: string[] }).__copied,
  );
  expect(copied).toEqual([plainReply(REPLY)]);
  expect(copied[0]).toContain("\n- Weed at 20 and 40 days\n");
  expect(copied[0]).not.toContain("**");
  expect(copied[0]).not.toContain("#");
});

test("a spoken question hears the answer without Markdown", async ({
  page,
}) => {
  // An in-memory microphone; never a real one.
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
  await open(page);
  await page.route("**/api/v1/assistant/transcribe", (route) =>
    route.fulfill({ json: { transcript: "How do I look after soybean?" } }),
  );
  await page.route("**/api/v1/assistant/chat", (route) =>
    route.fulfill({ json: { reply: REPLY } }),
  );
  const spoken: string[] = [];
  await page.route("**/api/v1/assistant/speak", (route) => {
    spoken.push(route.request().postDataJSON().text);
    return route.fulfill({ status: 503 });
  });
  await page.getByRole("button", { name: "Record a question" }).click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  await page.getByRole("button", { name: /Tap to stop/ }).click();
  await expect(composer(page)).toHaveValue("How do I look after soybean?");
  await page.getByRole("button", { name: "Send" }).click();
  await expectFormatted(lastAnswer(page));
  await expect.poll(() => spoken.length).toBe(1);
  expect(spoken[0]).toBe(SPOKEN);
  expectPlainSpeech(spoken[0]);
});

test("the device voice reads the answer without Markdown", async ({ page }) => {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    class Utterance {
      text: string;
      lang = "";
      voice: unknown = null;
      onend: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    const voices = [
      {
        name: "Local",
        lang: "en-IN",
        localService: true,
        default: true,
        voiceURI: "local",
      },
    ];
    const synth = {
      speaking: false,
      pending: false,
      paused: false,
      onvoiceschanged: null,
      getVoices: () => voices,
      speak(u: Utterance) {
        spoken.push(u.text);
        setTimeout(() => u.onend?.({}), 5);
      },
      cancel() {},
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
  await open(page, { voice: false, device_voice: true });
  let hosted = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/assistant/speak")) hosted++;
  });
  await page.route("**/api/v1/assistant/chat", (route) =>
    route.fulfill({ json: { reply: REPLY } }),
  );
  await ask(page, "How do I look after soybean?");
  const answer = lastAnswer(page);
  await expectFormatted(answer);
  await answer.locator(".listen").click();
  const read = () =>
    page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
  await expect.poll(async () => (await read()).length).toBeGreaterThan(1);
  const pieces = await read();
  pieces.forEach(expectPlainSpeech);
  expect(pieces.join(" ")).toBe(SPOKEN);
  expect(hosted).toBe(0);
});

test("photo references inside list items open the viewer without taller lines", async ({
  page,
}, info) => {
  await open(page);
  await page.locator("input[type=file]").setInputFiles(await photos(page, 2));
  await page.route("**/api/v1/assistant/photos", (route) =>
    route.fulfill({
      json: {
        reply: [
          "Both leaves show water stress.",
          "",
          "- **Photo 1** has yellow edges",
          "- Photo 2 looks drier",
          "- Water both plots early",
          "",
          "1. Check Photo 2 again in a week",
        ].join("\n"),
        image_count: 2,
      },
    }),
  );
  await composer(page).fill("Which leaf is drier?");
  await page.locator(".send").click();
  await page.getByRole("button", { name: "Allow and continue" }).click();
  const answer = lastAnswer(page);
  const refs = answer.locator(".reply-text li .photo-ref");
  await expect(refs).toHaveText(["Photo 1", "Photo 2", "Photo 2"]);
  await expect(answer.locator("li strong .photo-ref")).toHaveText("Photo 1");
  await page.screenshot({
    path: info.outputPath("photo-list-answer.png"),
    animations: "disabled",
  });
  // A button inside a line is no taller than the line, so every one-line item keeps the
  // same height whether or not it mentions a photo.
  const items = await answer
    .locator(".reply-text ul > li")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  expect(Math.max(...items) - Math.min(...items)).toBeLessThan(1);
  const [height, lineHeight] = await refs
    .first()
    .evaluate((el) => [
      el.getBoundingClientRect().height,
      parseFloat(getComputedStyle(el.parentElement!).lineHeight),
    ]);
  expect(height).toBeLessThanOrEqual(lineHeight + 0.5);
  await refs.first().click();
  const viewer = page.locator("dialog.photo-viewer[open]");
  await expect(viewer).toContainText("1 / 2");
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(refs.first()).toBeFocused();
  await answer.locator("ol .photo-ref").click();
  await expect(viewer).toContainText("2 / 2");
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
});

const SCREENS = [
  { name: "320px phone", width: 320, height: 640, phone: true },
  { name: "390px phone", width: 390, height: 844, phone: true },
  { name: "desktop", width: 1280, height: 800, phone: false },
];

for (const device of SCREENS) {
  test.describe(device.name, () => {
    test.use({
      viewport: { width: device.width, height: device.height },
      hasTouch: device.phone,
      isMobile: device.phone,
    });
    test("a formatted answer fits the screen with spaced lists", async ({
      page,
    }, info) => {
      await open(page);
      await page.route("**/api/v1/assistant/chat", (route) =>
        route.fulfill({
          json: {
            reply: `${REPLY}\n\n${Array.from(
              { length: 11 },
              (_, i) => `${i + 1}. Walk row ${i + 1} and pull out the weeds`,
            ).join("\n")}`,
          },
        }),
      );
      await ask(page, "How do I look after soybean?");
      const reply = lastAnswer(page).locator(".reply-text");
      await expect(reply.locator(":scope > ol")).toHaveCount(2);
      await page.screenshot({
        path: info.outputPath(`reply-${device.width}.png`),
        animations: "disabled",
      });
      const layout = await reply.evaluate((el) => {
        const log = el.closest("[role=log]")!;
        const size = parseFloat(getComputedStyle(el).fontSize);
        const style = (selector: string) =>
          getComputedStyle(el.querySelector(selector)!);
        const lists = Array.from(el.querySelectorAll("ul, ol"));
        // A list that reaches "10." indents further, so its widest markers stay on screen.
        const markers = Array.from(
          el.querySelectorAll<HTMLElement>(":scope > ol.wide > li"),
        );
        return {
          page: document.documentElement.scrollWidth,
          log: log.scrollWidth - log.clientWidth,
          logLeft: log.getBoundingClientRect().left,
          listLeft: Math.min(
            ...lists.map((list) => list.getBoundingClientRect().left),
          ),
          wideIndent:
            Math.min(
              ...markers.map((item) => item.getBoundingClientRect().left),
            ) - el.getBoundingClientRect().left,
          size,
          gap: parseFloat(style(":scope > ul").marginTop),
          indent: parseFloat(style(":scope > ul").paddingInlineStart),
          item: parseFloat(style("ul > li + li").marginTop),
          weight: style("strong").fontWeight,
        };
      });
      expect(layout.page).toBeLessThanOrEqual(device.width);
      expect(layout.log).toBeLessThanOrEqual(0);
      expect(layout.listLeft).toBeGreaterThanOrEqual(layout.logLeft);
      expect(layout.gap).toBeCloseTo(0.6 * layout.size, 0);
      expect(layout.indent).toBeCloseTo(1.25 * layout.size, 0);
      expect(layout.item).toBeCloseTo(0.25 * layout.size, 0);
      expect(layout.wideIndent).toBeGreaterThan(1.25 * layout.size);
      expect(layout.weight).toBe("600");
    });
  });
}
