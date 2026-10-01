import { expect, test } from '@playwright/test';
import { FAX_LINE, mockApi, signedIn } from './support/api-mock';

/*
 * Who gets fax.
 *
 * A fax line is bought for one person, and having one is what lets them fax.
 * The portal used to read a tick-box in the role instead ("send fax"), which
 * most roles do not have - so a line could be bought for somebody who then had
 * no Fax tab to use it from, and no Inbox in the rail to find it in.
 */

test('somebody with a fax line gets the Fax tab, whatever their role says', async ({ page }) => {
  await mockApi(page, { fax: { threads: 2, planWithoutFax: true } });
  await signedIn(page);
  await page.goto('/inbox');

  await expect(page.getByText('Fax number')).toBeVisible();
  await expect(page.locator('.mcm-row').first()).toBeVisible();
  /* And they can start a fax from it. */
  await page.locator('.mcm-col-head').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Send New Fax' }).click();
  await expect(page.locator('.mcm-addr').first()).toContainText(FAX_LINE);
});

test('somebody with a fax line has Inbox in the navigation', async ({ page }) => {
  await mockApi(page, { fax: { planWithoutFax: true } });
  await signedIn(page);
  await page.goto('/inbox');
  await expect(page.getByText('Fax number')).toBeVisible();
  await expect(page.getByRole('link', { name: /Inbox/ }).first()).toBeVisible();
});

test('somebody with no fax line and no fax in their role gets no Fax tab', async ({ page }) => {
  const api = await mockApi(page, { fax: { noLines: true, planWithoutFax: true } });
  await signedIn(page);
  await page.goto('/inbox');
  /* The question was asked - that is how the portal knows there is no line. */
  await expect.poll(() => api.count('/api/fax/did/number/assigned')).toBeGreaterThan(0);
  await expect(page.getByText('Fax number')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Fax' })).toHaveCount(0);
});

test('the person a fax line is bought for is sent with the hold on the number', async ({ page }) => {
  const api = await mockApi(page, { fax: { numbersOnOffer: 6 } });
  await signedIn(page);
  await page.goto('/admin-settings/people');
  await page.getByRole('button', { name: /actions for Grace Hopper/i }).click();
  await page.getByRole('menuitem', { name: 'Add a fax line' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
  await dialog.getByRole('button', { name: 'Continue to payment' }).click();
  /* Only what is on offer is searched for, and the chosen number is the one held. */
  await expect.poll(() => api.count('/api/fax/reserve-did-number')).toBe(1);
  expect(api.lastBody('/api/fax/available-did-numbers')).toMatchObject({ country_code: 'US', number_type: 'local' });
  expect(api.lastBody('/api/fax/reserve-did-number')).toEqual({ did_number: '+12125550100' });
});
