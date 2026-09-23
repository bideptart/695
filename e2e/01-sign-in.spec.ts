import { test, expect } from '@playwright/test';
import { mockApi, TOKEN, VALID_OTP } from './support/api-mock';

/* Journey 1 of 6: sign in.
   Since 18 Sep every user gets a login OTP, so the journey is two steps, and
   the refusal is the wrong code. */

/* The dialog verifies itself the moment six digits are in
   (src/pages/signup/otp-verification.tsx: "Auto-verify when 6 digits are
   entered"), so there is no Verify button left to click by the time typing
   finishes. Typing IS the submit. */
const typeOtp = async (page: import('@playwright/test').Page, code: string) => {
  const boxes = page.locator('input[type="tel"]');
  await expect(boxes.first()).toBeVisible();
  await boxes.first().click();
  await page.keyboard.type(code, { delay: 30 });
};

test('signs in with a password and the login OTP', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/');

  await page.getByPlaceholder('Enter Your Email').fill('owner@example.invalid');
  await page.getByPlaceholder('Enter Your Password').fill('CorrectHorse1!');
  await page.getByRole('button', { name: 'Sign In' }).click();

  // The OTP step is the product's own words, not a heading we invented.
  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible();
  expect(api.count('/api/login')).toBe(1);
  expect(api.count('/api/send-otp')).toBe(1);

  await typeOtp(page, VALID_OTP);

  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('ucaas-public-token')), { timeout: 20_000 })
    .toBe(TOKEN);
  expect(api.lastBody('/api/verify-otp')).toMatchObject({ otp: VALID_OTP });
});

test('refuses a wrong OTP and does not sign anyone in', async ({ page }) => {
  const api = await mockApi(page, { otpAttemptsRemaining: 2 });
  await page.goto('/');

  await page.getByPlaceholder('Enter Your Email').fill('owner@example.invalid');
  await page.getByPlaceholder('Enter Your Password').fill('CorrectHorse1!');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible();

  await typeOtp(page, '000000');
  await expect.poll(() => api.count('/api/verify-otp')).toBe(1);

  // The refusal: still on the code step, and no session was created.
  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('ucaas-public-token'))).toBeNull();
});
