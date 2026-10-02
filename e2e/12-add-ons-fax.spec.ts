import { expect, test, type Page } from '@playwright/test';
import {
  COMPLIANCE_CATALOGUE_ROW,
  COPILOT_CATALOGUE_ROW,
  FAX_LINE_CATALOGUE_ROW,
  FAX_NUMBER_ROW,
  VOICE_NUMBER_ROW,
  mockApi,
  refusal,
  signedIn,
  type MockOptions,
} from './support/api-mock';

/*
 * The Add-ons page takes every figure from the server.
 *
 * Which add-ons there are, what each is called, its price, what the price is
 * charged against, its one-off fee, whether it can be bought here and why not
 * come from GET /api/company-addon/catalogue. The portal used to print prices
 * from a list of its own; a price changed in the back office then went on
 * showing the old figure. So these change the server's answer and read the
 * page: a different price is a different card, an add-on taken off the list is
 * a card gone, and a figure the server did not set is said in words.
 *
 * Fax is an ordinary card here - a licence per fax line, bought with a
 * quantity - with what is particular to it read from POST /api/fax/licence.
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

const CATALOGUE = [COPILOT_CATALOGUE_ROW, FAX_LINE_CATALOGUE_ROW, TOLL_FREE_ROW, COMPLIANCE_CATALOGUE_ROW];

/* Two licences held, one in use (the fax line in the numbers list), one spare. */
const LICENCE = {
  price: 9.5,
  setup_fee: 2,
  included_pages: 700,
  max_pages_per_fax: 60,
  max_lines: 10,
  held: 2,
};

const card = (page: Page, title: string) =>
  page.locator('section.mcm-setcard', { has: page.getByRole('heading', { name: title, exact: true }) });

const openAddOns = async (page: Page, options: MockOptions = {}) => {
  const api = await mockApi(page, {
    fax: {},
    addonCatalogue: CATALOGUE,
    faxLicence: LICENCE,
    numbers: [FAX_NUMBER_ROW, VOICE_NUMBER_ROW],
    ...options,
  });
  await signedIn(page);
  await page.goto('/admin-settings/billing/add-ons');
  await expect(page.getByRole('heading', { name: 'What this page can and cannot tell you' })).toBeVisible();
  return api;
};

