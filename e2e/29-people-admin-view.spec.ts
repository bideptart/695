import { expect, test } from '@playwright/test';
import { installListMocks } from './people-audit/list-fixtures';
import { signedIn } from './support/api-mock';

/*
 * The admin People screen asks the server for the people the signed-in
 * administrator covers (admin_view), for both its list and its Removed tab.
 * The company Directory does not ask, so everybody stays findable there, for
 * calls and transfers. The narrowing itself is the server's
 * (server/services-104/admin-scope-hardening).
 */

test('the admin People screen asks for its scope-filtered list and Removed tab', async ({
  page,
}) => {
  const mock = await installListMocks(page, {});
  await signedIn(page);
  await page.goto('/admin-settings/people');
  await expect
    .poll(() => mock.count('/api/user/list', (c) => c.body?.admin_view === true))
    .toBeGreaterThan(0);
  await expect
    .poll(() => mock.count('/api/user/list-deleted', (c) => c.body?.admin_view === true))
    .toBeGreaterThan(0);
});

test('the company Directory still lists everybody', async ({ page }) => {
  const mock = await installListMocks(page, {});
  await signedIn(page);
  await page.goto('/directory?view=people');
  await expect.poll(() => mock.count('/api/user/list')).toBeGreaterThan(0);
  expect(mock.count('/api/user/list', (c) => c.body?.admin_view === true)).toBe(0);
});
