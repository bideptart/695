import { expect, test, type Page } from '@playwright/test';
import { mockApi, refusal, signedIn, type MockOptions } from './support/api-mock';

/*
 * Two answers from the server, and what Billing and the pricing page do with
 * them.
 *
 * THE NEXT BILL. POST /api/user/current-plan-detail carries
 *
 *     next_bill: { plan_amount, addons: [{ addon_id, name, qty, unit_price,
 *                  amount, included }], addons_amount, total }
 *
 * before tax - the plan at the company's own terms and every add-on it holds.
 * Billing used to make a "next bill" itself: the list price of a seat times
 * the seats, which left out a discount and every add-on. It prints the
 * server's now, part by part, and where the answer carries no `next_bill` it
 * shows what it showed before.
 *
 * WHAT EACH PLAN SELLS. Every row of GET /api/plan/list - the one endpoint the
 * signed-out pricing page and Billing both read - carries
 *
 *     addons: [{ id, name, per, state, price, setup_fee, purchasable, reason }]
 *
 * as THAT plan is sold each add-on. The comparisons used to print the word
 * "Add-on" from a list typed into the portal, the same on every plan. They
 * print the row's own state now: included, a price, or a dash with the reason.
 *
 * The names and figures below are ones the portal never held, so anything on
 * the page can only have come from the mocked server.
 */

const open = async (page: Page, path: string, options: MockOptions = {}) => {
  const api = await mockApi(page, options);
  await signedIn(page);
  await page.goto(path);
  return api;
};

/* ------------------------------------------------------------------ next bill */

/* A discounted plan: the list price of a seat is $20, the company pays $17.35,
   for 4 seats. Two add-ons held: one charged, one its plan includes. */
const RENEWS = new Date(Date.now() + 16 * 86_400_000).toISOString().slice(0, 10);
const PLAN_DETAIL = {
  current_plan_details: {
    plan_uuid: 'p-std', plan_name: 'Business phone Standard', is_trial: 'N', plan_status: 'ACTIVE',
    original_price: 20, discount_enabled: true, discount_price: 17.35, plan_duration: 1,
  },
  next_billing_details: { original_price: 20, next_billing_amount: 80, next_billing_date: RENEWS },
  license_detail: { total_licenses: 4, used_licenses: 2, free_licenses: 2, payable_licenses: 4 },
};
const NEXT_BILL = {
  plan_amount: 69.4,
  addons: [
    { addon_id: 'fax', name: 'Paper-free fax', qty: 2, unit_price: 7.25, amount: 14.5, included: false },
    { addon_id: 'ai-copilot', name: 'Call notes', qty: 4, unit_price: 11, amount: 0, included: true },
  ],
  addons_amount: 14.5,
  total: 83.9,
};
const HELD = [
  { uuid: 'h1', addon_id: 'fax', name: 'Paper-free fax', qty: 2, unit_price: '7.2500', setup_fee: '0.00', per: 'number', status: 'ACTIVE', starts_at: '2026-09-16', ends_at: null },
  { uuid: 'h2', addon_id: 'ai-copilot', name: 'Call notes', qty: 4, unit_price: '11.0000', setup_fee: '0.00', per: 'seat', status: 'ACTIVE', starts_at: '2026-09-16', ends_at: null },
];

