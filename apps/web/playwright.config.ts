import { defineConfig } from '@playwright/test';
import fs from 'node:fs';

const chromePath = '/usr/bin/google-chrome';
const executablePath = fs.existsSync(chromePath) ? chromePath : undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000',
    trace: 'on-first-retry',
    launchOptions: {
      executablePath,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    },
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'npm run start -- --port 3000',
        url: 'http://127.0.0.1:3000/start',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
