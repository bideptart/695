import { test, expect } from '@playwright/test';
import { mockApi, signedIn, refusal, OTHER_UUID, OWNER_ROLE_UUID } from './support/api-mock';

/* Journey 3 of 6: change a person's role.
   The refusal is the one the build plan says has never been exercised: the
   SERVER says no, and the screen has to show what it said. */

const openChangeRole = async (page: import('@playwright/test').Page) => {
  await page.goto('/admin-settings/people');
  const row = page.locator('tr', { hasText: 'Grace Hopper' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Actions for Grace Hopper' }).click();
  /* The row menu portals out of the table's horizontal scroll box, which was
     clipping it and handing its top items' clicks to the toolbar above. So it
     is no longer inside the <tr>, and its accessible name - not its position in
     the DOM - is what ties it to the right person. */
  const menu = page.getByRole('menu', { name: 'Actions for Grace Hopper' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Change role' }).click();
  await expect(page.getByRole('heading', { name: 'Change role' })).toBeVisible();
};

test('changes a role and sends what the screen showed', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await openChangeRole(page);

  await page.getByRole('radiogroup').getByText('ACCOUNT_OWNER', { exact: true }).click();
  await expect(page.getByText('Selected:')).toContainText('ACCOUNT_OWNER');
  /* Admin › People's dialog confirms before it sends (the owner's prototype). */
  await page.getByRole('dialog').getByRole('button', { name: 'Change role', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, change role' }).click();

  await expect.poll(() => api.count('/api/user/assign-role-bulk-users')).toBe(1);
  expect(api.lastBody('/api/user/assign-role-bulk-users')).toEqual({
    role_uuid: OWNER_ROLE_UUID,
    users: [OTHER_UUID],
  });
});

test('shows the server refusal when a role change is not allowed', async ({ page }) => {
  const message = 'Only an account owner may grant account owner.';
  const api = await mockApi(page, {
    refuse: {
      '/api/user/assign-role-bulk-users': refusal(message, 'account_setting.access.USER.action.edit'),
    },
  });
  await signedIn(page);
  await openChangeRole(page);

  await page.getByRole('radiogroup').getByText('ACCOUNT_OWNER', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Change role', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, change role' }).click();

  // The request WAS made - the refusal is the server's, not a greyed-out button.
  await expect.poll(() => api.count('/api/user/assign-role-bulk-users')).toBe(1);
  await expect(page.getByText(message).first()).toBeVisible();
  // And the dialog is still open, so nothing looks like it saved.
  await expect(page.getByRole('heading', { name: 'Change role' })).toBeVisible();
});
