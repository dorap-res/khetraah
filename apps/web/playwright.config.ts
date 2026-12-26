import { defineConfig } from "@playwright/test";
import fs from "fs";

const chromePath = fs.existsSync("/usr/bin/google-chrome")
  ? "/usr/bin/google-chrome"
  : undefined;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:3100",
    headless: true,
    launchOptions: chromePath
      ? {
          executablePath: chromePath,
          args: ["--no-sandbox", "--disable-setuid-sandbox"],
        }
      : {
          args: ["--no-sandbox", "--disable-setuid-sandbox"],
        },
  },
  webServer: {
    command: "npx next start --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100/start",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
