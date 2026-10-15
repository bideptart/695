import { test, expect } from '@playwright/test';
import { mockApi, signedIn } from '../support/api-mock';

/* At 375px wide no Company Rules section may scroll sideways, and at the
   owner's 1366x615 the Save button stays in view. */
const SECTIONS = ['phone-rules', 'greetings', 'voicemail', 'emergency-address', 'holidays', 'calling', 'messaging', 'policies', 'break-reasons', 'duty-policy', 'campaign-timers', 'alerts', 'security', 'profile-fields', 'caller-id-name', 'change-log', 'desk-phone-settings'];

test('no section scrolls sideways at 375px', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 375, height: 800 });
  await mockApi(page);
  await signedIn(page);
  for (const s of SECTIONS) {
    await page.goto(`/admin-settings/company/${s}`);
    await expect(page.getByRole('heading', { name: 'Company Rules', level: 1 })).toBeVisible();
    await page.waitForTimeout(800);
    const over = await page.evaluate(() => {
      const wide: string[] = [];
      const panel = document.querySelector('.cr-frame');
      const limit = document.documentElement.clientWidth + 1;
      panel?.querySelectorAll<HTMLElement>('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width && r.right > limit && !el.closest('.cr-tblwrap, .cr-tabs, [data-x-scroll]')) wide.push(`${el.tagName.toLowerCase()}.${el.className}`.slice(0, 80));
      });
      return { page: document.documentElement.scrollWidth > limit, wide: wide.slice(0, 5) };
    });
    expect({ section: s, ...over }).toEqual({ section: s, page: false, wide: [] });
  }
});

test('Save settings stays in view at 1366x615', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 615 });
  await mockApi(page);
  await signedIn(page);
  for (const s of ['phone-rules', 'alerts', 'security']) {
    await page.goto(`/admin-settings/company/${s}`);
    await page.locator('.cr-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(page.getByRole('button', { name: 'Save settings' })).toBeInViewport();
  }
});
