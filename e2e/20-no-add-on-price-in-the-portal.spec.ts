import { expect, test, type Page } from '@playwright/test';
import { mockApi, refusal, signedIn, type MockOptions } from './support/api-mock';

/*
 * No add-on price is kept in the portal - docs/FAX-ROUND-3.md, section E.
 *
 * The pricing page, the plan comparison and the example statement used to
 * print add-on prices from a list typed into the portal. They print the
 * server's now (GET /api/company-addon/catalogue), and where the server sends
 * none they say so in words - with no figure standing in.
 *
 * The prices below are ones the portal never held, so a figure on the page can
 * only have come from the mocked server. The old typed figures ($12 for a
 * toll-free number, $3 for an extra number, $15 for spam monitoring, $25 to
 * register a brand) are looked for and must be gone.
 */

const CATALOGUE = [
  { id: 'toll-free', name: 'Toll-free number', price: 13.37, setup_fee: 0, per: 'number', max_qty: 0, purchasable: true, reason: null, included: false, grants: null },
  { id: 'fax', name: 'Fax line', price: 9.5, setup_fee: 2, per: 'number', max_qty: 10, purchasable: true, reason: null, included: false, grants: null },
  { id: 'ai-copilot', name: 'AI Copilot', price: 11.25, setup_fee: 0, per: 'seat', max_qty: 0, purchasable: true, reason: null, included: false, grants: null },
  { id: 'compliance', name: 'Messaging compliance pack', price: 10.4, setup_fee: 26.5, per: 'brand', max_qty: 20, purchasable: true, reason: null, included: false, grants: null },
  /* No price set in the back office: the column holds 0. */
  { id: 'storage', name: 'Extra recording storage', price: 0, setup_fee: 0, per: 'GB', max_qty: 0, purchasable: false, reason: 'Not available on your plan.', included: false, grants: null },
];

/* One plan on sale, so the example statement has a plan to hang its lines on. */
const PLANS = [
  {
    uuid: 'plan-ccp', plan_name: 'Contact centre Premium', product_line: 'SUPPORT', tier: 'Premium', billing_model: 'PER_SEAT', show_on_pricing: 1,
    free_sms: 500, free_calls: 999999999, cost: [{ type: 'MONTHLY', original_price: 125 }],
  },
];

/* What the portal used to type beside each add-on. */
const OLD_TYPED = ['$12.00', '$3.00', '$15.00', '$25.00', '$0.50', '$8.00', '$6.00', '$20.00'];

const open = async (page: Page, path: string, options: MockOptions = {}) => {
  const api = await mockApi(page, { plans: PLANS, ...options });
  await signedIn(page);
  await page.goto(path);
  return api;
};

test.describe('the pricing page', () => {
  test('prints the server\'s add-ons and prices', async ({ page }) => {
    await open(page, '/admin-settings/billing/plans-pricing', { addonCatalogue: CATALOGUE });
    const addOns = page.getByTestId('pricing-addon');
    await expect(addOns).toHaveCount(5);

    const row = (name: string) => addOns.filter({ hasText: name });
    await expect(row('Toll-free number').getByTestId('pricing-addon-price')).toHaveText('$13.37a number a month');
    await expect(row('Fax line').getByTestId('pricing-addon-price')).toHaveText('$9.50a number a month, plus $2.00 once');
    await expect(row('AI Copilot').getByTestId('pricing-addon-price')).toHaveText('$11.25a seat a month');
    await expect(row('Messaging compliance pack').getByTestId('pricing-addon-price')).toHaveText('$10.40a brand a month, plus $26.50 once');
    /* A price of 0 is an unset price: words, no "$0.00". */
    await expect(row('Extra recording storage').getByTestId('pricing-addon-price')).toHaveText('Price not set');
    await expect(row('Extra recording storage')).toContainText('Not available on your plan.');

    /* Nothing the server did not list is offered. */
    const all = await addOns.allInnerTexts();
    expect(all.join(' ')).not.toMatch(/Number porting|Conference room device|Large meeting|Spam monitoring/);
    for (const old of OLD_TYPED) expect(all.join(' '), `an old typed price is still printed: ${old}`).not.toContain(old);
  });

  test('with no list from the server it says so in words, with no figure', async ({ page }) => {
    await open(page, '/admin-settings/billing/plans-pricing', { refuse: { '/api/company-addon/catalogue': refusal('Unavailable.', undefined, 500) } });
    const words = page.getByTestId('pricing-addons-words');
    await expect(words).toHaveText(
      'The add-ons for this account could not be read just now, so none are listed and no price is shown. Nothing about your plan has changed.',
    );
    expect(await words.innerText()).not.toMatch(/[$\d]/);
    await expect(page.getByTestId('pricing-addon')).toHaveCount(0);
  });

  test('a server that offers none is told apart from one that did not answer', async ({ page }) => {
    await open(page, '/admin-settings/billing/plans-pricing', { addonCatalogue: [] });
    await expect(page.getByTestId('pricing-addons-words')).toHaveText('No add-ons are on offer for this account.');
  });
});

