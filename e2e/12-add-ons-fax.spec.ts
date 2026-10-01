import { expect, test, type Page } from '@playwright/test';
import { FAX_CATALOGUE_ROW, FAX_NUMBER_ROW, VOICE_NUMBER_ROW, mockApi, refusal, signedIn } from './support/api-mock';

/*
 * Internet fax on the Add-ons page.
 *
 * Fax is not ordered from this page: a fax line is a number, bought for one
 * person, and it costs what that number costs. The server's catalogue row for
 * it carries `price: 0`, which is an empty column and not an offer.
 *
 * So the card has to say how fax IS bought, how many lines the company has,
 * and where to get one - and must never put a nought, or "Not available yet",
 * beside something people are buying today.
 */

const TOLL_FREE_ROW = {
  id: 'toll-free',
  name: 'Toll-free number',
  price: 12,
  setup_fee: 0,
  per: 'number',
  max_qty: 0,
  purchasable: false,
  reason: 'Bought on the Numbers page, where the number itself is chosen.',
};

const card = (page: Page, title: string) =>
  page.locator('section.mcm-setcard', { has: page.getByRole('heading', { name: title, exact: true }) });

const openAddOns = async (page: Page, options: Parameters<typeof mockApi>[1] = {}) => {
  const api = await mockApi(page, {
    addonCatalogue: [FAX_CATALOGUE_ROW, TOLL_FREE_ROW],
    numbers: [FAX_NUMBER_ROW, VOICE_NUMBER_ROW],
    ...options,
  });
  await signedIn(page);
  await page.goto('/admin-settings/billing/add-ons');
  await expect(card(page, 'Internet fax')).toBeVisible();
  return api;
};

test('Internet fax is shown as bought with the number, with no price of nought', async ({ page }) => {
  await openAddOns(page);
  const fax = card(page, 'Internet fax');

  await expect(fax).toContainText('Bought with the number');
  await expect(fax).toContainText('Bought per fax number, one number for one person');
  await expect(fax.getByTestId('addon-price-words')).toHaveText('Priced with the number');

  /* No figure anywhere on the card: not the server's 0, not an invented one. */
  await expect(fax).not.toContainText('$');
  await expect(fax).not.toContainText('0.00');
  /* And it is on sale, so it does not wear the words for things that are not. */
  await expect(fax).not.toContainText('Not available yet');
  await expect(fax).not.toContainText('Not on sale');

  /* The server's reason for not selling it here, as the server words it. */
  await expect(fax).toContainText(FAX_CATALOGUE_ROW.reason);
});

test('the card counts the fax lines the company has and leads to where one is added', async ({ page }) => {
  await openAddOns(page);
  const fax = card(page, 'Internet fax');

  await expect(fax).toContainText('Fax lines on this account: 1 fax line');
  await expect(fax).toContainText('choose Add a fax line');

  await fax.getByRole('link', { name: 'Add a fax line' }).click();
  await expect(page).toHaveURL(/\/admin-settings\/people$/);
});

test('a company with no fax line is told "None yet"', async ({ page }) => {
  await openAddOns(page, { numbers: [VOICE_NUMBER_ROW] });
  await expect(card(page, 'Internet fax')).toContainText('Fax lines on this account: None yet');
});

test('when the numbers cannot be read the card says so, and does not say "None yet"', async ({ page }) => {
  await openAddOns(page, { refuse: { '/api/numbers/list': refusal('The numbers service is unavailable.', undefined, 500) } });
  const fax = card(page, 'Internet fax');
  await expect(fax).toContainText('Fax lines on this account: Could not be counted just now');
  await expect(fax).not.toContainText('None yet');
  /* The rest of the card does not depend on the count. */
  await expect(fax.getByRole('link', { name: 'Add a fax line' })).toBeVisible();
});

test('CONTROL: an add-on with a real price still shows it', async ({ page }) => {
  await openAddOns(page);
  await expect(card(page, 'Toll-free number')).toContainText('$12.00');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('the fax card fits the page and its button can be reached', async ({ page }) => {
    await openAddOns(page);
    const fax = card(page, 'Internet fax');
    const button = fax.getByRole('link', { name: 'Add a fax line' });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeVisible();

    const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
    expect(overflow).toBe(0);
    const box = await button.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360 + 1).toBe(true);
  });
});
