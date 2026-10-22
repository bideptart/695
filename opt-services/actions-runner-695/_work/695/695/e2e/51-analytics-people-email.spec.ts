import { expect, test } from '@playwright/test';
import { OTHER_UUID } from './support/api-mock';
import { open } from './support/people-world';

/*
 * Analytics › People and the person page show each person's e-mail address
 * (owner request 22 Oct 2026): on the People row, in the search, in the export
 * columns, and in the person page's header next to Ext / Group / Office.
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

test('People: each row shows the e-mail, and the search finds a person by it', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/people');
  const table = page.getByTestId('people-table');
  const grace = table.locator(`tr[data-person="${OTHER_UUID}"]`);
  await expect(grace).toContainText('grace@example.invalid');
  await expect(grace).toContainText('Sales · London · Ext 1002');

  await page.getByRole('searchbox', { name: 'Find a person' }).fill('grace@example');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table.locator('tbody tr').first()).toContainText('Grace Hopper');
});

test('person page: the header shows the e-mail next to Ext, Group and Office', async ({ page }) => {
  await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}`);
  const email = page.getByTestId('person-email');
  await expect(email).toContainText('E-mail');
  await expect(email).toContainText('grace@example.invalid');
  const box = await email.boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(1366);
});