test.describe('the next bill, from the server', () => {
  test('the Plan screen prints the plan, each held add-on and the total, before tax', async ({ page }) => {
    await open(page, '/admin-settings/billing/plan', { planDetail: { ...PLAN_DETAIL, next_bill: NEXT_BILL }, heldAddons: HELD });
    const bill = page.getByTestId('next-bill');
    await expect(bill).toContainText('Next bill, before tax');

    const plan = bill.getByTestId('next-bill-plan');
    await expect(plan).toContainText('Business phone Standard');
    await expect(plan).toContainText('4 seats');
    /* The discount is in it: 4 × $17.35, as the server worked it out - not the
       list price of a seat times four. */
    await expect(plan).toContainText('$69.40');

    const addOns = bill.getByTestId('next-bill-addon');
    await expect(addOns).toHaveCount(2);
    await expect(addOns.nth(0)).toContainText('2 × Paper-free fax');
    await expect(addOns.nth(0)).toContainText('$7.25 each');
    await expect(addOns.nth(0)).toContainText('$14.50');
    /* The one the plan includes says so, and shows no charge. */
    await expect(addOns.nth(1)).toContainText('4 × Call notes');
    await expect(addOns.nth(1)).toContainText('Included with your plan');
    await expect(addOns.nth(1)).toContainText('No charge');
    await expect(addOns.nth(1)).not.toContainText('$');

    await expect(bill.getByTestId('next-bill-total')).toContainText('Total, before tax');
    await expect(bill.getByTestId('next-bill-total')).toContainText('$83.90');
    await expect(page.getByTestId('next-bill-headline')).toContainText('$83.90');
    await expect(page.getByTestId('next-bill-headline')).toContainText('before tax');

    /* The sum the page used to make is nowhere: $20 × 4. */
    await expect(page.getByText('Next billing charges for')).toHaveCount(0);
    await expect(bill).not.toContainText('$80.00');
    /* And a company on a discount is not told its plan changes at renewal. */
    await expect(page.getByText('Your plan changes at the next renewal')).toHaveCount(0);
    /* The seats panel beside it says the same plan figure. */
    await expect(page.getByTestId('seats-next-amount')).toHaveText('($69.40/month, before tax)');
  });

  test('the Summary prints the same bill, and its estimate is the server\'s total', async ({ page }) => {
    await open(page, '/admin-settings/billing/summary', { planDetail: { ...PLAN_DETAIL, next_bill: NEXT_BILL }, heldAddons: HELD });
    await page.getByRole('button', { name: 'Show my real billing' }).click();

    const estimate = page.locator('.mcm-soa-fig').filter({ hasText: 'Next bill estimate' });
    await expect(estimate.locator('.mcm-soa-fig-v')).toHaveText('$83.90');
    await expect(estimate.locator('.mcm-soa-fig-s')).toHaveText('Plan $69.40 · add-ons $14.50 · before tax');

    const bill = page.getByTestId('next-bill');
    await expect(bill.getByTestId('next-bill-plan')).toContainText('$69.40');
    await expect(bill.getByTestId('next-bill-addon')).toHaveCount(2);
    await expect(bill.getByTestId('next-bill-addon').nth(0)).toContainText('2 × Paper-free fax');
    await expect(bill.getByTestId('next-bill-addon').nth(0)).toContainText('$14.50');
    await expect(bill.getByTestId('next-bill-addon').nth(1)).toContainText('Included with your plan');
    await expect(bill.getByTestId('next-bill-addon').nth(1)).toContainText('No charge');
    await expect(bill.getByTestId('next-bill-total')).toContainText('$83.90');
    /* The add-ons are in the estimate now, so nothing says they are not. */
    await expect(page.getByTestId('summary-held-addons')).toHaveCount(0);
    await expect(page.getByText('does not include them')).toHaveCount(0);
  });

  test('a part the server could not work out is said in words, never as $0', async ({ page }) => {
    await open(page, '/admin-settings/billing/plan', {
      planDetail: {
        ...PLAN_DETAIL,
        next_bill: { plan_amount: 69.4, addons: [{ addon_id: 'fax', name: 'Paper-free fax', qty: 2, unit_price: null, amount: null, included: false }], addons_amount: null, total: null },
      },
    });
    const bill = page.getByTestId('next-bill');
    await expect(bill.getByTestId('next-bill-plan')).toContainText('$69.40');
    await expect(bill.getByTestId('next-bill-addon')).toContainText('Not available yet');
    await expect(bill.getByTestId('next-bill-total')).toContainText('Not available yet');
    await expect(page.getByTestId('next-bill-headline')).toContainText('Not available yet');
    for (const part of ['next-bill-addon', 'next-bill-total']) {
      await expect(bill.getByTestId(part)).not.toContainText('$');
    }
  });

  test('an add-on held at no charge says "No charge", and is not called included', async ({ page }) => {
    await open(page, '/admin-settings/billing/plan', {
      planDetail: {
        ...PLAN_DETAIL,
        /* Held at a price of nothing, and not included by the plan. */
        next_bill: { plan_amount: 69.4, addons: [{ addon_id: 'fax', name: 'Paper-free fax', qty: 1, unit_price: 0, amount: 0, included: false }], addons_amount: 0, total: 69.4 },
      },
    });
    const line = page.getByTestId('next-bill').getByTestId('next-bill-addon');
    await expect(line).toContainText('1 × Paper-free fax');
    await expect(line).toContainText('No charge');
    await expect(line).not.toContainText('Included');
    await expect(line).not.toContainText('$');
  });

  /* A cancellation is waiting for the period to end. The server then sends a
     bill of zeros - nothing will be charged - and a bare "$0.00" would read as
     a price. The Plan screen already drops its next-bill card for this; the
     Summary and the seats panel say what the zeros mean. */
  const CANCELLING: MockOptions = {
    planDetail: { ...PLAN_DETAIL, next_bill: { plan_amount: 0, addons: [], addons_amount: 0, total: 0 } },
    planInfo: { plan_requests: { uuid: 'req-cancel', plan_uuid: 'p-std', action_type: 'CANCEL', status: 'P' } },
  };

  test('a pending cancellation: the Summary says so instead of printing a $0 bill', async ({ page }) => {
    await open(page, '/admin-settings/billing/summary', CANCELLING);
    await page.getByRole('button', { name: 'Show my real billing' }).click();
    const estimate = page.locator('.mcm-soa-fig').filter({ hasText: 'Next bill estimate' });
    await expect(estimate.getByTestId('next-bill-estimate')).toHaveText('No further bill');
    await expect(estimate.locator('.mcm-soa-fig-s')).toHaveText('A cancellation is pending, so nothing will be charged when this period ends.');
    await expect(estimate).not.toContainText('$0');
    await expect(page.getByTestId('next-bill')).toHaveCount(0);
  });

  test('a pending cancellation: the Plan screen prints no next bill and no seat price of $0', async ({ page }) => {
    await open(page, '/admin-settings/billing/plan', CANCELLING);
    await expect(page.getByText('A cancellation request is')).toBeVisible();
    await expect(page.getByTestId('next-bill')).toHaveCount(0);
    await expect(page.getByTestId('next-bill-headline')).toHaveCount(0);
    await expect(page.getByTestId('seats-next-amount')).toHaveCount(0);
  });

  test('a server that sends no next_bill: the Plan screen shows what it showed before', async ({ page }) => {
    await open(page, '/admin-settings/billing/plan', { planDetail: PLAN_DETAIL, heldAddons: HELD });
    await expect(page.getByText('Next billing charges for 4 licenses :')).toBeVisible();
    await expect(page.getByText('$20.00 X 4 = $80.00')).toBeVisible();
    await expect(page.getByTestId('next-bill')).toHaveCount(0);
    await expect(page.getByTestId('next-bill-headline')).toHaveCount(0);
    await expect(page.getByTestId('seats-next-amount')).toHaveText('($80.00/month)');
  });

  test('and so does the Summary, which still says its estimate is the seats', async ({ page }) => {
    await open(page, '/admin-settings/billing/summary', { planDetail: PLAN_DETAIL, heldAddons: HELD });
    await page.getByRole('button', { name: 'Show my real billing' }).click();
    const estimate = page.locator('.mcm-soa-fig').filter({ hasText: 'Next bill estimate' });
    await expect(estimate.locator('.mcm-soa-fig-v')).toHaveText('$80.00');
    await expect(estimate.locator('.mcm-soa-fig-s')).toHaveText('4 seats × $20.00 a seat');
    await expect(page.getByTestId('next-bill')).toHaveCount(0);
    await expect(page.getByTestId('summary-held-addons')).toContainText('the next bill estimate above does not include them');
  });
});

