import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn, TOKEN, VALID_OTP } from './support/api-mock';

/*
 * The payment step, and a flag left behind.
 *
 * An unfinished sign-up is held at the payment step, and the browser remembers
 * that with a flag (`ucaas-payment-required`). Nothing but the payment ever
 * removed it. After a sign-up abandoned there - the tab closed, the person
 * gone - the NEXT person to sign in on that browser, with an account paid for
 * years, was sent to the payment step of a sign-up that was not theirs, with
 * no way out.
 *
 * Both directions: a paid account is not held by somebody else's flag, and an
 * unpaid sign-up is not let through.
 */

const FLAG = 'ucaas-payment-required';
const flagOf = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), FLAG);
const leaveAStaleFlag = (page: Page) => page.evaluate((key) => window.localStorage.setItem(key, 'true'), FLAG);

test('a paid account is not sent to the payment step by a flag an abandoned sign-up left in the browser', async ({ page }) => {
  await mockApi(page, { companyInfo: { payment_verified: true, payment_status: 1 } });
  await signedIn(page);
  await leaveAStaleFlag(page);
  await page.goto('/dashboard');

  await expect(page.getByRole('button', { name: 'Ada Lovelace', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard/);
  /* And the flag is gone, so it holds nobody else either. */
  await expect.poll(() => flagOf(page)).toBeNull();
});

test('signing in with a paid account removes the flag an earlier sign-up left', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/');
  await leaveAStaleFlag(page);

  await page.getByPlaceholder('Enter Your Email').fill('owner@example.invalid');
  await page.getByPlaceholder('Enter Your Password').fill('CorrectHorse1!');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible();
  const boxes = page.locator('input[type="tel"]');
  await boxes.first().click();
  await page.keyboard.type(VALID_OTP, { delay: 30 });

  await expect.poll(() => page.evaluate(() => window.localStorage.getItem('ucaas-public-token')), { timeout: 20_000 }).toBe(TOKEN);
  expect(api.count('/api/verify-otp')).toBe(1);
  /* Signed in, on a signed-in screen (behind the first-visit welcome), and
     not at the payment step. */
  await expect(page.getByRole('heading', { name: 'Welcome to UCAAS!' })).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page).not.toHaveURL(/get-started/);
  expect(await flagOf(page)).toBeNull();
});

test.describe('an unpaid sign-up is still held', () => {
  test('with the flag, when the server does not say the company is paid', async ({ page }) => {
    await mockApi(page);
    await signedIn(page);
    await leaveAStaleFlag(page);
    await page.goto('/dashboard');

    await expect(page).toHaveURL(/\/get-started\?step=payment/, { timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Ada Lovelace', exact: true })).toHaveCount(0);
    expect(await flagOf(page)).toBe('true');
  });

  test('with the flag, when the server says it is unpaid', async ({ page }) => {
    await mockApi(page, { companyInfo: { payment_verified: false, payment_status: 0 } });
    await signedIn(page);
    await leaveAStaleFlag(page);
    await page.goto('/dashboard');

    await expect(page).toHaveURL(/\/get-started\?step=payment/, { timeout: 20_000 });
    expect(await flagOf(page)).toBe('true');
  });

  test('and with no flag at all, on the server\'s word alone', async ({ page }) => {
    await mockApi(page, { companyInfo: { payment_verified: false, payment_status: 0 } });
    await signedIn(page);
    await page.goto('/dashboard');

    await expect(page).toHaveURL(/\/get-started\?step=payment/, { timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Ada Lovelace', exact: true })).toHaveCount(0);
  });
});
