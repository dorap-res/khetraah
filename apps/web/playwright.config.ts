import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

function resolveChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  if (process.env.CI) {
    return undefined;
  }
  const candidates = [
    '/usr/bin/google-chrome',
    '/opt/ms-playwright/chromium-1255/chrome-linux64/chrome',
    '/opt/ms-playwright/chromium-1255/chrome-linux/chrome',
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

const executablePath = resolveChromiumExecutable();
const port = Number(process.env.KR20_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    launchOptions: executablePath
      ? {
          executablePath,
          args: ['--no-sandbox', '--disable-dev-shm-usage'],
        }
      : {
          args: ['--no-sandbox', '--disable-dev-shm-usage'],
        },
  },
  webServer: {
    command: `npx next start --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/start`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
