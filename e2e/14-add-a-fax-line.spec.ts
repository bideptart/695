import { expect, test, type Page } from '@playwright/test';
import {
  FAX_LINE_CATALOGUE_ROW,
  FAX_NUMBER_ROW,
  OTHER_UUID,
  VOICE_NUMBER_ROW,
  mockApi,
  refusal,
  signedIn,
  type MockOptions,
  type Recorder,
} from './support/api-mock';

/*
 * Adding a fax line uses a licence (docs/FAX-LICENCE-MODEL.md).
 *
 * The dialog asks the server where the company stands and does one of five
 * things. What is asserted is mostly what was SENT and in what order, because
 * the failure this replaces was a matter of order: a card was authorised, the
 * number was left to a webhook, the screen said "successful", and the number
 * never came. Here:
 *
 *   a licence is spare   the line is added and NO payment request is made
 *   none spare           quote, buy, wait for the licence, THEN add the line
 *   the licence is late  it says exactly that, and adds nothing
 *   the number is gone   the licence is spare, nothing else was charged
 *   not on sale / limit  said, and no number is searched for
 *
 * and nothing ever calls the old purchase or the ordinary number-assign.
 */

const NUMBER = '+12125550100';
const CARD = { uuid: 'card-1', last4: '4242', brand: 'visa' };

const openDialog = async (page: Page, options: MockOptions = {}): Promise<Recorder> => {
  const api = await mockApi(page, {
    fax: { numbersOnOffer: 6 },
    numbers: [VOICE_NUMBER_ROW],
    savedCards: [CARD],
    ...options,
  });
  await signedIn(page);
  await page.goto('/admin-settings/people');
  await page.getByRole('button', { name: /actions for Grace Hopper/i }).click();
  await page.getByRole('menuitem', { name: 'Add a fax line' }).click();
  await expect(page.getByTestId('add-fax-line')).toBeVisible();
  return api;
};

const dialogOf = (page: Page) => page.getByTestId('add-fax-line');
const state = (page: Page) => dialogOf(page).getByTestId('fax-licence-state');
const firstIndex = (api: Recorder, path: string) => api.calls.findIndex((call) => call.url.endsWith(path));
const lastIndex = (api: Recorder, path: string) => api.calls.map((call) => call.url.endsWith(path)).lastIndexOf(true);

/* Anything that takes, quotes or prepares a payment. */
const PAYMENT = /company-addon\/(quote|buy)|\/card\/|payment|stripe|buy-did|create-order|billing-details/i;
/* The two calls a fax line must never go through. */
const neverTheOldWay = (api: Recorder) => {
  expect(api.count('/api/fax/buy-did-numbers'), 'the retired fax purchase was called').toBe(0);
  expect(api.count('/api/did/assign-did'), 'the ordinary number-assign was called for a fax line').toBe(0);
};

const payWithSavedCard = async (page: Page) => {
  const dialog = dialogOf(page);
  await dialog.getByText('4242').click();
  await dialog.getByRole('button', { name: /^Pay \$/ }).click();
};

const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));

