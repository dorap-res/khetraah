import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const CORE_ROUTES = [
  '/start',
  '/home',
  '/plan',
  '/assistant',
  '/quotes/quote_machine_b',
  '/soil/soil_1',
  '/warehouse/wh_1',
  '/inbox',
  '/calendar',
  '/queue',
  '/review',
  '/audit',
];

async function applyTextZoom200(page: Page) {
  await page.addStyleTag({
    content: 'html { font-size: 200% !important; }',
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${contextLabel}: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function assertMinimumTouchTargets(page: Page, contextLabel: string) {
  const violations = await page.evaluate(() => {
    const selector = 'button, a[href], input:not([type="hidden"]), select, textarea';
    const elements = Array.from(document.querySelectorAll<HTMLElement>(selector));
    const bad: Array<{ tag: string; text: string; width: number; height: number }> = [];

    for (const el of elements) {
      if (el.classList.contains('kr-skip-link')) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;

      if (rect.width < 47.5 || rect.height < 47.5) {
        bad.push({
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || el.getAttribute('aria-label') || el.id || '').trim().slice(0, 40),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        });
      }
    }
    return bad;
  });

  expect(
    violations,
    `Touch target < 48x48px on ${contextLabel}: ${JSON.stringify(violations)}`,
  ).toEqual([]);
}

async function assertNoClippedText(page: Page, contextLabel: string) {
  const clipped = await page.evaluate(() => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>('h1, h2, h3, button, a[href]'));
    const issues: Array<{ tag: string; text: string; scrollWidth: number; clientWidth: number }> = [];
    for (const el of elements) {
      if (el.classList.contains('kr-skip-link')) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (style.overflowX === 'hidden' && el.scrollWidth > el.clientWidth + 2) {
        issues.push({
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || '').trim().slice(0, 40),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        });
      }
    }
    return issues;
  });

  expect(clipped, `Clipped text detected on ${contextLabel}: ${JSON.stringify(clipped)}`).toEqual([]);
}

test.describe('KR-20 Field UX & Accessibility Gates', () => {
  for (const viewport of [
    { width: 320, height: 640 },
    { width: 360, height: 740 },
  ]) {
    test(`zero overflow, zero clipped text, and >=48px targets at ${viewport.width}px and 200% text zoom`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);

      for (const route of CORE_ROUTES) {
        await page.goto(route, { waitUntil: 'networkidle' });
        await assertNoHorizontalOverflow(page, `${route} @ ${viewport.width}px (100%)`);
        await assertMinimumTouchTargets(page, `${route} @ ${viewport.width}px (100%)`);

        await applyTextZoom200(page);
        await assertNoHorizontalOverflow(page, `${route} @ ${viewport.width}px (200% zoom)`);
        await assertNoClippedText(page, `${route} @ ${viewport.width}px (200% zoom)`);
        await assertMinimumTouchTargets(page, `${route} @ ${viewport.width}px (200% zoom)`);
      }
    });
  }

  test('axe-core passes with zero serious/critical violations across English, Hindi, and Marathi', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });

    const locales: Array<{ code: 'en' | 'hi' | 'mr'; buttonText: string }> = [
      { code: 'en', buttonText: 'English' },
      { code: 'hi', buttonText: 'हिन्दी' },
      { code: 'mr', buttonText: 'मराठी' },
    ];

    for (const loc of locales) {
      await page.goto('/start', { waitUntil: 'networkidle' });
      await page.locator('header').getByRole('button', { name: loc.buttonText }).click();
      await expect(page.locator('html')).toHaveAttribute('lang', loc.code);

      for (const route of ['/start', '/home', '/plan', '/assistant', '/quotes/quote_machine_b', '/queue']) {
        await page.goto(route, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('lang', loc.code);

        const results = await new AxeBuilder({ page }).analyze();
        const seriousOrCritical = results.violations.filter(
          (v) => v.impact === 'serious' || v.impact === 'critical',
        );
        expect(
          seriousOrCritical,
          `axe-core violations on ${route} (${loc.code}): ${JSON.stringify(
            seriousOrCritical.map((v) => ({ id: v.id, impact: v.impact, help: v.help })),
          )}`,
        ).toEqual([]);
      }
    }
  });

  test('VoiceInput requires explicit consent, shows timer/stop/cancel, allows editing and offline retry', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/assistant', { waitUntil: 'networkidle' });

    const startBtn = page.getByRole('button', { name: /Start voice recording/i });
    const stopBtn = page.getByRole('button', { name: /Stop recording/i });
    const cancelBtn = page.getByRole('button', { name: /Cancel recording/i });

    // Must not auto-record; start button disabled until explicit consent checkbox is checked.
    await expect(startBtn).toBeDisabled();
    await expect(stopBtn).toBeDisabled();

    await page.getByLabel(/explicit consent to use my microphone/i).check();
    await expect(startBtn).toBeEnabled();

    await startBtn.click();
    await expect(stopBtn).toBeEnabled();
    await expect(cancelBtn).toBeEnabled();
    await expect(page.getByTestId('voice-timer')).toContainText('00:');

    await stopBtn.click();
    const transcriptBox = page.getByLabel(/Editable request transcript/i);
    await expect(transcriptBox).not.toHaveValue('');
    await transcriptBox.fill('Need rotavator on Friday afternoon for East field.');

    // Simulate offline to verify retry path
    await page.getByRole('button', { name: /Simulate offline/i }).click();
    await expect(page.getByTestId('offline-notice').first()).toBeVisible();
    await page.getByRole('button', { name: /Save and review draft/i }).click();
    await expect(page.getByRole('button', { name: /Retry upload/i })).toBeVisible();

    // Go back online and retry
    await page.getByRole('button', { name: /Go online/i }).click();
    await page.getByRole('button', { name: /Retry upload/i }).click();
    await expect(page.getByText(/Draft saved locally/i)).toBeVisible();
  });

  test('Offline mode shows persistent role=alert OfflineNotice and disables quote confirmation', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/quotes/quote_machine_b', { waitUntil: 'networkidle' });

    const consentCheckbox = page.locator('#kr-quote-consent-checkbox');
    const confirmBtn = page.getByRole('button', { name: /Request Provider B/i });

    await expect(confirmBtn).toBeDisabled();
    await consentCheckbox.check();
    await expect(confirmBtn).toBeEnabled();

    await page.getByRole('button', { name: /Simulate offline/i }).click();
    const offlineAlert = page.getByTestId('offline-notice').first();
    await expect(offlineAlert).toBeVisible();
    await expect(offlineAlert).toHaveAttribute('role', 'alert');
    await expect(confirmBtn).toBeDisabled();
  });

  test('Operational tables switch to responsive card fallback below 690px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/queue', { waitUntil: 'networkidle' });

    const rowDisplay = await page.locator('.kr-table tr').nth(1).evaluate((el) => {
      return window.getComputedStyle(el).display;
    });
    expect(rowDisplay).toBe('block');
    await assertNoHorizontalOverflow(page, '/queue card fallback @ 320px');
  });
});