/* --------------------------------------------------------- what each plan sells */

const cost = (m: number) => [
  { type: 'MONTHLY', original_price: m, discount_price: 0, discount_enabled: false },
  { type: 'YEARLY', original_price: m * 12, discount_price: 0, discount_enabled: false },
];
const plan = (over: Record<string, unknown>) => ({
  product_line: 'BUSINESS', billing_model: 'PER_SEAT', show_on_pricing: 1, status: 'A', min_seats: 1, licenses: 50,
  free_calls: 999999999, free_sms: 100, did_count: 1,
  /* The plan's own FAX flag is on, as the back office leaves it on every new
     plan. It decides nothing about the add-on. */
  features: { plan_features: { messages: { IS_SHOW: true, access: { SMS: true, MMS: true, FAX: true }, action: { send_fax: true } } } },
  ...over,
});
const fax = (state: string, over: Record<string, unknown> = {}) => ({
  id: 'fax', name: 'Paper-free fax', per: 'number', state, price: 7.25, setup_fee: 1.5, purchasable: true, reason: null, ...over,
});
const rooms = (state: string, over: Record<string, unknown> = {}) => ({
  id: 'big-rooms', name: 'Bigger rooms', per: 'account', state, price: 31, setup_fee: 0, purchasable: true, reason: null, ...over,
});
/* The server's sentence for a plan that is not sold fax. It is written for the
   signed-in company about its own plan. */
