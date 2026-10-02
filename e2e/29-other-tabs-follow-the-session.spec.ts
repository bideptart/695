import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mockApi, signedIn, TOKEN } from './support/api-mock';

/*
 * The other tabs.
 *
 * Storage is shared between the tabs of one browser, and the session token is
 * in it. Signing out in one tab used to take the token from under the others,
 * which went on showing the person's screens; signing in as somebody else in
 * one tab left the others sending the new person's token while showing the
 * first person's state.
 *
 * A tab that holds a session now reloads when the token it was using is no
 * longer the one in storage. These open two pages in one browser context -
 * two tabs of one browser - and change the session in one of them.
 */

const twoTabs = async (context: BrowserContext): Promise<[Page, Page]> => {
  const first = await context.newPage();
  const second = await context.newPage();
  for (const page of [first, second]) await mockApi(page);
  await signedIn(first);
  await first.goto('/dashboard');
  await second.goto('/admin-settings/people');
  for (const page of [first, second]) await expect(page.getByRole('button', { name: 'Ada Lovelace', exact: true })).toBeVisible();
  /* Something only a reload removes: a mark on the page itself. */
  await second.evaluate(() => { (window as any).__beforeTheChange = true; });
  return [first, second];
};

test('signing out in one tab takes the other tab to the sign-in page', async ({ context }) => {
  const [first, second] = await twoTabs(context);
  await expect(second.getByText('Grace Hopper').first()).toBeVisible();

  await first.getByRole('button', { name: 'Ada Lovelace', exact: true }).click();
  await first.getByText('Sign out', { exact: true }).click();
  await expect(first.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });

  /* The other tab was never touched. */
  await expect(second.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });
  await expect(second.getByText('Grace Hopper')).toHaveCount(0);
  await expect(second.getByRole('button', { name: 'Ada Lovelace', exact: true })).toHaveCount(0);
  expect(await second.evaluate(() => (window as any).__beforeTheChange)).toBeUndefined();
});

test('another session taking this one\'s place reloads the tab, so it never carries on under a token it did not start with', async ({ context }) => {
  const [first, second] = await twoTabs(context);

  /* Somebody else signs in on the first tab: the token in storage is theirs now. */
  await first.evaluate(() => window.localStorage.setItem('ucaas-public-token', 'another-persons-token'));

  /* Asked while the page may be half way through reloading. */
  await expect
    .poll(() => second.evaluate(() => (window as any).__beforeTheChange).catch(() => 'reloading'), { timeout: 20_000 })
    .toBeUndefined();
  /* It came back up from storage as it is now, not from what it held in memory. */
  await expect(second.getByRole('button', { name: 'Ada Lovelace', exact: true })).toBeVisible({ timeout: 20_000 });
  expect(await second.evaluate(() => window.localStorage.getItem('ucaas-public-token'))).toBe('another-persons-token');
});

test('a change to anything else in storage, or the same token written again, reloads nothing', async ({ context }) => {
  const [first, second] = await twoTabs(context);

  await first.evaluate((token) => {
    window.localStorage.setItem('mcm-theme', 'dark');
    window.localStorage.setItem('ucaas-public-token', token);
    window.localStorage.setItem('some-other-key', 'x');
    window.localStorage.removeItem('some-other-key');
  }, TOKEN);
  await second.waitForTimeout(2_000);

  expect(await second.evaluate(() => (window as any).__beforeTheChange)).toBe(true);
  await expect(second.getByRole('button', { name: 'Ada Lovelace', exact: true })).toBeVisible();
});

test('a tab that is not signed in is left alone when another tab signs in', async ({ context }) => {
  const first = await context.newPage();
  const second = await context.newPage();
  for (const page of [first, second]) await mockApi(page);
  await second.goto('/');
  await expect(second.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
  await second.getByPlaceholder('Enter Your Email').fill('half-typed@example.invalid');
  await second.evaluate(() => { (window as any).__beforeTheChange = true; });

  await signedIn(first);
  await first.goto('/dashboard');
  await expect(first.getByRole('button', { name: 'Ada Lovelace', exact: true })).toBeVisible();
  await second.waitForTimeout(2_000);

  /* What was being typed is still there. */
  expect(await second.evaluate(() => (window as any).__beforeTheChange)).toBe(true);
  await expect(second.getByPlaceholder('Enter Your Email')).toHaveValue('half-typed@example.invalid');
});
