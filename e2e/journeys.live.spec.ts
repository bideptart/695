import { test, expect } from '@playwright/test';

/*
 * The opt-in live project. It runs against a REAL site with REAL credentials
 * and it skips itself entirely when they are not in the environment, because a
 * browser test that quietly passes against nothing is worse than no test.
 *
 *   BASE_URL=https://unified.mycountrymobile.com \
 *   E2E_EMAIL=... E2E_PASSWORD=... E2E_MASTER_OTP=... \
 *   npx playwright test --project=live
 *
 * WHY A MASTER OTP. Since 18 Sep every user gets a login OTP, so there is no
 * password-only path to automate. The Security -> Master OTP admin setting is
 * the supported way in; without it this file cannot sign in and says so rather
 * than pretending. Turnstile is skipped on localhost only, so the live run is
 * against the real widget - which is why this project stops at sign-in and the
 * five journeys after it are the mocked project's job.
 *
 * NOTHING HERE WRITES. It signs in, proves it is signed in, and signs out.
 * Adding a person or changing a role on a live tenant is not something a test
 * suite gets to decide to do.
 */
const BASE_URL = process.env.BASE_URL;
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const MASTER_OTP = process.env.E2E_MASTER_OTP;
const ready = Boolean(BASE_URL && EMAIL && PASSWORD && MASTER_OTP);

test.skip(!ready, 'live run needs BASE_URL, E2E_EMAIL, E2E_PASSWORD and E2E_MASTER_OTP');

test('signs in and out of the real site', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Enter Your Email').fill(EMAIL as string);
  await page.getByPlaceholder('Enter Your Password').fill(PASSWORD as string);

  /* On the real site the Sign In button only appears once Turnstile has issued
     a token, so waiting for the button IS waiting for the captcha. */
  const signIn = page.getByRole('button', { name: 'Sign In' });
  await expect(signIn).toBeVisible({ timeout: 60_000 });
  await signIn.click();

  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible({ timeout: 30_000 });
  const boxes = page.locator('input[type="tel"]');
  await boxes.first().click();
  await page.keyboard.type(MASTER_OTP as string, { delay: 50 });

  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('ucaas-public-token')), { timeout: 60_000 })
    .not.toBeNull();

  const avatar = page.locator('header [data-slot="popover-trigger"]').last();
  await avatar.click();
  await page.getByText('Sign out', { exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('ucaas-public-token')), { timeout: 60_000 })
    .toBeNull();
});

test('a wrong code is refused on the real site', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Enter Your Email').fill(EMAIL as string);
  await page.getByPlaceholder('Enter Your Password').fill(PASSWORD as string);
  const signIn = page.getByRole('button', { name: 'Sign In' });
  await expect(signIn).toBeVisible({ timeout: 60_000 });
  await signIn.click();

  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible({ timeout: 30_000 });
  const boxes = page.locator('input[type="tel"]');
  await boxes.first().click();
  await page.keyboard.type('000000', { delay: 50 });

  // Still on the code step, and still nobody signed in.
  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('ucaas-public-token'))).toBeNull();
});