const NOT_SOLD = 'Fax is not available on your plan yet.';
const BY_THE_PLAN = 'Not available on this plan.';
const NUMBERS_PAGE = 'Bought on the Numbers page, where the number itself is chosen.';
const tollFree = (over: Record<string, unknown> = {}) => ({
  id: 'toll-free', name: 'Freephone number', per: 'number', state: 'ADD_ON', price: 12.5, setup_fee: 0, purchasable: false, reason: NUMBERS_PAGE, ...over,
});
const BARE_PLANS = [
  plan({ uuid: 'p-std', plan_name: 'Business phone Standard', tier: 'Standard', tier_rank: 1, cost: cost(21) }),
  plan({ uuid: 'p-pro', plan_name: 'Business phone Pro', tier: 'Pro', tier_rank: 2, cost: cost(33) }),
  plan({ uuid: 'p-max', plan_name: 'Business phone Max', tier: 'Max', tier_rank: 3, cost: cost(44) }),
];
/* Standard includes fax; Pro sells it at its own price; Max does not sell it -
   and, as the server sends it, that entry still carries the catalogue's price.
   A freephone number is on every plan and is not bought from the Add-ons page. */
const PLANS = [
  { ...BARE_PLANS[0], addons: [fax('INCLUDED', { price: 0, setup_fee: 0 }), rooms('ADD_ON'), tollFree()] },
  { ...BARE_PLANS[1], addons: [fax('ADD_ON', { price: 4.4 }), rooms('ADD_ON', { price: null }), tollFree()] },
  { ...BARE_PLANS[2], addons: [fax('NOT_AVAILABLE', { price: 10, purchasable: false, reason: NOT_SOLD }), rooms('ADD_ON'), tollFree()] },
];

