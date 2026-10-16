import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * Directory › Locations › New location.
 *
 * 1. The browser's saved-address fill types into the Country, State and City
 *    pick-lists without choosing anything, so the form held no value and every
 *    box turned red. A fill now chooses the option it names.
 * 2. The save carried is_default and extension_prefix, which the server's
 *    strict validator refuses ('"is_default" is not allowed'), so no location
 *    could be created or edited. The mock below refuses the same way.
 */

/* default-api validators/SiteValidator.js, the keys it accepts. */
const ACCEPTED = [
  'name',
  'address',
  'state',
  'city',
  'country',
  'postal_code',
  'caller_id_type',
  'caller_id_name',
  'timezone',
];

type Saved = { body: Record<string, unknown> };

async function open(page: Page): Promise<Saved[]> {
  await page.setViewportSize({ width: 1366, height: 625 });
  await mockApi(page, {
    planFeatures: {
      account_setting: {
        access: {
          USER: { action: { view: true, add: true, edit: true, delete: true } },
          ROLE: { action: { view: true, add: true, edit: true, delete: true } },
          SITE: { action: { view: true, add: true, edit: true, delete: true } },
        },
        action: { view: true, edit: true },
      },
    },
  });
  const saved: Saved[] = [];
  await page.route('**/api/site/upsert**', (route) => {
    const body = (route.request().postDataJSON() || {}) as Record<string, unknown>;
    saved.push({ body });
    const extra = Object.keys(body).find((key) => !ACCEPTED.includes(key));
    if (extra) {
      return route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, message: `"${extra}" is not allowed` }),
      });
    }
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { message: 'Record inserted successfully.', result: { uuid: 'site-new', ...body } },
      }),
    });
  });
  await signedIn(page);
  await page.goto('/directory?view=locations');
  await page.getByRole('button', { name: 'New location' }).first().click();
  await expect(page.getByText('General Location Info')).toBeVisible();
  return saved;
}

/* What a browser's address fill does: set the text and fire `input`, without
   focusing the box and without choosing from the list. */
async function browserFills(page: Page, token: string, text: string) {
  await page.evaluate(
    ([autocomplete, value]) => {
      const box = document.querySelector(`[autocomplete="${autocomplete}"]`) as
        | HTMLInputElement
        | HTMLTextAreaElement
        | null;
      if (!box) throw new Error(`no box with autocomplete="${autocomplete}"`);
      const proto =
        box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(box, value);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [token, text],
  );
}

const field = (page: Page, label: string) =>
  page.locator('div.flex.flex-col.gap-1\\.5', { has: page.getByText(label, { exact: true }) }).first();

test('a saved address filled by the browser chooses the country, state and city', async ({ page }) => {
  await open(page);
  await page.getByPlaceholder('Enter name').fill('Queens office');

  await browserFills(page, 'street-address', '123 Main Street, Astoria, NY 11106, United States of America');
  await browserFills(page, 'country-name', 'United States');
  await browserFills(page, 'address-level1', 'NY');
  await browserFills(page, 'address-level2', 'New York');
  await browserFills(page, 'postal-code', '11106');

  await expect(field(page, 'Country').locator('[class*="singleValue"]')).toHaveText('United States');
  await expect(field(page, 'State').locator('[class*="singleValue"]')).toHaveText('New York');
  await expect(field(page, 'City').locator('[class*="singleValue"]')).toHaveText('New York');
  await expect(field(page, 'Timezone').locator('[class*="singleValue"]')).toHaveText(/America\//);
  /* No list is left open over the form, and no typed-but-unchosen text is
     left in any box. */
  await expect(page.locator('.custom-react-select__menu')).toHaveCount(0);
  for (const token of ['country-name', 'address-level1', 'address-level2']) {
    await expect(page.locator(`[autocomplete="${token}"]`)).toHaveValue('');
  }

  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await expect(page.locator('.react-select-error')).toHaveCount(0);
  await expect(page.getByText('General Location Info')).toHaveCount(0);
});

test('a filled state that is not in that country leaves the box empty and says so', async ({ page }) => {
  await open(page);
  await page.getByPlaceholder('Enter name').fill('Singapore office');
  await browserFills(page, 'street-address', '1 Raffles Place');
  await browserFills(page, 'country-name', 'SG');
  await browserFills(page, 'address-level1', 'Queens');

  await expect(field(page, 'Country').locator('[class*="singleValue"]')).toHaveText('Singapore');
  await expect(page.locator('[autocomplete="address-level1"]')).toHaveValue('');
  await expect(field(page, 'State').locator('[class*="singleValue"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await expect(page.getByText('General Location Info')).toBeVisible();
  await expect(field(page, 'State').locator('.react-select-error')).toHaveCount(1);
});

test('typing in the country box still filters and waits for a choice', async ({ page }) => {
  await open(page);
  await page.locator('[autocomplete="country-name"]').click();
  await page.keyboard.type('Indi');
  await expect(page.getByRole('option', { name: 'India', exact: true })).toBeVisible();
  await expect(field(page, 'Country').locator('[class*="singleValue"]')).toHaveCount(0);
  await page.getByRole('option', { name: 'India', exact: true }).click();
  await expect(field(page, 'Country').locator('[class*="singleValue"]')).toHaveText('India');
});

test('the extension prefix waits until the location exists', async ({ page }) => {
  await open(page);
  await expect(page.locator('input[name="extension_prefix"]')).toBeDisabled();
});

test('creating the location sends only what the server accepts', async ({ page }) => {
  const saved = await open(page);
  await page.getByPlaceholder('Enter name').fill('Queens office');
  await browserFills(page, 'street-address', '123 Main Street, Astoria');
  await browserFills(page, 'country-name', 'United States');
  await browserFills(page, 'address-level1', 'New York');
  await browserFills(page, 'address-level2', 'New York City');
  await browserFills(page, 'postal-code', '11106');

  /* Walk the steps. The middle ones may be offered or not, depending on what
     the (mocked) server can store; skipping the emergency address is one tick. */
  for (let step = 0; step < 5; step += 1) {
    const create = page.getByRole('button', { name: 'Create office' });
    if (await create.isVisible()) break;
    const skip = page.locator('#emergency_skip');
    if ((await skip.count()) && !(await skip.isChecked())) await skip.click();
    await page.getByRole('button', { name: 'Save & Continue' }).click();
  }
  await page.getByRole('button', { name: 'Create office' }).click();

  await expect.poll(() => saved.length).toBe(1);
  const body = saved[0].body;
  expect(Object.keys(body).filter((key) => !ACCEPTED.includes(key))).toEqual([]);
  expect(body).toMatchObject({
    name: 'Queens office',
    country: 'United States',
    state: 'New York',
    city: 'New York City',
    postal_code: '11106',
  });
  await expect(page.getByText('is not allowed')).toHaveCount(0);
});
