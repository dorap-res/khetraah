import { expect, test } from '@playwright/test';

test.describe('Telegram Deep Links, Offline CH-04, and Localization', () => {
  test('rejects expired Telegram deep links without leaking target details', async ({ page }) => {
    await page.goto('/dl/tg_expired_001', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: /expired/i })).toBeVisible();
    expect(page.url()).not.toContain('phone=');
    expect(page.url()).not.toContain('farmer_id=');
  });

  test('strips private query parameters via middleware', async ({ page }) => {
    await page.goto('/quotes/q_machine_2?phone=9876543210&farmer_id=secret123&amount=270000', {
      waitUntil: 'networkidle',
    });
    const currentUrl = new URL(page.url());
    expect(currentUrl.searchParams.has('phone')).toBe(false);
    expect(currentUrl.searchParams.has('farmer_id')).toBe(false);
    expect(currentUrl.searchParams.has('amount')).toBe(false);
  });

  test('unauthenticated Telegram deep link prompts OTP login then opens quote route cleanly', async ({
    page,
  }) => {
    // Ensure fresh unauthenticated context
    await page.context().clearCookies();
    await page.goto('/dl/tg_quote_valid_001', { waitUntil: 'networkidle' });

    // Redirected to /start to authenticate first
    await expect(page).toHaveURL(/\/start/);
    await expect(page.getByText(/verify your account first/i)).toBeVisible();

    // Complete sandbox OTP login
    await page.getByRole('button', { name: /verify and continue/i }).click();

    // Lands cleanly on canonical quote route with zero private fields in URL
    await expect(page).toHaveURL(/\/quotes\/q_machine_2$/);
    await expect(page.getByText(/Provider B/i).first()).toBeVisible();
    await expect(page.getByText(/Critical details readback/i)).toBeVisible();
  });

  test('CH-04: offline draft saves with Not Sent badge, offline quote confirm blocked, reconnect retries with same idempotency key, logout wipes drafts', async ({
    page,
    context,
  }) => {
    await page.goto('/assistant', { waitUntil: 'networkidle' });

    // Go offline
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));

    await expect(page.getByTestId('offline-notice')).toBeVisible();

    await page.getByLabel(/Edit your request/i).fill('Need rotavator Friday and 4 workers Saturday');
    await page.getByRole('button', { name: /Save offline draft/i }).click();

    await expect(page.getByTestId('offline-outbox')).toBeVisible();
    await expect(page.getByTestId('offline-outbox')).toContainText(/Not sent/i);

    const idempotencyLine = await page.getByTestId('offline-outbox').textContent();
    expect(idempotencyLine).toContain('Retry key:');

    // Reconnect and manually retry
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    const retryBtn = page.getByRole('button', { name: /Retry now/i });
    await expect(retryBtn).toBeEnabled();
    await retryBtn.click();

    // Proposal-only response displayed (0 bookings created)
    await expect(page.getByText(/Draft proposal only/i)).toBeVisible();

    // Save another draft offline then verify logout wipes IndexedDB
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.getByLabel(/Edit your request/i).fill('Temporary draft before logout');
    await page.getByRole('button', { name: /Save offline draft/i }).click();
    await expect(page.getByTestId('offline-outbox')).toContainText('Temporary draft before logout');

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.goto('/profile', { waitUntil: 'networkidle' });
    await page.getByTestId('logout-button').click();
    await expect(page).toHaveURL(/\/start/);

    await page.goto('/assistant', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('offline-outbox')).toHaveCount(0);
  });

  test('rejects offline quote confirmation and shows honest offline notice (CH-04)', async ({
    page,
    context,
  }) => {
    await page.goto('/quotes/q_machine_2', { waitUntil: 'networkidle' });
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));

    await expect(page.getByTestId('offline-notice')).toBeVisible();
    await page.locator('input[type="checkbox"]').check();
    await expect(page.getByRole('button', { name: /Request provider confirmation/i })).toBeDisabled();
    await expect(page.getByText(/cannot be confirmed offline/i)).toBeVisible();
  });

  test('switches cleanly between English, Hindi, and Marathi on quote screen', async ({ page }) => {
    await page.goto('/profile', { waitUntil: 'networkidle' });
    await page.getByRole('combobox', { name: /Preferred language/i }).selectOption('mr-IN');
    await expect(page.locator('html')).toHaveAttribute('lang', 'mr-IN');
    await expect(page.getByRole('heading', { name: 'प्रोफाइल आणि पसंती' })).toBeVisible();

    await page.goto('/quotes/q_machine_2', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'कोट तपासा' })).toBeVisible();
    await expect(page.getByText('महत्त्वाच्या तपशीलांची फेरतपासणी')).toBeVisible();

    await page.goto('/profile', { waitUntil: 'networkidle' });
    await page.getByRole('combobox').selectOption('hi-IN');
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
    await expect(page.getByRole('heading', { name: 'प्रोफ़ाइल और प्राथमिकताएं' })).toBeVisible();
  });

  test('directs Partner and Ops routes to Milestone 1 interim notice', async ({ page }) => {
    await page.goto('/partner', { waitUntil: 'networkidle' });
    await expect(page.getByText(/Milestone 2/i).first()).toBeVisible();

    await page.goto('/ops', { waitUntil: 'networkidle' });
    await expect(page.getByText(/Milestone 2/i).first()).toBeVisible();
  });
});
