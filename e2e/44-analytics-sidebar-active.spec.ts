import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * The Analytics menu lights exactly one place: the page you are on. A parent
 * page (All reports) is not lit while a sibling under it is open, and a folded
 * product shows that the open page is inside it.
 */

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

const menu = (page: import('@playwright/test').Page) => page.getByRole('complementary', { name: 'Analytics menu' });

test('Library: only the open page is lit, never All reports as well', async ({ page }) => {
  await mockApi(page, { planFeatures: PLAN });
  await signedIn(page);
  for (const [path, name] of [
    ['/analytics/library/saved', 'My saved views'],
    ['/analytics/library/scheduled', 'Scheduled & exports'],
    ['/analytics/library', 'All reports'],
  ] as const) {
    await page.goto(path);
    const lit = menu(page).locator('a.ab-link.on');
    await expect(lit).toHaveCount(1);
    await expect(lit).toContainText(name);
  }
});

test('a folded product shows the open page is inside it; open, its name is in the accent', async ({ page }) => {
  await mockApi(page, { planFeatures: PLAN });
  await signedIn(page);
  await page.goto('/analytics/phone/live');
  const phone = menu(page).locator('.ab-prod.here');
  await expect(phone).toHaveCount(1);
  await expect(phone).toContainText('Business Phone');
  await expect(phone).toHaveClass(/open/);
  await expect(menu(page).locator('a.ab-link.on')).toContainText('Calls & presence');

  const button = phone.locator('button.ab-pbtn');
  const washOpen = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
  await button.click();
  await expect(phone).not.toHaveClass(/open/);
  const washFolded = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(washFolded).not.toBe(washOpen);
  expect(washFolded).not.toBe('rgba(0, 0, 0, 0)');
  const bar = await button.evaluate((el) => getComputedStyle(el, '::before').width);
  expect(bar).toBe('3px');
  /* Other products stay plain. */
  await expect(menu(page).locator('.ab-prod:not(.here) button.ab-pbtn').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});
