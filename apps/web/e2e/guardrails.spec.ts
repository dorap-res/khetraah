import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';

const PROTOTYPE_PATH = path.resolve(__dirname, '../../../KhetRaah_Harvest_Ledger_Prototype.html');

test.describe('KhetRaah Web Guardrails & Golden Acceptance Gates', () => {
  test('Prototype displays prominent deprecation banner blocking logic porting', async ({ page }) => {
    await page.goto(pathToFileURL(PROTOTYPE_PATH).href);
    const banner = page.getByTestId('prototype-deprecation-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/DEPRECATED VISUAL REFERENCE/i);
    await expect(banner).toContainText(/DO NOT PORT/i);
    await expect(banner).toContainText(/apps\/web/i);
  });

  test('KR-02 & KR-13: ConsentPanel blocks submission without disclosures & explicit unchecked opt-in', async ({
    page,
  }) => {
    await page.goto('/farmer');

    // Verify KR-02 Provider C infeasible & Provider B +₹300 shown
    await expect(page.getByTestId('option-provider-c')).toContainText(/Not feasible/i);
    await expect(page.getByTestId('option-provider-b')).toContainText(/\+₹300/);

    const quoteConsent = page.getByTestId('quote-consent-panel');
    const checkbox = quoteConsent.getByTestId('consent-checkbox');
    const submitBtn = quoteConsent.getByTestId('consent-submit-btn');

    // Never default checked, submission blocked initially
    await expect(checkbox).not.toBeChecked();
    await expect(submitBtn).toBeDisabled();

    // Checking opt-in alone still blocks if impacted task choice is not selected
    await checkbox.check();
    await expect(submitBtn).toBeDisabled();

    // Selecting impacted task choice enables submission
    await quoteConsent.getByTestId('impact-choice-task_labour').selectOption('KEEP_CONFIRMED');
    await expect(submitBtn).toBeEnabled();

    // Verify required disclosures, back navigation, withdrawal, and SupportButton exist
    await expect(quoteConsent.getByTestId('consent-actor-role')).toHaveText('Farmer');
    await expect(quoteConsent.getByTestId('consent-revision')).toContainText('Revision 2');
    await expect(quoteConsent.getByTestId('consent-expiry')).toContainText('IST');
    await expect(quoteConsent.getByTestId('consent-back-btn')).toBeVisible();
    await expect(quoteConsent.getByTestId('consent-support-btn')).toBeVisible();
    await expect(quoteConsent.getByTestId('consent-withdraw-btn')).toBeVisible();

    // Submit transitions machine status to AWAITING_PROVIDER (never auto-confirmed)
    await submitBtn.click();
    await expect(page.getByTestId('farmer-machine-status')).toHaveAttribute(
      'data-status',
      'AWAITING_PROVIDER'
    );

    // KR-13: Finance consent panel must stay blocked when no approved regulated partner exists
    const financeConsent = page.getByTestId('finance-consent-panel');
    await financeConsent.getByTestId('consent-checkbox').check();
    await expect(financeConsent.getByTestId('consent-submit-btn')).toBeDisabled();
    await expect(financeConsent.getByTestId('consent-missing-list')).toContainText(
      /Regulated partner approval/i
    );
  });

  test('Dual-party completion: MeterAttendanceReview and PlanSummary separate booking, ack, and actual paid', async ({
    page,
  }) => {
    await page.goto('/farmer');

    // Initially: Forecast ₹4,940, Committed ₹2,240 (labour only), Actual paid ₹0
    await expect(page.getByTestId('plan-forecast-box')).toHaveText('₹4,940');
    await expect(page.getByTestId('plan-committed-box')).toHaveText('₹2,240');
    await expect(page.getByTestId('plan-actual-paid-box')).toHaveText('₹0');

    // Step 1: Booking acceptance updates Committed to ₹4,940, Actual paid stays ₹0
    await page.getByTestId('btn-accept-booking').click();
    await expect(page.getByTestId('plan-committed-box')).toHaveText('₹4,940');
    await expect(page.getByTestId('plan-actual-paid-box')).toHaveText('₹0');
    await expect(page.getByTestId('btn-confirm-payment')).toBeDisabled();

    // Step 2a: Provider-only acknowledgement leaves status PARTIAL_COMPLETION and payment disabled
    await page.getByTestId('btn-provider-ack').click();
    await expect(page.getByTestId('completion-status-badge')).toHaveAttribute(
      'data-status',
      'PARTIAL_COMPLETION'
    );
    await expect(page.getByTestId('btn-confirm-payment')).toBeDisabled();
    await expect(page.getByTestId('plan-actual-paid-box')).toHaveText('₹0');

    // Step 2b: Farmer acknowledgement completes dual-party ack; payment still separate
    await page.getByTestId('btn-farmer-ack').click();
    await expect(page.getByTestId('completion-status-badge')).toHaveAttribute(
      'data-status',
      'COMPLETED'
    );
    await expect(page.getByTestId('btn-confirm-payment')).toBeEnabled();
    await expect(page.getByTestId('plan-actual-paid-box')).toHaveText('₹0');

    // Step 3: Separate payment confirmation updates Actual paid to ₹2,700
    await page.getByTestId('btn-confirm-payment').click();
    await expect(page.getByTestId('plan-actual-paid-box')).toHaveText('₹2,700');
  });

  test('KR-04: Offline mode blocks mutations across farmer, help, provider, and ops with retryable IndexedDB drafts', async ({
    page,
  }) => {
    // 1. Farmer route offline draft + stale revision + retry
    await page.goto('/farmer');
    await page.getByTestId('toggle-offline-btn').click();
    await expect(page.getByTestId('offline-notice')).toContainText(/Draft not sent/i);

    // Direct consent submit is blocked while offline
    const quoteConsent = page.getByTestId('quote-consent-panel');
    await quoteConsent.getByTestId('impact-choice-task_labour').selectOption('KEEP_CONFIRMED');
    await quoteConsent.getByTestId('consent-checkbox').check();
    await expect(quoteConsent.getByTestId('consent-submit-btn')).toBeDisabled();

    // Save non-sensitive draft to IndexedDB
    await page.getByTestId('save-offline-quote-draft-btn').click();
    const draftCard = page.getByTestId('outbox-draft-CONFIRM_REPLACEMENT_QUOTE').first();
    await expect(draftCard.getByTestId('draft-status-label')).toContainText(/Draft not sent/i);
    const idempotencyKey = await draftCard.getByTestId('draft-idempotency-key').textContent();
    expect(idempotencyKey?.length).toBeGreaterThan(5);

    // Bump quote revision while offline, reconnect, and verify retry forces review
    await page.getByTestId('bump-quote-revision-btn').click();
    await page.getByTestId('toggle-offline-btn').click();
    await draftCard.getByTestId('retry-draft-btn').click();
    await expect(draftCard.getByTestId('draft-status-label')).toContainText(
      /Quote revision expired · review required/i
    );
    await expect(page.getByTestId('offline-status-message')).toContainText(/Review updated quote/i);

    // Logout clears local IndexedDB drafts
    await page.getByTestId('outbox-logout-clear').click();
    await expect(page.getByTestId('outbox-draft-list')).toHaveCount(0);

    // 2. Help route offline draft
    await page.goto('/farmer/help');
    await page.getByTestId('toggle-offline-btn').click();
    await page.getByTestId('help-issue-input').fill('Need coordinator callback');
    await page.getByTestId('help-submit-btn').click();
    await expect(page.getByTestId('outbox-draft-CREATE_HELP_TICKET').first()).toContainText(
      /Draft not sent/i
    );
    await expect(page.getByTestId('help-submitted-count')).toHaveCount(0);

    // 3. Provider route offline mutation block & draft
    await page.goto('/provider');
    await page.getByTestId('toggle-offline-btn').click();
    await expect(page.getByTestId('btn-accept-booking')).toBeDisabled();
    await expect(page.getByTestId('btn-provider-accept-intake')).toBeDisabled();
    await page.getByTestId('provider-offline-draft-btn').click();
    await expect(page.getByTestId('outbox-draft-PROVIDER_ACCEPT_SLOT').first()).toContainText(
      /Draft not sent/i
    );

    // 4. Ops route offline mutation block & draft
    await page.goto('/ops');
    await page.getByTestId('toggle-offline-btn').click();
    await expect(page.getByTestId('btn-ops-verify-repository-receipt')).toBeDisabled();
    await page.getByTestId('queue-action-KR-1043').click();
    await expect(page.getByTestId('outbox-draft-RECORD_QUALIFIED_SOIL_REVIEW').first()).toContainText(
      /Draft not sent/i
    );
  });

  test('KR-10, KR-11 & KR-12: Semantic evidence badges, open evidence metric, and warehouse role boundaries', async ({
    page,
  }) => {
    // Ops desk: verify NEEDS_CORRECTION and SOURCE_UNAVAILABLE render warning severity & count in open evidence metric
    await page.goto('/ops');
    await expect(page.getByTestId('metric-open-evidence')).toContainText('2');
    await expect(page.getByTestId('evidence-status-KR-1043')).toHaveAttribute(
      'data-severity',
      'warning'
    );
    await expect(page.getByTestId('evidence-status-KR-1044')).toHaveAttribute(
      'data-severity',
      'warning'
    );

    // Ops authorized repository verification transitions receipt to RECEIPT_VERIFIED
    await expect(page.getByTestId('receipt-status-badge')).toHaveAttribute(
      'data-status',
      'INTAKE_ACCEPTED'
    );
    await page.getByTestId('btn-ops-verify-repository-receipt').click();
    await expect(page.getByTestId('receipt-status-badge')).toHaveAttribute(
      'data-status',
      'RECEIPT_VERIFIED'
    );
    await expect(page.getByTestId('receipt-reference')).toContainText('ENWR-KR-2027-000142');

    // Provider route: intake acceptance works, and NO official receipt verification action is exposed
    await page.goto('/provider');
    await expect(page.getByTestId('btn-ops-verify-repository-receipt')).toHaveCount(0);
    await page.getByTestId('btn-provider-accept-intake').click();
    await expect(page.getByTestId('receipt-status-badge')).toHaveAttribute(
      'data-status',
      'INTAKE_ACCEPTED'
    );
    await expect(page.getByTestId('receipt-status-badge')).not.toHaveAttribute(
      'data-severity',
      'verified'
    );
    await expect(page.getByTestId('receipt-unverified-note')).toBeVisible();
    await expect(page.getByTestId('btn-ops-verify-repository-receipt')).toHaveCount(0);
  });

  test('KR-20 Accessibility: 320px viewport at 200% text zoom has no horizontal overflow and 48px touch targets', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });

    for (const route of ['/farmer', '/farmer/help', '/provider', '/ops']) {
      await page.goto(route);
      // Simulate 200% text zoom
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

      const overflow = await page.evaluate(() => {
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        };
      });
      expect(
        overflow.scrollWidth,
        `Horizontal overflow detected on ${route} at 320px / 200% zoom`
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);

      // Verify primary interactive buttons meet >= 48px touch target height
      const smallButtons = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button, a.btn, a.nav-link'));
        return buttons
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && rect.height < 48;
          })
          .map((el) => ({ text: el.textContent?.trim(), height: el.getBoundingClientRect().height }));
      });
      expect(smallButtons, `Buttons under 48px on ${route}`).toEqual([]);
    }
  });
});
