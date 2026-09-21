import { test, expect } from '@playwright/test';
import { mockApi, signedIn, OTHER_UUID } from './support/api-mock';

/* Journey 7: bring back somebody who was removed, when their extension is gone.

   Removing somebody is a soft delete and Restore brings them back on their old
   extension — but that extension is NOT held for them, so inside the 72 hours
   it can be given to somebody else. The C12 restore service refuses with 409
   EXTENSION_TAKEN_SINCE_REMOVAL, names who holds it now, and offers the next
   free one. This is the screen half.

   The point of the last test is that the offer can go stale between being made
   and being taken. Showing the same number again would ask the same question
   forever. */

const openRestore = async (page: import('@playwright/test').Page) => {
  await page.goto('/directory?view=people');
  await page.getByRole('tab', { name: /Removed/ }).or(page.getByRole('button', { name: /Removed/ })).first().click();
  const row = page.locator('tr', { hasText: 'Grace Hopper' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Restore Grace Hopper' }).click();
};

test('CONTROL: a restore the server accepts sends no extension at all', async ({ page }) => {
  // Without this the two tests below would also pass on a screen that always
  // asks the server to move somebody.
  const api = await mockApi(page);
  await signedIn(page);
  await openRestore(page);

  await page.getByRole('button', { name: 'Restore', exact: true }).click();

  await expect.poll(() => api.count(`/api/user/restore/${OTHER_UUID}`)).toBe(1);
  expect(api.lastBody(`/api/user/restore/${OTHER_UUID}`)).toBeNull();
});

test('offers the next free extension when the old one has been taken', async ({ page }) => {
  const api = await mockApi(page, { extensionTakenOnRestore: { next: '2014' } });
  await signedIn(page);
  await openRestore(page);

  await page.getByRole('button', { name: 'Restore', exact: true }).click();

  // The refusal is the server's, so the request was really made.
  await expect.poll(() => api.count(`/api/user/restore/${OTHER_UUID}`)).toBe(1);

  await expect(page.getByText('That extension is taken')).toBeVisible();
  await expect(
    page.getByText("Grace Hopper's old extension 2001 now belongs to Cy Reed. Restore Grace Hopper on 2014 instead?"),
  ).toBeVisible();
  // Nothing has happened yet, and the screen says so.
  await expect(page.getByText(/Nothing has been restored yet/)).toBeVisible();

  // The button names the number it will use, so nobody finds out afterwards.
  await page.getByRole('button', { name: 'Restore on 2014' }).click();

  await expect.poll(() => api.count(`/api/user/restore/${OTHER_UUID}`)).toBe(2);
  expect(api.lastBody(`/api/user/restore/${OTHER_UUID}`)).toEqual({ use_next_free_extension: true });
  await expect(page.getByText('That extension is taken')).toHaveCount(0);
});

test('a stale offer is shown once and never loops', async ({ page }) => {
  // 2014 goes too, between the offer and the acceptance.
  const api = await mockApi(page, { extensionTakenOnRestore: { next: '2014', staysTaken: true } });
  await signedIn(page);
  await openRestore(page);

  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restore on 2014' })).toBeVisible();
  await page.getByRole('button', { name: 'Restore on 2014' }).click();

  await expect.poll(() => api.count(`/api/user/restore/${OTHER_UUID}`)).toBe(2);
  // THE POINT: the same number is not offered a second time.
  await expect(page.getByRole('button', { name: 'Restore on 2014' })).toHaveCount(0);
  await expect(page.getByText('That extension is taken')).toHaveCount(0);
  // And it stays that way rather than the dialog reappearing a moment later.
  await page.waitForTimeout(1500);
  await expect(page.getByRole('button', { name: 'Restore on 2014' })).toHaveCount(0);
  expect(api.count(`/api/user/restore/${OTHER_UUID}`)).toBe(2);
});
