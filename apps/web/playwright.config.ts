import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3100);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${port}`;
const systemChrome =
  process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : "/usr/bin/google-chrome";
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ??
  (existsSync(systemChrome) ? systemChrome : undefined);

export default defineConfig({
  testDir: "./e2e",
  outputDir: "test-results",
  reporter: "list",
  timeout: 30_000,
  use: {
    baseURL,
    browserName: "chromium",
    headless: true,
    launchOptions: {
      executablePath,
      args: ["--no-sandbox"],
    },
  },
  webServer: [
    {
      command:
        "python -m uvicorn khetraah_api.main:app --host 127.0.0.1 --port 8080",
      url: "http://127.0.0.1:8080/health/live",
      // Never inherit hosted credentials or a local model from a developer's shell.
      env: {
        APP_ENV: "test",
        // Nor from a developer's .env.
        KHETRAAH_ENV_FILE: "",
        SARVAM_API_KEY: "",
        KHETRAAH_AI_PROVIDER: "sarvam",
        KHETRAAH_CAPACITY_KEY: "",
        OLLAMA_MODEL: "",
        // Machine voices differ; tests opt in to device speech explicitly.
        KHETRAAH_DEVICE_VOICE: "0",
      },
      reuseExistingServer: false,
    },
    {
      command: `npx next start --hostname 127.0.0.1 --port ${port}`,
      url: baseURL,
      // Merged over process.env. Keep the session settings the API above uses, not .env's.
      env: { KHETRAAH_ENV_FILE: "" },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