test.describe('a licence is spare', () => {
  test('the line is added with it, and no payment request is made at all', async ({ page }) => {
    const api = await openDialog(page, { faxLicence: { held: 1 } });
    const dialog = dialogOf(page);

    await expect(state(page)).toHaveText('1 fax licence spare. This uses it — nothing extra to buy.');
    /* No price, no card, no "continue to payment": there is nothing to pay. */
    await expect(dialog).not.toContainText('$');
    await expect(dialog.getByRole('button', { name: 'Continue to payment' })).toHaveCount(0);

    await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
    await dialog.getByRole('button', { name: 'Add fax line' }).click();

    await expect(page.getByText(`${NUMBER} is now Grace Hopper's fax line.`)).toBeVisible();
    await expect(dialog).toHaveCount(0);

    /* The number is held, then the line is added for the person it was opened for. */
    expect(api.lastBody('/api/fax/reserve-did-number')).toEqual({ did_number: NUMBER });
    expect(api.lastBody('/api/fax/assign-line')).toEqual({
      did_number: NUMBER,
      reservation_id: 'reservation-1',
      assign_to_user_uuid: OTHER_UUID,
    });
    expect(firstIndex(api, '/api/fax/reserve-did-number')).toBeLessThan(firstIndex(api, '/api/fax/assign-line'));
    /* The licence is read before a number is even searched for. */
    expect(firstIndex(api, '/api/fax/licence')).toBeLessThan(firstIndex(api, '/api/fax/available-did-numbers'));

    const paid = api.calls.filter((call) => PAYMENT.test(call.url)).map((call) => call.url);
    expect(paid, 'adding a line with a spare licence made a payment request').toEqual([]);
    neverTheOldWay(api);
  });

  test('several spare says so, and still uses one', async ({ page }) => {
    await openDialog(page, { faxLicence: { held: 3 } });
    await expect(state(page)).toHaveText('3 fax licences spare. This uses one — nothing extra to buy.');
  });

  test('a line the server refuses is not called added, and nothing is said to be charged', async ({ page }) => {
    const api = await openDialog(page, {
      faxLicence: { held: 1 },
      faxAssignLine: refusal('Fax numbers are sold as United States local numbers only.', undefined, 422),
    });
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
    await dialog.getByRole('button', { name: 'Add fax line' }).click();

    await expect(dialog.getByTestId('fax-line-notice')).toHaveText(
      `${NUMBER} was not added: Fax numbers are sold as United States local numbers only. Nothing was charged.`,
    );
    await expect(page.getByText(/is now Grace Hopper's fax line/)).toHaveCount(0);
    /* The dialog is still there, and the licence is read again rather than assumed. */
    await expect(state(page)).toHaveText('1 fax licence spare. This uses it — nothing extra to buy.');
    expect(api.count('/api/fax/licence')).toBeGreaterThan(1);
    neverTheOldWay(api);
  });
});

test('the number supplier is out of credit: said plainly, its figures hidden, and no other number offered', async ({ page }) => {
  /* Seen live 19 Oct 2026: the platform's account at the supplier held $1.12
     and the number cost $2.00, so every number would be refused the same way. */
  const api = await openDialog(page, {
    faxLicence: { held: 1 },
    faxAssignLine: refusal(
      'The carrier could not supply that number: Not enough credit for the order. Credit available: 1.12 Total cost of Order: 2.0 Your fax licence is still spare - pick another number.',
      undefined,
      422,
    ),
  });
  const dialog = dialogOf(page);
  await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
  await dialog.getByRole('button', { name: 'Add fax line' }).click();

  const notice = dialog.getByTestId('fax-line-notice');
  await expect(notice).toContainText('Fax numbers cannot be ordered right now');
  await expect(notice).toContainText('not your account balance');
  await expect(notice).not.toContainText(/1\.12|2\.0|Credit available|another number/);
  /* Every number would fail the same way: none can be picked again here. */
  await expect(dialog.getByRole('button', { name: /^\+1212555/ }).first()).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Add fax line' })).toBeDisabled();
  expect(api.count('/api/fax/assign-line')).toBe(1);
  neverTheOldWay(api);
});

test.describe('no licence is spare', () => {
  test('the price, the fee and what is due today are the server\'s', async ({ page }) => {
    await openDialog(page, { faxLicence: { price: 12.4, setup_fee: 3, held: 0 } });
    const dialog = dialogOf(page);
    await expect(state(page)).toContainText('Adding this line buys your first fax licence.');
    await expect(dialog.getByTestId('fax-licence-price')).toHaveText('$12.40');
    await expect(dialog.getByTestId('fax-licence-fee')).toHaveText('$3.00');
    /* $12.40 / 30 × 15 + $3.00, as the mock works it out. */
    await expect(dialog.getByTestId('fax-licence-due')).toHaveText('$9.20');
    await expect(state(page)).toContainText('15 of 30 days left in this period');
  });

  test('figures the server did not send are said in words, never as $0', async ({ page }) => {
    await openDialog(page, { faxLicence: { price: 12.4, setup_fee: null, due_today_for_one: null, held: 0 } });
    const dialog = dialogOf(page);
    await expect(dialog.getByTestId('fax-licence-price')).toHaveText('$12.40');
    await expect(dialog.getByTestId('fax-licence-fee')).toHaveText('Not set');
    await expect(dialog.getByTestId('fax-licence-due')).toHaveText('Shown before you pay');
    await expect(dialog).not.toContainText('$0');
  });

  test('all in use says it buys another', async ({ page }) => {
    await openDialog(page, { faxLicence: { held: 1 }, numbers: [FAX_NUMBER_ROW, VOICE_NUMBER_ROW] });
    await expect(state(page)).toContainText('All your fax licences are in use. Adding this line buys another.');
  });

  test('quote, buy, wait for the licence, then add the line - in that order', async ({ page }) => {
    /* The licence shows on the second look after the purchase: a slow webhook. */
    const api = await openDialog(page, { faxLicence: { held: 0, arrives: 2 } });
    const dialog = dialogOf(page);

    await expect(dialog.getByTestId('fax-licence-price')).toHaveText('$10.00');
    await expect(dialog.getByTestId('fax-licence-fee')).toHaveText('$0.79');
    await expect(dialog.getByTestId('fax-licence-due')).toHaveText('$5.79');
    /* Nothing has been quoted or bought by looking. */
    expect(api.count('/api/company-addon/quote')).toBe(0);

    await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
    await dialog.getByRole('button', { name: 'Continue to payment' }).click();

    /* The server's quote for one licence: the rest of the period, the one-off
       fee, tax, and the total. */
    const quote = dialog.getByTestId('fax-licence-quote');
    await expect(quote).toContainText('1 × Fax line, rest of this period');
    await expect(quote).toContainText('Total today$6.37');
    expect(api.lastBody('/api/company-addon/quote')).toEqual({ addon_id: 'fax', qty: 1 });
    /* The number is only held so far. Nothing is bought and no line exists. */
    expect(api.count('/api/company-addon/buy')).toBe(0);
    expect(api.count('/api/fax/assign-line')).toBe(0);
    await expect(page.getByText(/is now Grace Hopper's fax line/)).toHaveCount(0);

    await payWithSavedCard(page);

    await expect(page.getByText(`${NUMBER} is now Grace Hopper's fax line.`)).toBeVisible();
    await expect(dialog).toHaveCount(0);

    /* ONE licence, through the add-on purchase, with the saved card. */
    expect(api.count('/api/company-addon/buy')).toBe(1);
    expect(api.lastBody('/api/company-addon/buy')).toEqual({
      addon_id: 'fax',
      qty: 1,
      payment: { tax_calculation_id: 'taxcalc_e2e_1', type: 'saved-card', charge_amount: 6.37, card_id: CARD.uuid },
    });
    expect(api.lastBody('/api/fax/assign-line')).toEqual({
      did_number: NUMBER,
      reservation_id: 'reservation-1',
      assign_to_user_uuid: OTHER_UUID,
    });

    /* The order: hold the number, quote, buy, see the licence, add the line. */
    const reserve = firstIndex(api, '/api/fax/reserve-did-number');
    const quoted = firstIndex(api, '/api/company-addon/quote');
    const bought = firstIndex(api, '/api/company-addon/buy');
    const assigned = firstIndex(api, '/api/fax/assign-line');
    expect(reserve).toBeGreaterThan(-1);
    expect(reserve).toBeLessThan(quoted);
    expect(quoted).toBeLessThan(bought);
    expect(bought).toBeLessThan(assigned);
    /* It looked for the licence between paying and adding the line - at least
       the two looks it took for the licence to show. The line was not added on
       the strength of the payment alone. */
    const looks = api.calls.slice(bought, assigned).filter((call) => call.url.endsWith('/api/fax/licence')).length;
    expect(looks).toBeGreaterThanOrEqual(2);
    expect(api.count('/api/fax/assign-line')).toBe(1);
    neverTheOldWay(api);
  });

  /* Adding a fax line and buying a licence are different permissions on the
     server. Somebody who may add lines but not change what the company pays is
     shown the price - the licence answer cannot know - and is refused at the
     purchase, with a 403. The dialog says what that means. */
  test('somebody who may add lines but not buy a licence is told so clearly, and nothing is charged or added', async ({ page }) => {
    const said = 'You do not have permission to change what this company pays for.';
    const api = await openDialog(page, {
      faxLicence: { held: 0 },
      refuse: { '/api/company-addon/buy': refusal(said, 'billing.action.change_plan') },
    });
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
    await dialog.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(dialog.getByTestId('fax-licence-quote')).toContainText('Total today');
    await payWithSavedCard(page);

    await expect.poll(() => api.count('/api/company-addon/buy')).toBe(1);
    const notice = dialog.getByTestId('fax-licence-not-allowed');
    await expect(notice).toHaveText(
      `${said} Nothing was charged and no fax line was added. ` +
        'A fax licence has to be bought by somebody who may change what the company pays for, on Billing › Add-ons. ' +
        'Once a licence is spare you can add this line with it.',
    );
    /* The card form is gone: trying another card would be refused the same way. */
    await expect(dialog.getByRole('button', { name: /^Pay \$/ })).toHaveCount(0);
    /* No line was added, and nothing says one was. */
    expect(api.count('/api/fax/assign-line')).toBe(0);
    await expect(page.getByText(/is now .* fax line/)).toHaveCount(0);
    neverTheOldWay(api);

    /* Back to the number: the dialog is still usable, for when a licence is spare. */
    await dialog.getByRole('button', { name: 'Back' }).click();
    await expect(dialog.getByTestId('fax-licence-not-allowed')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Continue to payment' })).toBeVisible();
  });

  test('a licence that does not arrive: it says what is true, and adds nothing', async ({ page }) => {
    const api = await openDialog(page, { faxLicence: { held: 0, arrives: 'never' } });
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
    await dialog.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(dialog.getByTestId('fax-licence-quote')).toContainText('Total today');

    /* The wait is bounded at 45 seconds. The page's clock is taken over so the
       test does not sit through it. */
    await page.clock.install();
    await payWithSavedCard(page);
    await expect(dialog.getByTestId('fax-licence-waiting')).toContainText('Waiting for the fax licence');
    await expect.poll(() => api.count('/api/company-addon/buy')).toBe(1);
    await page.clock.fastForward(60_000);

    const late = dialog.getByTestId('fax-licence-late');
    await expect(late).toBeVisible();
    await expect(late).toContainText('The fax licence has been paid for, but it has not appeared on the account yet.');
    await expect(late).toContainText(`${NUMBER} has not been added and no fax number was ordered.`);
    await expect(late).toContainText('Nothing else has been charged.');
    await expect(late).toContainText('Once the licence shows here as spare, add the line - there will be nothing more to pay.');

    /* Never "success" before the line exists - and it does not exist. */
    await expect(page.getByText(/is now Grace Hopper's fax line/)).toHaveCount(0);
    expect(api.count('/api/fax/assign-line')).toBe(0);
    /* One purchase, and it is not offered again from here. */
    expect(api.count('/api/company-addon/buy')).toBe(1);
    await expect(dialog.getByRole('button', { name: /^Pay/ })).toHaveCount(0);

    /* Looking again finds the same thing, and still adds nothing. */
    const before = api.count('/api/fax/licence');
    await dialog.getByRole('button', { name: 'Check again' }).click();
    await expect.poll(() => api.count('/api/fax/licence')).toBeGreaterThan(before);
    await expect(late).toBeVisible();
    expect(api.count('/api/fax/assign-line')).toBe(0);

    /* (The dialog has two: its own button, and the cross in the corner.) */
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(dialog).toHaveCount(0);
    neverTheOldWay(api);
  });

  test('the licence arrives but the number can no longer be had: the licence is spare, nothing else was charged', async ({ page }) => {
    const api = await openDialog(page, {
      faxLicence: { held: 0 },
      faxAssignLine: refusal('That number is no longer available.', undefined, 422),
    });
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
    await dialog.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(dialog.getByTestId('fax-licence-quote')).toContainText('Total today');
    await payWithSavedCard(page);

    await expect(dialog.getByTestId('fax-line-notice')).toHaveText(
      `The fax licence is paid for and is spare. ${NUMBER} could not be added: That number is no longer available. ` +
        'Nothing else was charged. Choose another number - it uses the spare licence, with nothing more to pay.',
    );
    await expect(page.getByText(/is now Grace Hopper's fax line/)).toHaveCount(0);

    /* The dialog is back at the number, and the server now reports the licence
       spare - so the next number is added with it, and nothing more is paid. */
    await expect(state(page)).toHaveText('1 fax licence spare. This uses it — nothing extra to buy.');
    await expect(dialog.getByRole('button', { name: 'Add fax line' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Continue to payment' })).toHaveCount(0);
    expect(api.count('/api/company-addon/buy')).toBe(1);
    neverTheOldWay(api);
  });

  test('a licence the plan includes is added without asking for a card', async ({ page }) => {
    const api = await openDialog(page, {
      addonCatalogue: [{ ...FAX_LINE_CATALOGUE_ROW, price: 0, setup_fee: 0, included: true }],
      faxLicence: { price: 0, setup_fee: 0, held: 0 },
    });
    const dialog = dialogOf(page);
    await expect(dialog.getByTestId('fax-licence-price')).toHaveText('No charge on your plan');
    await expect(dialog.getByTestId('fax-licence-fee')).toHaveText('None');
    await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
    await dialog.getByRole('button', { name: 'Continue to payment' }).click();

    await expect(dialog.getByTestId('fax-licence-quote')).toContainText('Included with your plan. Nothing is charged today');
    /* No card form: nothing is being paid. */
    await expect(dialog.getByRole('button', { name: /^Pay/ })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Add the licence and the line' }).click();

    await expect(page.getByText(`${NUMBER} is now Grace Hopper's fax line.`)).toBeVisible();
    expect(api.lastBody('/api/company-addon/buy')).toEqual({ addon_id: 'fax', qty: 1 });
    expect(api.count('/api/card/list')).toBe(0);
    expect(firstIndex(api, '/api/company-addon/buy')).toBeLessThan(firstIndex(api, '/api/fax/assign-line'));
  });
});

test.describe('no line can be added', () => {
  test('not on sale: the server\'s reason, and no number search', async ({ page }) => {
    const api = await openDialog(page, {
      faxLicence: { on_sale: false, reason: 'Fax licences have no price yet.', price: null, held: 0 },
    });
    const dialog = dialogOf(page);
    await expect(state(page)).toHaveText('Fax licences have no price yet.');
    await expect(dialog.getByRole('button', { name: /^\+1/ })).toHaveCount(0);
    await expect(dialog.getByText('Choose a number')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /Continue to payment|Add fax line/ })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Close' }).first()).toBeVisible();
    expect(api.count('/api/fax/available-did-numbers')).toBe(0);
    expect(api.count('/api/company-addon/quote')).toBe(0);
  });

  test('not on sale stops a new line even when a licence is spare', async ({ page }) => {
    const api = await openDialog(page, { faxLicence: { on_sale: false, reason: 'Not available on your plan.', held: 2 } });
    await expect(state(page)).toHaveText('Not available on your plan.');
    expect(api.count('/api/fax/available-did-numbers')).toBe(0);
  });

  test('the most lines an account may hold is reached: said, and nothing sold', async ({ page }) => {
    const api = await openDialog(page, {
      faxLicence: { held: 1, max_lines: 1 },
      numbers: [FAX_NUMBER_ROW, VOICE_NUMBER_ROW],
    });
    const dialog = dialogOf(page);
    await expect(state(page)).toHaveText(
      'Every fax licence is in use, and this account already holds the most it may: 1. Release a fax line to free a licence.',
    );
    await expect(dialog.getByRole('button', { name: /Continue to payment|Add fax line/ })).toHaveCount(0);
    expect(api.count('/api/fax/available-did-numbers')).toBe(0);
    expect(api.count('/api/company-addon/quote')).toBe(0);
  });

  test('somebody who cannot buy is told why, in the server\'s words', async ({ page }) => {
    await openDialog(page, {
      faxLicence: { held: 0, can_buy: false, reason: 'Add-ons can be bought once the trial has been upgraded to a paid plan.' },
    });
    await expect(state(page)).toHaveText('Add-ons can be bought once the trial has been upgraded to a paid plan.');
    await expect(dialogOf(page).getByRole('button', { name: 'Continue to payment' })).toHaveCount(0);
  });

  test('when the licence cannot be read nothing is offered on a guess', async ({ page }) => {
    const api = await openDialog(page, { refuse: { '/api/fax/licence': refusal('Unavailable.', undefined, 500) } });
    await expect(state(page)).toContainText('Your fax licences could not be read just now');
    await expect(state(page)).toContainText('Nothing has been charged.');
    expect(api.count('/api/fax/available-did-numbers')).toBe(0);
  });
});

test('Numbers has "Add fax line", which asks who the line is for', async ({ page }) => {
  const api = await mockApi(page, {
    fax: { numbersOnOffer: 6 },
    numbers: [VOICE_NUMBER_ROW],
    faxLicence: { held: 1 },
  });
  await signedIn(page);
  await page.goto('/admin-settings/numbers/all');
  await page.getByRole('button', { name: 'Add fax line' }).click();

  const dialog = dialogOf(page);
  await expect(state(page)).toHaveText('1 fax licence spare. This uses it — nothing extra to buy.');
  await dialog.getByLabel('Who is the line for?').selectOption({ label: 'Grace Hopper' });
  await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
  await dialog.getByRole('button', { name: 'Add fax line' }).click();

  await expect(page.getByText(`${NUMBER} is now Grace Hopper's fax line.`)).toBeVisible();
  expect(api.lastBody('/api/fax/assign-line')).toMatchObject({ did_number: NUMBER, assign_to_user_uuid: OTHER_UUID });
  /* And the new line is in the table, as a fax line. (Rows are found by their
     label: the number itself is drawn with spaces in it.) */
  const row = page.locator('tbody tr', { hasText: 'Fax DID' });
  await expect(row).toContainText('FAX');
  await expect(row.getByTestId('fax-destination')).toHaveText("Faxes go to Grace Hopper's Inbox");
  neverTheOldWay(api);
  /* No "setting up" strip: the line exists, or it was not added. */
  await expect(page.getByTestId('pending-purchase')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  const fits = async (page: Page) => {
    expect(await sidewaysOverflow(page), 'the page scrolls sideways').toBe(0);
    const box = await dialogOf(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, wide: el.scrollWidth - el.clientWidth };
    });
    expect(box.left, 'the dialog starts off the left edge').toBeGreaterThanOrEqual(-1);
    expect(box.right, 'the dialog runs off the right edge').toBeLessThanOrEqual(360 + 1);
    expect(box.bottom, 'the dialog runs off the bottom').toBeLessThanOrEqual(640 + 1);
    expect(box.wide, 'the dialog scrolls sideways inside itself').toBeLessThanOrEqual(1);
  };

  test('with a spare licence the dialog fits, and its button can be reached', async ({ page }) => {
    await openDialog(page, { faxLicence: { held: 1 } });
    await expect(state(page)).toContainText('1 fax licence spare');
    await dialogOf(page).getByRole('button', { name: /^\+1212555/ }).first().click();
    await fits(page);
    const add = dialogOf(page).getByRole('button', { name: 'Add fax line' });
    await add.scrollIntoViewIfNeeded();
    await expect(add).toBeInViewport();
    await expect(add).toBeEnabled();
  });

  test('buying a licence fits too: the figures, the quote and the card', async ({ page }) => {
    await openDialog(page, { faxLicence: { held: 0, price: 1234.5, setup_fee: 250 } });
    await expect(dialogOf(page).getByTestId('fax-licence-price')).toHaveText('$1,234.50');
    await fits(page);
    await dialogOf(page).getByRole('button', { name: /^\+1212555/ }).first().click();
    const proceed = dialogOf(page).getByRole('button', { name: 'Continue to payment' });
    await proceed.scrollIntoViewIfNeeded();
    await proceed.click();
    await expect(dialogOf(page).getByTestId('fax-licence-quote')).toContainText('Total today');
    await fits(page);
    await dialogOf(page).getByText('4242').click();
    const pay = dialogOf(page).getByRole('button', { name: /^Pay \$/ });
    await pay.scrollIntoViewIfNeeded();
    await expect(pay).toBeInViewport();
    await fits(page);
  });

  test('the late-licence message wraps inside the window', async ({ page }) => {
    await openDialog(page, { faxLicence: { held: 0, arrives: 'never' } });
    await dialogOf(page).getByRole('button', { name: /^\+1212555/ }).first().click();
    await dialogOf(page).getByRole('button', { name: 'Continue to payment' }).click();
    await expect(dialogOf(page).getByTestId('fax-licence-quote')).toContainText('Total today');
    await page.clock.install();
    await payWithSavedCard(page);
    await expect(dialogOf(page).getByTestId('fax-licence-waiting')).toBeVisible();
    await page.clock.fastForward(60_000);
    await expect(dialogOf(page).getByTestId('fax-licence-late')).toBeVisible();
    await fits(page);
  });
});