test.describe('every figure is the server\'s', () => {
  test('name, price, unit and one-off fee are the catalogue\'s', async ({ page }) => {
    await openAddOns(page);

    const copilot = card(page, 'AI Copilot');
    await expect(copilot.getByTestId('addon-price')).toHaveText('$11.00per seat a month');
    await expect(copilot).toContainText('Charged per seat, each month.');
    /* No fee on this one, so no fee line - not a fee of nought. */
    await expect(copilot.getByTestId('addon-setup-fee')).toHaveCount(0);

    const compliance = card(page, 'Messaging compliance pack');
    await expect(compliance.getByTestId('addon-price')).toHaveText('$10.00per brand a month');
    await expect(compliance.getByTestId('addon-setup-fee')).toHaveText('$25.00');

    /* Not sold from this page: the server's reason, in its words, and its price. */
    const tollFree = card(page, 'Toll-free number');
    await expect(tollFree).toContainText(TOLL_FREE_ROW.reason);
    await expect(tollFree.getByTestId('addon-price')).toContainText('$12.00');
    await expect(tollFree.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
  });

  for (const price of [11, 14.25]) {
    test(`a price of ${price} on the server is $${price.toFixed(2)} on the card`, async ({ page }) => {
      await openAddOns(page, {
        addonCatalogue: CATALOGUE.map((row) => (row.id === 'ai-copilot' ? { ...row, price, name: `Copilot at ${price}` } : row)),
      });
      const copilot = card(page, `Copilot at ${price}`);
      await expect(copilot.getByTestId('addon-price')).toContainText(`$${price.toFixed(2)}`);
      /* And the name the portal used to print for it is nowhere. */
      await expect(page.getByRole('heading', { name: 'AI copilot', exact: true })).toHaveCount(0);
    });
  }

  test('an add-on the server does not list is not offered', async ({ page }) => {
    await openAddOns(page, { addonCatalogue: CATALOGUE.filter((row) => row.id !== 'fax') });
    await expect(card(page, 'AI Copilot')).toBeVisible();
    /* Nothing to buy fax from: no price, no licences to buy, no line to add. */
    await expect(page.getByRole('button', { name: 'Buy licences' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add a fax line' })).toHaveCount(0);
    await expect(page.getByTestId('fax-line-note')).toHaveCount(0);
    /* The two licences this account already holds are still its own, and still
       renew with the plan. They are listed apart - what is held, not what is
       on offer - so that they can be stopped (e2e/24 has the rest of this). */
    const stillHeld = page.getByTestId('addons-not-offered');
    await expect(stillHeld.getByRole('heading', { name: 'Fax line', exact: true })).toBeVisible();
    await expect(stillHeld.getByTestId('addon-price')).toHaveCount(0);
    await expect(page.locator('section.mcm-setcard').filter({ hasText: /fax/i })).toHaveCount(1);

    /* Nor the ones the portal used to list from its own file: storage, an
       extra number, porting. One card for each row the server sent, and no more. */
    for (const gone of ['Extra recording storage', 'Extra local number', 'Number porting', 'Internet fax']) {
      await expect(page.getByRole('heading', { name: gone, exact: true })).toHaveCount(0);
    }
    /* The page's own explaining card, one per catalogue row, and the one for
       what is held and no longer listed. */
    await expect(page.locator('section.mcm-setcard')).toHaveCount(1 + 3 + 1);
  });

  test('a price the server has not set is said in words, never as $0', async ({ page }) => {
    await openAddOns(page, {
      addonCatalogue: CATALOGUE.map((row) => (row.id === 'ai-copilot' ? { ...row, price: 0 } : row)),
    });
    const copilot = card(page, 'AI Copilot');
    await expect(copilot.getByTestId('addon-price-words')).toHaveText('Price not set');
    await expect(copilot.getByTestId('addon-price')).toHaveCount(0);
    await expect(copilot).not.toContainText('$');
    await expect(copilot).not.toContainText('0.00');
  });

  test('when the catalogue cannot be read there are no cards, and the page says so', async ({ page }) => {
    await openAddOns(page, { refuse: { '/api/company-addon/catalogue': refusal('The catalogue is unavailable.', undefined, 500) } });
    await expect(page.getByTestId('addons-unreadable')).toContainText('could not be read just now, so none are shown');
    /* Not a list from memory. */
    await expect(page.locator('section.mcm-setcard')).toHaveCount(1);
    await expect(page.locator('section.mcm-setcard').filter({ hasText: '$' })).toHaveCount(0);
  });

  test('an add-on with no limit on the server can be bought more than one at a time', async ({ page }) => {
    /* max_qty 0 is "no limit". The dialog used to read it as "one at most". */
    const api = await openAddOns(page);
    await card(page, 'AI Copilot').getByRole('button', { name: 'Add', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Add AI Copilot');
    const more = dialog.getByRole('button', { name: 'More' });
    await more.click();
    await more.click();
    await expect(more).toBeEnabled();
    await expect.poll(() => api.lastBody('/api/company-addon/quote')).toEqual({ addon_id: 'ai-copilot', qty: 3 });
    /* No ceiling is claimed, because the server set none. */
    await expect(dialog.getByTestId('addon-qty-note')).not.toContainText('Up to');
    /* 3 × ($11 / 30 × 15) = $16.50, plus the mock's 10% tax. */
    await expect(dialog).toContainText('$16.50');
    await expect(dialog).toContainText('$18.15');
  });
});

test.describe('the fax card', () => {
  test('is an ordinary priced card, with the licence as the server reports it', async ({ page }) => {
    await openAddOns(page);
    const fax = card(page, 'Fax line');

    await expect(fax.getByTestId('addon-price')).toHaveText('$9.50per number a month');
    await expect(fax.getByTestId('addon-setup-fee')).toHaveText('$2.00');
    await expect(fax.getByTestId('fax-fact-Fax licences')).toHaveText('2 held · 1 in use · 1 spare');
    await expect(fax.getByTestId('fax-fact-Pages included')).toHaveText('700 a line, each month');
    await expect(fax.getByTestId('fax-fact-Most pages in one fax')).toHaveText('60');
    await expect(fax).toContainText('On your plan');
    await expect(fax).toContainText('On your plan: 2');
    /* What it used to say, when it was bought with the number. */
    for (const old of ['Bought with the number', 'Priced with the number', 'Not available yet']) {
      await expect(fax).not.toContainText(old);
    }
    /* A line can be added from here, and the sentence says it costs nothing more. */
    await expect(fax.getByTestId('fax-line-note')).toHaveText('1 fax licence spare. This uses it — nothing extra to buy.');
    await expect(fax.getByRole('button', { name: 'Add a fax line' })).toBeVisible();
  });

  test('says "no allowance set" in words, and prints no limit the server did not send', async ({ page }) => {
    await openAddOns(page, { faxLicence: { ...LICENCE, included_pages: null, max_pages_per_fax: null, max_lines: null } });
    const fax = card(page, 'Fax line');
    await expect(fax.getByTestId('fax-fact-Pages included')).toHaveText('No allowance set — every page is charged per page');
    await expect(fax.getByTestId('fax-fact-Most pages in one fax')).toHaveCount(0);
    await expect(fax.getByTestId('fax-fact-Most licences an account may hold')).toHaveCount(0);
    await expect(fax).not.toContainText('0 a line');
  });

  test('licences are bought with a quantity, up to what the account may still hold', async ({ page }) => {
    /* Four at most, two held: two more may be bought. */
    const api = await openAddOns(page, { faxLicence: { ...LICENCE, max_lines: 4 } });
    await card(page, 'Fax line').getByRole('button', { name: 'Buy licences' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Add Fax line');
    await expect(dialog.getByTestId('addon-qty-note')).toContainText('Up to 2.');
    const more = dialog.getByRole('button', { name: 'More' });
    await more.click();
    await expect(more).toBeDisabled();
    await expect.poll(() => api.lastBody('/api/company-addon/quote')).toEqual({ addon_id: 'fax', qty: 2 });
    /* The server's quote for two: 2 × ($9.50 / 30 × 15) = $9.50 for the rest of
       the period, the one-off fee as a line of its own (2 × $2.00), the mock's
       10% tax, and the total the card is charged. */
    await expect(dialog).toContainText('Registration, 2 numbers');
    await expect(dialog).toContainText('$4.00');
    await expect(dialog).toContainText('Total today$14.85');
    await expect(dialog).toContainText('Then, each month');
    await expect(dialog).toContainText('$19.00');
  });

  test('at the most the account may hold, no more are sold', async ({ page }) => {
    await openAddOns(page, { faxLicence: { ...LICENCE, max_lines: 2 } });
    const fax = card(page, 'Fax line');
    await expect(fax).toContainText('This account already holds as many fax licences as it may.');
    await expect(fax.getByRole('button', { name: 'Buy licences' })).toHaveCount(0);
  });

  test('stopping a licence that a line is using shows the server\'s refusal', async ({ page }) => {
    /* One held, one in use: stopping it would leave a line with no licence. */
    const api = await openAddOns(page, { faxLicence: { ...LICENCE, held: 1 } });
    const fax = card(page, 'Fax line');
    await expect(fax.getByTestId('fax-fact-Fax licences')).toHaveText('1 held · 1 in use · 0 spare');
    await fax.getByRole('button', { name: 'Stop' }).click();
    /* Stopping is asked about first: one press of a small button must not end
       something that is being paid for. */
    const question = page.getByTestId('stop-addon');
    await expect(question).toContainText('stays on your plan until the end of the current plan period');
    expect(api.count('/api/company-addon/cancel')).toBe(0);
    await question.getByRole('button', { name: 'Keep it' }).click();
    await expect(question).toBeHidden();
    expect(api.count('/api/company-addon/cancel')).toBe(0);
    await fax.getByRole('button', { name: 'Stop' }).click();
    await page.getByTestId('stop-addon').getByRole('button', { name: 'Stop at the end of the period' }).click();
    await expect.poll(() => api.count('/api/company-addon/cancel')).toBe(1);
    await expect(page.getByText('Release a fax line first.')).toBeVisible();
    await expect(page.getByText('will end with the current plan period')).toHaveCount(0);
  });

  /* Buying and stopping an add-on now ask the server for the permission to
     change what the company pays for. Somebody without it is answered 403, and
     is told so in the server's own words - not "something went wrong". */
  const NOT_ALLOWED = 'You do not have permission to change what this company pays for.';

  test('somebody who may not buy an add-on is told so in the server\'s words, and nothing is bought', async ({ page }) => {
    const api = await openAddOns(page, {
      savedCards: [{ uuid: 'card-1', last4: '4242', brand: 'visa' }],
      refuse: { '/api/company-addon/buy': refusal(NOT_ALLOWED, 'billing.action.change_plan') },
    });
    await card(page, 'Fax line').getByRole('button', { name: 'Buy licences' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Total today');
    await dialog.getByText('4242').click();
    await dialog.getByRole('button', { name: /^Pay \$/ }).click();

    await expect.poll(() => api.count('/api/company-addon/buy')).toBe(1);
    await expect(page.getByText(NOT_ALLOWED).first()).toBeVisible();
    /* Not said to have been bought, and the licences are what they were. */
    await expect(page.getByText(/Payment completed|Added to your plan/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expect(card(page, 'Fax line').getByTestId('fax-fact-Fax licences')).toHaveText('2 held · 1 in use · 1 spare');
  });

  test('somebody who may not stop an add-on is told so in the server\'s words, and it goes on', async ({ page }) => {
    const api = await openAddOns(page, {
      refuse: { '/api/company-addon/cancel': refusal(NOT_ALLOWED, 'billing.action.change_plan') },
    });
    const fax = card(page, 'Fax line');
    await fax.getByRole('button', { name: 'Stop' }).click();
    await page.getByTestId('stop-addon').getByRole('button', { name: 'Stop at the end of the period' }).click();
    await expect.poll(() => api.count('/api/company-addon/cancel')).toBe(1);
    await expect(page.getByText(NOT_ALLOWED).first()).toBeVisible();
    await expect(page.getByText('will end with the current plan period')).toHaveCount(0);
  });

  test('"Add a fax line" asks who the line is for, and uses the spare licence', async ({ page }) => {
    const api = await openAddOns(page);
    await card(page, 'Fax line').getByRole('button', { name: 'Add a fax line' }).click();
    const dialog = page.getByTestId('add-fax-line');
    await expect(dialog.getByTestId('fax-licence-state')).toHaveText('1 fax licence spare. This uses it — nothing extra to buy.');
    await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
    /* Nobody was named, so the line cannot be added until somebody is. */
    await expect(dialog.getByRole('button', { name: 'Add fax line' })).toBeDisabled();
    await dialog.getByLabel('Who is the line for?').selectOption({ label: 'Grace Hopper' });
    await dialog.getByRole('button', { name: 'Add fax line' }).click();
    await expect(page.getByText("+12125550100 is now Grace Hopper's fax line.")).toBeVisible();
    expect(api.lastBody('/api/fax/assign-line')).toMatchObject({ did_number: '+12125550100' });
    /* The card catches up: both licences are in use now. */
    await expect(card(page, 'Fax line').getByTestId('fax-fact-Fax licences')).toHaveText('2 held · 2 in use · 0 spare');
  });

  test('not on sale: the server\'s reason, and nothing to buy or add', async ({ page }) => {
    await openAddOns(page, {
      addonCatalogue: CATALOGUE.map((row) => (row.id === 'fax' ? { ...row, purchasable: false, reason: 'Not available on your plan.' } : row)),
      faxLicence: { ...LICENCE, on_sale: false, reason: 'Not available on your plan.' },
    });
    const fax = card(page, 'Fax line');
    await expect(fax.getByTestId('fax-line-note')).toHaveText('Not available on your plan.');
    await expect(fax.getByRole('button', { name: 'Buy licences' })).toHaveCount(0);
    await expect(fax.getByRole('button', { name: 'Add a fax line' })).toHaveCount(0);
    /* The licences already held go on renewing, so they can still be stopped. */
    await expect(fax.getByRole('button', { name: 'Stop' })).toBeVisible();
    /* The lines that exist keep what they include. */
    await expect(fax.getByTestId('fax-fact-Pages included')).toHaveText('700 a line, each month');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('the fax card fits the page and its buttons can be reached', async ({ page }) => {
    await openAddOns(page);
    const fax = card(page, 'Fax line');
    const button = fax.getByRole('button', { name: 'Add a fax line' });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeVisible();

    const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
    expect(overflow).toBe(0);
    for (const name of ['Add a fax line', 'Buy licences']) {
      const box = await fax.getByRole('button', { name }).boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= 360 + 1, `${name} runs out of the window`).toBe(true);
    }
  });
});