test.describe('the public pricing page, signed out', () => {
  const rowOf = (page: Page, name: string) =>
    page.locator('table.pp-table tr').filter({ has: page.getByRole('rowheader', { name, exact: true }) });

  test('each plan column says how that plan is sold fax: included, its own price, not sold', async ({ page }) => {
    const api = await mockApi(page, { plans: PLANS });
    await page.goto('/pricing');
    await expect(page.locator('table.pp-table')).toBeVisible();
    /* Nobody is signed in, and the one request for plans is the plan list. */
    expect(api.count('/api/plan/list')).toBeGreaterThan(0);
    expect(api.count('/api/company-addon/catalogue')).toBe(0);

    const cells = rowOf(page, 'Paper-free fax').locator('td');
    /* Standard, Pro, Max, and the quoted Enterprise rung the page adds. */
    await expect(cells).toHaveCount(4);
    await expect(cells.nth(0)).toHaveText('Included');
    await expect(cells.nth(1)).toContainText('$4.40 a number a month');
    await expect(cells.nth(1)).toContainText('plus $1.50 once');
    /* A dash, explained on hover and on keyboard focus - by the plan. Nobody
       is signed in, so the server's sentence about "your plan" is not shown,
       and neither is the catalogue price that entry carries. */
    const dash = cells.nth(2).locator('.pp-hinted');
    await expect(dash).toHaveAttribute('data-hint', BY_THE_PLAN);
    await expect(cells.nth(2)).not.toContainText('$');
    await expect(cells.nth(2)).not.toContainText('your plan');
    await dash.focus();
    await expect(dash).toBeFocused();
    expect(await dash.evaluate((el) => getComputedStyle(el, '::after').content)).toContain(BY_THE_PLAN);
    await expect(page.getByText(NOT_SOLD)).toHaveCount(0);
    /* The rung with no record behind it was given no price, and prints none. */
    await expect(cells.nth(3)).toHaveText('As agreed');
    /* No tick anywhere on the row, whatever the plans' own FAX flags say. */
    await expect(rowOf(page, 'Paper-free fax').locator('.pp-tick')).toHaveCount(0);

    const big = rowOf(page, 'Bigger rooms').locator('td');
    await expect(big.nth(0)).toHaveText('$31 a account a month');
    await expect(big.nth(1)).toHaveText('Price not set');
    await expect(big.nth(2)).toHaveText('$31 a account a month');

    /* Not sold from the Add-ons page: said as that, with no price to buy it at
       and - signed out - without the server's sentence. */
    const freephone = rowOf(page, 'Freephone number').locator('td');
    await expect(freephone.nth(0)).toContainText('Sold separately');
    await expect(freephone.nth(0)).not.toContainText('$');
    await expect(page.getByText(NUMBERS_PAGE)).toHaveCount(0);

    /* Nothing from a list of the portal's own. */
    for (const typed of ['Internet fax', 'Automatic spam call detection', 'Large meetings', 'Meeting room devices']) {
      await expect(page.getByRole('rowheader', { name: typed, exact: true })).toHaveCount(0);
    }
    await expect(page.locator('table.pp-table td').filter({ hasText: /^Add-on$/ })).toHaveCount(0);
    await expect(page.getByTestId('pp-addons-words')).toHaveCount(0);
  });

  for (const [shape, plans] of [
    ['no `addons` on the plan rows (the old server)', BARE_PLANS],
    ['`addons: null` on the plan rows (the server could not read its add-ons)', BARE_PLANS.map((row) => ({ ...row, addons: null }))],
  ] as const) {
    test(`${shape}: a sentence, and no list of the page's own`, async ({ page }) => {
      await mockApi(page, { plans: plans as any });
      await page.goto('/pricing');
      await expect(page.locator('table.pp-table')).toBeVisible();
      const words = page.getByTestId('pp-addons-words');
      await expect(words).toContainText('is shown on the Add-ons page in Billing once you are signed in');
      expect(await words.innerText()).not.toMatch(/[$\d]/);
      await expect(page.getByRole('rowheader', { name: 'Internet fax', exact: true })).toHaveCount(0);
      await expect(page.locator('table.pp-table td').filter({ hasText: /^Add-on$/ })).toHaveCount(0);
      await expect(page.locator('.pp-groupname').filter({ hasText: /^Add-ons$/ })).toHaveCount(0);
    });
  }
});

test.describe('Billing\'s plan comparison', () => {
  const rowOf = (page: Page, name: string) => page.getByTestId('plan-addon-row').filter({ hasText: name });

  test('shows the same three plans the same way, in the screen\'s own money', async ({ page }) => {
    await open(page, '/admin-settings/billing/plan', { plans: PLANS, addonCatalogue: [] });
    await expect(page.getByText('Add-ons on each plan').first()).toBeVisible();

    const cells = rowOf(page, 'Paper-free fax').getByTestId('plan-addon-cell');
    await expect(cells).toHaveCount(3);
    await expect(cells.nth(0)).toHaveText('Included');
    await expect(cells.nth(1)).toContainText('$4.40 a number a month');
    await expect(cells.nth(1)).toContainText('plus $1.50 once');
    /* A dash, with the reason there for a mouse and for the keyboard: worded
       by the plan first, then - somebody is signed in here - the server's own
       sentence. No price, though the entry carries the catalogue's. */
    const dash = cells.nth(2).getByTestId('plan-addon-hint');
    await expect(dash).toHaveAttribute('title', `${BY_THE_PLAN} ${NOT_SOLD}`);
    await expect(cells.nth(2)).not.toContainText('$');
    await expect(cells.nth(2).getByRole('tooltip', { includeHidden: true })).toBeHidden();
    await dash.focus();
    await expect(cells.nth(2).getByRole('tooltip')).toBeVisible();
    await expect(cells.nth(2).getByRole('tooltip')).toHaveText(`${BY_THE_PLAN} ${NOT_SOLD}`);

    const big = rowOf(page, 'Bigger rooms').getByTestId('plan-addon-cell');
    await expect(big.nth(0)).toHaveText('$31.00 a account a month');
    await expect(big.nth(1)).toHaveText('Price not set');

    /* Not sold from the Add-ons page: "Sold separately", no price, and the
       server's sentence for where it is bought. */
    const freephone = rowOf(page, 'Freephone number').getByTestId('plan-addon-cell');
    await expect(freephone.nth(0)).toContainText('Sold separately');
    await expect(freephone.nth(0)).not.toContainText('$');
    await expect(freephone.nth(0).getByTestId('plan-addon-hint')).toHaveAttribute('title', NUMBERS_PAGE);
    await expect(page.getByTestId('compare-plan-addons-words')).toHaveCount(0);
  });

  for (const [shape, plans] of [
    ['no `addons` on the plan rows (the old server)', BARE_PLANS],
    ['`addons: null` on the plan rows', BARE_PLANS.map((row) => ({ ...row, addons: null }))],
  ] as const) {
    test(`${shape}: a sentence, and no add-on rows`, async ({ page }) => {
      await open(page, '/admin-settings/billing/plan', { plans: plans as any, addonCatalogue: [] });
      await expect(page.getByTestId('compare-plan-addons-words')).toContainText('on the Add-ons page');
      await expect(page.getByTestId('plan-addon-row')).toHaveCount(0);
      await expect(page.getByText('Add-ons on each plan')).toHaveCount(0);
    });
  }
});

