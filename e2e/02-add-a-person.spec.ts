import { test, expect } from '@playwright/test';
import { mockApi, signedIn, refusal, type Recorder } from './support/api-mock';

/* Journey 2 of 6: add a person.
   The wizard is two steps when the company has a spare seat and four when it
   has to sell one, and the four-step path ends in Stripe's own card fields.
   These tests take the spare-seat path deliberately: driving Stripe Elements
   would be testing Stripe, not this product. The paid path is NOT covered
   here, and that is a gap, not an omission. */

const fillPerson = async (page: import('@playwright/test').Page) => {
  await page.goto('/admin-settings/people');
  await page.getByRole('button', { name: 'Add people' }).click();

  const dialog = page.getByRole('dialog');
  const location = dialog.locator('.mcm-invite-loc input[role="combobox"]');
  await location.click();
  await location.fill('Head');
  await page.keyboard.press('Enter');
  await dialog.getByPlaceholder('First name').fill('Katherine');
  await dialog.getByPlaceholder('Last name').fill('Johnson');
  await dialog.getByPlaceholder('name@company.com').fill('katherine@example.invalid');
  await dialog.getByPlaceholder('Extension').fill('1234');
  return dialog;
};

const submit = async (dialog: import('@playwright/test').Locator, api: Recorder) => {
  await dialog.getByRole('button', { name: 'Save & Continue' }).last().click();
  const add = dialog.getByRole('button', { name: /^Add \d+ person/ });
  await expect(add).toBeEnabled();
  await add.click();
  await expect.poll(() => api.count('/api/user/add-member'), { timeout: 20_000 }).toBe(1);
};

test('adds a person and sends exactly what was typed', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  const dialog = await fillPerson(page);

  // The platform is asked about the address before the wizard will move on.
  await expect.poll(() => api.count('/api/user/validate')).toBeGreaterThan(0);
  await submit(dialog, api);

  const body = api.lastBody('/api/user/add-member') as any;
  expect(body.site_uuid).toBe('site-1');
  expect(body.users).toHaveLength(1);
  expect(body.users[0]).toMatchObject({
    first_name: 'Katherine',
    last_name: 'Johnson',
    email: 'katherine@example.invalid',
    extension: '1234',
  });
});

test('shows the server refusal when adding a person is not allowed', async ({ page }) => {
  const message = 'You do not have permission to add people.';
  const api = await mockApi(page, {
    refuse: { '/api/user/add-member': refusal(message, 'account_setting.access.USER.action.add') },
  });
  await signedIn(page);
  const dialog = await fillPerson(page);
  await submit(dialog, api);

  // Refused by the server after a real request - not hidden behind a grey button.
  await expect(page.getByText(message).first()).toBeVisible();
});
