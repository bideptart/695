import { expect, test } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/* Admin hub › People in the left menu. "How access works" and "Default
   permissions" were taken out of the menu on request; their pages still open
   from a link or the step strip on Roles. */

test('the People section of the left menu lists its remaining screens only', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  await mockApi(page, {});
  await signedIn(page);
  await page.goto('/admin-settings/people');
  const menu = page.getByRole('region', { name: 'People' });
  await expect(menu.getByText('Roles', { exact: true })).toBeVisible();
  await expect(menu.getByText('Admin scope', { exact: true })).toBeVisible();
  await expect(menu.getByText('Authentication', { exact: true })).toBeVisible();
  await expect(menu.getByText('How access works', { exact: true })).toHaveCount(0);
  await expect(menu.getByText('Default permissions', { exact: true })).toHaveCount(0);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${process.env.WHEN || 'run'}-people-menu.png` });
});

test('both pages still open from a direct link', async ({ page }) => {
  await mockApi(page, {});
  await signedIn(page);
  for (const path of ['/admin-settings/access-control', '/admin-settings/default-permissions']) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(path));
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
  }
});
