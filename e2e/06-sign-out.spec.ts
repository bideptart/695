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

/* Sign out used to remove the token and one other key, and leave whatever
   else the portal had stored for the person in the browser for the next
   person to find. Everything goes now except what belongs to the device
   (src/lib/sign-out-storage.ts). */
test('signing out forgets what the portal stored for the person, and keeps what belongs to the device', async ({ page }) => {
  await mockApi(page);
  await signedIn(page);
  await page.evaluate(() => {
    /* the person's */
    window.localStorage.setItem('floatchat.messenger.conversationListFilters', '{"inbox":"7"}');
    window.localStorage.setItem('mcm.notifications.hidden.aaaaaaaa-0000-0000-0000-000000000001', '["n1"]');
    window.localStorage.setItem('mcm-directory-favourites', '["person:bbbbbbbb-0000-0000-0000-000000000002"]');
    window.localStorage.setItem('mcm.pendingNumberPurchases.v1', '[{"didNumber":"+16146359495","startedAt":1}]');
    window.localStorage.setItem('a-key-no-rule-was-written-for', 'x');
    window.sessionStorage.setItem('a-draft', 'half a message');
    /* the device's */
    window.localStorage.setItem('mcm-theme', 'dark');
    window.localStorage.setItem('ucaas-device-id', 'device-1');
  });
  await openAvatarMenu(page);
  await page.getByText('Sign out', { exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });
  const left = await page.evaluate(() => ({
    local: Object.keys(window.localStorage).sort(),
    draft: window.sessionStorage.getItem('a-draft'),
  }));
  expect(left.local).not.toContain('ucaas-public-token');
  expect(left.local).not.toContain('floatchat.messenger.conversationListFilters');
  expect(left.local.filter((key) => key.startsWith('mcm.notifications.hidden.'))).toEqual([]);
  expect(left.local).not.toContain('mcm-directory-favourites');
  expect(left.local).not.toContain('mcm.pendingNumberPurchases.v1');
  expect(left.local).not.toContain('a-key-no-rule-was-written-for');
  expect(left.draft).toBeNull();
  expect(left.local).toContain('mcm-theme');
  expect(left.local).toContain('ucaas-device-id');
});

test('a signed-out browser cannot reach a screen by typing its address', async ({ page }) => {
  await mockApi(page);
  // No signedIn() here: this is the control for the test above.
  await page.goto('/admin-settings/people');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
});