test.describe('the plan comparison', () => {
  test('prints the server\'s add-ons and prices', async ({ page }) => {
    await open(page, '/admin-settings/billing/plan', { addonCatalogue: CATALOGUE });
    const addOns = page.getByTestId('compare-addon');
    await expect(addOns).toHaveCount(5);
    const row = (name: string) => addOns.filter({ hasText: name });
    await expect(row('Toll-free number').getByTestId('compare-addon-price')).toHaveText('$13.37');
    await expect(row('Toll-free number')).toContainText('a number a month');
    await expect(row('Fax line').getByTestId('compare-addon-price')).toHaveText('$9.50plus $2.00 once');
    await expect(row('Extra recording storage').getByTestId('compare-addon-price')).toHaveText('Price not set');
    const all = (await addOns.allInnerTexts()).join(' ');
    for (const old of OLD_TYPED) expect(all, `an old typed price is still printed: ${old}`).not.toContain(old);
  });

  test('with no list from the server it says so in words, with no figure', async ({ page }) => {
    await open(page, '/admin-settings/billing/plan', { refuse: { '/api/company-addon/catalogue': refusal('Unavailable.', undefined, 500) } });
    const words = page.getByTestId('compare-addons-words');
    await expect(words).toContainText('could not be read just now, so none are listed and no price is shown');
    expect(await words.innerText()).not.toMatch(/[$\d]/);
    await expect(page.getByTestId('compare-addon')).toHaveCount(0);
  });
});

test.describe('the example statement', () => {
  const openExample = async (page: Page, options: MockOptions = {}) => {
    await open(page, '/admin-settings/billing/statement', options);
    /* An administrator with nothing charged yet lands on the example. */
    await expect(page.getByText('Contact centre Premium — 8 seats').first()).toBeVisible();
  };

  test('prices its add-on lines from the server\'s catalogue', async ({ page }) => {
    await openExample(page, { addonCatalogue: CATALOGUE });
    const line = (label: string) => page.locator('tr').filter({ hasText: label });
    /* 1 toll-free number, 2 fax lines, 8 seats of AI copilot - at the server's prices. */
    await expect(line('Toll-free number')).toContainText('1 × $13.37');
    await expect(line('Fax line')).toContainText('2 × $9.50');
    await expect(line('Fax line')).toContainText('$19.00');
    await expect(line('AI Copilot')).toContainText('8 × $11.25');
    await expect(line('AI Copilot')).toContainText('$90.00');
    /* The brand registration is the catalogue's one-off fee, not a figure kept here. */
    await expect(line('Messaging compliance pack — one-off fee')).toContainText('$26.50');
    /* No price set: no line for it. */
    await expect(line('Extra recording storage')).toHaveCount(0);
  });

  test('with no catalogue it has no add-on figure and says why', async ({ page }) => {
    await openExample(page, { refuse: { '/api/company-addon/catalogue': refusal('Unavailable.', undefined, 500) } });
    await expect(
      page.getByText('Add-on prices come from this account’s add-on list, which could not be read just now, so the example shows no add-on lines.'),
    ).toBeVisible();
    for (const name of ['Toll-free number', 'Fax line', 'AI Copilot', 'Spam monitoring', 'Messaging brand registration']) {
      await expect(page.locator('tr').filter({ hasText: name })).toHaveCount(0);
    }
  });
});
