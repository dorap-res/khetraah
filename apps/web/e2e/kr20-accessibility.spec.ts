import { expect, test } from '@playwright/test';

const FARMER_ROUTES = [
  '/start',
  '/home',
  '/plan',
  '/assistant',
  '/requests/br_labour_01',
  '/quotes/q_machine_2',
  '/soil/soil_demo_01',
  '/seed/seed_demo_01',
  '/warehouse/wh_demo_01',
  '/finance/fin_demo_01',
  '/support',
  '/profile',
];

const VIEWPORT_WIDTHS = [320, 360, 390];

for (const width of VIEWPORT_WIDTHS) {
  test(`KR-20: all 12 farmer routes pass ${width}px @ 200% zoom, >=48px targets, and semantics`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });

    for (const route of FARMER_ROUTES) {
      await page.goto(route, { waitUntil: 'networkidle' });

      // Simulate 200% text zoom (KR-20)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });

      // Wait for layout settle
      await page.waitForTimeout(50);

      // 1. Zero horizontal overflow
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow on ${route} at ${width}px @ 200% zoom: scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth}`,
      ).toBeLessThanOrEqual(overflow.innerWidth + 1);

      // 2. Semantic landmarks & heading presence
      await expect(page.locator('main#main-content')).toBeVisible();
      await expect(page.locator('nav[aria-label="Farmer navigation"]')).toBeVisible();
      const h1Count = await page.locator('h1').count();
      expect(h1Count, `Missing <h1> on ${route}`).toBeGreaterThanOrEqual(1);

      // 3. No autoplay audio/video on load
      const mediaPlaying = await page.evaluate(() => {
        const media = Array.from(document.querySelectorAll('audio, video')) as HTMLMediaElement[];
        return media.some((el) => !el.paused);
      });
      expect(mediaPlaying, `Autoplaying media detected on ${route}`).toBe(false);

      // 4. Touch targets >= 48px height on visible interactive controls (excluding sr-only)
      // Reset zoom to 100% for physical CSS pixel touch-target check
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '100%';
      });
      const smallControls = await page.evaluate(() => {
        const els = Array.from(
          document.querySelectorAll('button, a.kr-btn, a.kr-appnav-link, select, input:not([type="checkbox"]):not(.sr-only)'),
        );
        const failures: string[] = [];
        for (const el of els) {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          if (rect.height < 47.5) {
            failures.push(`${el.tagName}("${el.textContent?.trim().slice(0, 30)}") height=${rect.height.toFixed(1)}`);
          }
        }
        return failures;
      });
      expect(smallControls, `Controls < 48px on ${route} at ${width}px`).toEqual([]);
    }
  });
}