/* ------------------------------------------- a plan change the server refuses */

/*
 * Scheduling a plan change (POST /api/plan/change/request) and withdrawing one
 * (GET /api/plan/cancel/request/:uuid) now ask the server for the billing
 * permission, and a move is refused for a plan that is not for sale or a cycle
 * it has no price for. Whatever the server says is what the person is told -
 * and nothing says the change was made.
 */
test.describe('a plan change the server refuses', () => {
  const NOT_ALLOWED = 'You do not have permission to change what this company pays for.';
  const BILLING_ON = { billing: { IS_SHOW: true, action: { change_plan: true, request_plan: true } } };
  const base: MockOptions = { plans: BARE_PLANS, addonCatalogue: [], planDetail: PLAN_DETAIL, planFeatures: BILLING_ON };

  const scheduleAnUpgrade = async (page: Page) => {
    await page.getByRole('button', { name: 'Change Plan', exact: true }).click();
    await page.getByRole('button', { name: 'Upgrade', exact: true }).first().click();
    /* "Upgrade at the end of the current billing cycle" is the choice already made. */
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  };

  test('somebody without the billing permission is told so in the server\'s words', async ({ page }) => {
    const api = await open(page, '/admin-settings/billing/plan', {
      ...base,
      refuse: { '/api/plan/change/request': refusal(NOT_ALLOWED, 'billing.action.change_plan') },
    });
    await scheduleAnUpgrade(page);
    await expect.poll(() => api.count('/api/plan/change/request')).toBe(1);
    await expect(page.getByText(NOT_ALLOWED).first()).toBeVisible();
    await expect(page.getByText('Plan upgraded successfully')).toHaveCount(0);
  });

  for (const sentence of ['That plan cannot be chosen.', 'That plan has no price for the billing cycle chosen.', 'That billing cycle cannot be chosen.']) {
    test(`a move the server will not make: "${sentence}"`, async ({ page }) => {
      const api = await open(page, '/admin-settings/billing/plan', {
        ...base,
        refuse: { '/api/plan/change/request': refusal(sentence, undefined, 422) },
      });
      await scheduleAnUpgrade(page);
      await expect.poll(() => api.count('/api/plan/change/request')).toBe(1);
      await expect(page.getByText(sentence).first()).toBeVisible();
      await expect(page.getByText('Plan upgraded successfully')).toHaveCount(0);
    });
  }

  test('withdrawing a requested change without the permission: the server\'s words, and the request stays', async ({ page }) => {
    const api = await open(page, '/admin-settings/billing/plan', {
      ...base,
      planInfo: { plan_requests: { uuid: 'req-1', plan_uuid: 'p-pro', action_type: 'UPGRADE', duration: 1, status: 'P', created_at: '2026-10-01T10:00:00Z' } },
      refuse: { '/api/plan/cancel/request/req-1': refusal(NOT_ALLOWED, 'billing.action.change_plan') },
    });
    await page.getByRole('button', { name: 'Cancel Request Plan' }).click();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(() => api.count('/api/plan/cancel/request/req-1')).toBe(1);
    await expect(page.getByText(NOT_ALLOWED).first()).toBeVisible();
    await expect(page.getByText(/cancelled successfully/i)).toHaveCount(0);
    /* The request is still there, behind the question that is still open. */
    await expect(page.locator('h6', { hasText: 'Requested Plan' })).toHaveCount(1);
  });
});
