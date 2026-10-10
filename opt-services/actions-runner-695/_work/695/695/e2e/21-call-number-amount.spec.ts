import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn, type MockOptions, type Recorder } from './support/api-mock';

/*
 * What a call number costs is the server's figure - docs/FAX-ROUND-3.md, A3
 * and A5.
 *
 * The order (POST /api/didw/create-order) used to charge whatever amount the
 * browser sent. The server now charges its own sum. An amount more than a cent
 * from it is refused - 422, "The amount due for this number is $3.25, not
 * $2.13. Nothing was charged - please refresh the page and try again." - and
 * an order that is taken says what was charged. The checkout shows the
 * server's quote, and has to go through against both a server that takes the
 * order whatever amount came with it and one that refuses:
 *
 *   taken: the order goes through, and what the server charged is said;
 *   refused: the amount in the server's sentence is shown, the quote is asked
 *   for again, and paying again sends that figure - no reload needed.
 *
 * And with no quote there is no amount: the order cannot be paid for blind,
 * and "$0" is never shown, or sent, in its place.
 */

const CARD = { uuid: 'card-1', last4: '4242', brand: 'visa' };
/* One number's share of what is left of the billing period, and its monthly price. */
const QUOTE = { original_price: 4, prorated_cost: 2.13, remaining_days: 16 };
const NUMBER = '+12135550100';

const openWizard = async (page: Page, numberPurchase: NonNullable<MockOptions['numberPurchase']>): Promise<Recorder> => {
  const api = await mockApi(page, {
    fax: {},
    numbers: [],
    savedCards: [CARD],
    numberPurchase,
  });
  await signedIn(page);
  await page.goto('/admin-settings/numbers/all');
  await page.getByRole('button', { name: 'Add number', exact: true }).click();
  await expect(page.getByText('Choose your number')).toBeVisible();
  return api;
};

/* Step one: a name, and one number off the shelf. The site is the person's own. */
const chooseNumber = async (page: Page) => {
  await page.getByPlaceholder('Enter DID Name').fill('Front desk');
  await page.getByRole('button', { name: new RegExp(NUMBER.slice(-4)) }).first().click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Bill Details')).toBeVisible();
};

/* The checkout, told apart from the wizard it opens over by its own sentence. */
const checkout = (page: Page) => page.getByRole('dialog').filter({ hasText: 'Select and add your payment information' });

const openCheckout = async (page: Page) => {
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  await expect(checkout(page)).toBeVisible();
  await checkout(page).getByText('4242').click();
};

const payButton = (page: Page) => checkout(page).getByRole('button', { name: /^Pay \$/ });
const orders = (api: Recorder) => api.calls.filter((call) => call.url.endsWith('/api/didw/create-order'));

test('the amount shown is the server\'s quote, and a server that ignores what is sent takes the order', async ({ page }) => {
  const api = await openWizard(page, { quote: QUOTE, order: 'ignores' });
  await chooseNumber(page);

  await expect(page.getByTestId('number-due-today')).toHaveText('$2.13');
  await expect(page.getByTestId('number-no-quote')).toHaveCount(0);

  await openCheckout(page);
  await expect(payButton(page)).toHaveText(/Pay \$2\.13 due today/);
  await payButton(page).click();

  /* The server's sentence, and what it says it charged. */
  await expect(page.getByText('Order Created Successfully. $2.13 was charged today. From the next period it is $4.00 a month.')).toBeVisible();
  expect(orders(api)).toHaveLength(1);
  /* The figure sent is the server's own quote, for the number that was chosen. */
  expect(orders(api)[0].body).toMatchObject({ amount: 2.13, did_ids: [NUMBER], package_uuid: 'package-us-local' });
});

test('a server that refuses the amount says the right one: it is shown, quoted again, and paid', async ({ page }) => {
  /* The price went up between the quote and the order. */
  const api = await openWizard(page, {
    quote: QUOTE,
    order: 'refuses',
    serverAmount: 3.25,
    quoteAfterRefusal: { original_price: 6, prorated_cost: 3.25, remaining_days: 16 },
  });
  await chooseNumber(page);
  await expect(page.getByTestId('number-due-today')).toHaveText('$2.13');
  await openCheckout(page);
  const quotes = api.count('/api/did/billing-details');
  await payButton(page).click();

  /* Refused, with the right amount: said in the checkout, which stays open. */
  await expect(page.getByTestId('number-amount-corrected')).toHaveText(
    'This order costs $3.25 today, not $2.13. Nothing has been charged. The amount below is now the right one - pay again to go ahead.',
  );
  await expect(payButton(page)).toHaveText(/Pay \$3\.25 due today/);
  await expect(page.getByText(/Order Created Successfully/)).toHaveCount(0);
  /* The order was quoted again, and the bill behind the checkout follows. */
  await expect.poll(() => api.count('/api/did/billing-details')).toBeGreaterThan(quotes);
  await expect(page.getByTestId('number-due-today')).toHaveText('$3.25');

  /* Paying again sends the server's own figure, with the card still chosen. */
  await payButton(page).click();
  await expect(page.getByText('Order Created Successfully. $3.25 was charged today. From the next period it is $6.00 a month.')).toBeVisible();
  expect(orders(api).map((call) => call.body?.amount)).toEqual([2.13, 3.25]);
});

test('with no quote there is no amount: nothing is shown as $0 and the order cannot be paid for', async ({ page }) => {
  const api = await openWizard(page, { quote: 'unavailable' });
  await chooseNumber(page);

  await expect(page.getByTestId('number-due-today')).toHaveText('--');
  await expect(page.getByTestId('number-no-quote')).toContainText('could not be read just now, so it cannot be paid for yet');
  await expect(page.getByRole('button', { name: 'Pay', exact: true })).toBeDisabled();
  await expect(page.getByText('$0')).toHaveCount(0);
  expect(orders(api)).toHaveLength(0);
});
