import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * Numbers › Identities & addresses › Add identity.
 *
 * The proof and supporting-document types come from the number supplier. When
 * the supplier refused our key, the portal printed its raw reply
 * ('Axios Error: {"status":401,...,"ip_address":"104.131.68.96"}') and "Add New"
 * was grey with nothing said. Now the refusal is a sentence, the form says why
 * a document cannot be added yet and offers "Try again", and once the types
 * load "Add New" adds a row whose "Remove" does not submit the form.
 */

const RAW = 'Axios Error: {"status":401,"data":[{"msg":"The provided API-KEY is invalid."}],"ip_address":"104.131.68.96"}';

const open = async (page: Page) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  await mockApi(page, { fax: {} });
  const state = { supplierUp: false, creates: 0 };
  const answer = (rows: unknown[]) => (route: any) =>
    state.supplierUp
      ? route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: { message: 'ok', result: { rows } } }),
        })
      : route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ success: false, message: RAW }) });
  await page.route('**/api/identity/proof/types', answer([{ id: 'pt-1', name: 'Passport' }, { id: 'pt-2', name: 'Driving licence' }]));
  await page.route('**/api/identity/supporting/document/templates', answer([{ id: 'sd-1', name: 'Utility bill' }]));
  await page.route('**/api/identity/create', (route) => {
    state.creates += 1;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { result: { rows: {} } } }) });
  });
  await signedIn(page);
  await page.goto('/admin-settings/numbers/identities');
  await page.getByRole('button', { name: 'Add identity' }).first().click();
  return state;
};

test('a refused supplier key is said in words, and the form says why a proof cannot be added', async ({ page }) => {
  await open(page);
  await expect(page.getByText(/Our number supplier did not accept our request/).first()).toBeVisible();
  await expect(page.getByText(/104\.131|API-KEY|Axios Error/)).toHaveCount(0);
  await expect(page.getByText('The proof types could not be loaded from our number supplier', { exact: false })).toBeVisible();
  await expect(
    page.getByText('The supporting document types could not be loaded from our number supplier', { exact: false }),
  ).toBeVisible();
});

test('"Try again" loads the types, then "Add New" adds a row and "Remove" does not submit', async ({ page }) => {
  const state = await open(page);
  await expect(page.getByText('The proof types could not be loaded', { exact: false })).toBeVisible();
  state.supplierUp = true;
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(page.getByText('The proof types could not be loaded', { exact: false })).toHaveCount(0);

  const addNew = page.getByRole('button', { name: 'Add New' }).first();
  await expect(addNew).toBeEnabled();
  await addNew.click();
  await expect(page.getByText('Select Document').first()).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).first().click();
  await expect(page.getByText('Select Document')).toHaveCount(0);
  expect(state.creates).toBe(0);
});
