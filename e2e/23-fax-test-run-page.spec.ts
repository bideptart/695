import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * The fax test run, kept on the site it tests.
 *
 * It is a hand-run plan with somewhere to record each result, shown at
 * /admin-settings/fax-test-run. Three things have to hold: an administrator
 * can open it and their results are still there when they come back; nobody
 * else can; and a production site does not show it at all - it tells its
 * reader to pay with a real card.
 */

const ROUTE = '/admin-settings/fax-test-run';
const frameOf = (page: import('@playwright/test').Page) => page.frameLocator('[data-testid="fax-test-run-frame"]');

test('an administrator opens the test run, and a recorded result is still there after a reload', async ({ page }) => {
  await mockApi(page);
  await signedIn(page);
  await page.goto(ROUTE);

  const run = frameOf(page);
  await expect(run.getByRole('heading', { level: 1 })).toContainText('Fax test run');
  /* The plan grows; what matters is that it is all there, not how many. */
  await expect.poll(async () => Number(await run.locator('#tally [data-n="all"]').innerText())).toBeGreaterThan(80);
  await expect(run.locator('#tally [data-n="pass"]')).toHaveText('0');

  /* Record one result and a note. */
  await run.locator('label[data-v="pass"]', { has: run.locator('#r-SET-01-pass') }).click();
  await run.locator('#n-SET-01').fill('Build cd26f403 named on the page.');
  await expect(run.locator('#tally [data-n="pass"]')).toHaveText('1');

  await page.reload();
  const again = frameOf(page);
  await expect(again.locator('#tally [data-n="pass"]')).toHaveText('1');
  await expect(again.locator('#r-SET-01-pass')).toBeChecked();
  await expect(again.locator('#n-SET-01')).toHaveValue('Build cd26f403 named on the page.');

  /* It names nobody, and carries no full phone number: the platform's test
     line is named by its last four digits. */
  const text = await again.locator('body').innerText();
  expect(text).not.toMatch(/sushil|yadav/i);
  expect([...new Set(text.match(/\+1\d{10}/g) || [])]).toEqual([]);
  expect(text).toContain('ending 9495');
});

test('somebody who is not an administrator is refused, and is shown none of it', async ({ page }) => {
  await mockApi(page, { notAnAdmin: true });
  await signedIn(page);
  await page.goto(ROUTE);

  await expect(page.locator('[data-testid="fax-test-run-frame"]')).toHaveCount(0);
  await expect(page.getByText(/the Fax test run section/).first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Real payment');
});

test('a signed-out browser is sent to sign in', async ({ page }) => {
  await mockApi(page);
  await page.goto(ROUTE);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
});

test('a production site says the test run is not kept there', async ({ page }) => {
  await mockApi(page);
  await page.route('**/version.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ commit: 'abc', branch: 'main', environment: 'production' }) }),
  );
  await signedIn(page);
  await page.goto(ROUTE);

  await expect(page.getByTestId('fax-test-run-not-here')).toContainText('not kept on the production site');
  await expect(page.locator('[data-testid="fax-test-run-frame"]')).toHaveCount(0);
});

test('on a phone the test run fits the window', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await mockApi(page);
  await signedIn(page);
  await page.goto(ROUTE);
  await expect(frameOf(page).getByRole('heading', { level: 1 })).toBeVisible();
  const sideways = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
  expect(sideways, 'the page scrolls sideways').toBe(0);
  const inner = await page.locator('[data-testid="fax-test-run-frame"]').evaluate((frame) => {
    const doc = (frame as HTMLIFrameElement).contentDocument!;
    return Math.max(0, doc.documentElement.scrollWidth - doc.documentElement.clientWidth);
  });
  expect(inner, 'the test run scrolls sideways inside its frame').toBe(0);
});
