import { test, expect } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/* Journey 6 of 6: sign out.
   This journey has no refusal path - nobody is ever told they may not leave -
   so the second test is the other half that matters: the session really is
   gone afterwards, not merely hidden. */

const openAvatarMenu = async (page: import('@playwright/test').Page) => {
  await page.goto('/dashboard');
  // The avatar labels itself with the signed-in person's name (header/index.tsx).
  const avatar = page.getByRole('button', { name: 'Ada Lovelace' });
  await expect(avatar).toBeVisible();
  await avatar.click();
};

test('signs out and tells the server', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await openAvatarMenu(page);

  await page.getByText('Sign out', { exact: true }).click();

  await expect.poll(() => api.count('/api/logout'), { timeout: 20_000 }).toBe(1);
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('ucaas-public-token')), { timeout: 20_000 })
    .toBeNull();
});

test('a signed-out browser cannot reach a screen by typing its address', async ({ page }) => {
  await mockApi(page);
  // No signedIn() here: this is the control for the test above.
  await page.goto('/admin-settings/people');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
});
