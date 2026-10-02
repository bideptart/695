import { expect, test, type Page } from '@playwright/test';
import {
  COPILOT_CATALOGUE_ROW,
  FAX_LINE_CATALOGUE_ROW,
  mockApi,
  refusal,
  signedIn,
  type MockOptions,
} from './support/api-mock';

/*
 * What the provider sets in the back office is what the tenant's Billing
 * screens say - for what a company HOLDS as much as for what is on offer.
 *
 * The catalogue row carries the switch an add-on turns on (`entitlement_key`),
 * whether this company's plan sells it, includes it or does not offer it, and
 * its price. The company's own rows (POST /api/company-addon/list) carry what
 * it holds. These read the pages against both:
 *
 *   - the badge on a card follows the server's switch and what is held, not a
 *     module the portal picked for that add-on;
 *   - an add-on that is no longer sold to the account - or no longer on the
 *     list at all - is still held, still renews, and can still be stopped;
 *   - Licences & resources prints what a held add-on costs, and "Included"
 *     only for one the plan includes;
 *   - the Summary says what is held and that its estimate is the seats.
 */

const INTERNATIONAL_ROW = {
  id: 'international',
  name: 'International calling pool',
  price: 23,
  setup_fee: 0,
  per: 'seat',
  max_qty: 500,
  purchasable: true,
  reason: null,
  entitlement_key: null,
  included: false,
  grants: { intl_pool_minutes: 1500 },
};
const COPILOT_ROW = { ...COPILOT_CATALOGUE_ROW, entitlement_key: 'advance_call_management.access.TRANSCRIPTION' };
const FAX_ROW = { ...FAX_LINE_CATALOGUE_ROW, entitlement_key: 'messages.action.send_fax' };

const held = (over: Record<string, unknown>) => ({
  uuid: 'held-1', addon_id: 'ai-copilot', name: 'AI Copilot', qty: 3, unit_price: '11.2500', setup_fee: '0.00',
  per: 'seat', status: 'ACTIVE', starts_at: '2026-09-16', ends_at: null, ...over,
});

const card = (page: Page, title: string) =>
  page.locator('section.mcm-setcard', { has: page.getByRole('heading', { name: title, exact: true }) });

const open = async (page: Page, path: string, options: MockOptions = {}) => {
  const api = await mockApi(page, options);
  await signedIn(page);
  await page.goto(path);
  return api;
};

test.describe('the badge on an add-on card', () => {
  test('follows the switch the server names and what is held, not a module of the plan', async ({ page }) => {
    await open(page, '/admin-settings/billing/add-ons', {
      /* A plan with fax and numbers; the calling-rates module is on, as it is
         on every plan with a price list, and the plan itself carries call
         transcription - the switch the copilot's row names. */
      fax: {},
      addonCatalogue: [INTERNATIONAL_ROW, COPILOT_ROW, FAX_ROW],
      heldAddons: [],
      faxLicence: { held: 0 },
      planFeatures: {
        calling_rates: { IS_SHOW: true },
        ai: { IS_SHOW: true },
        advance_call_management: { IS_SHOW: true, access: { TRANSCRIPTION: true } },
      },
    });
    await expect(page.getByRole('heading', { name: 'What this page can and cannot tell you' })).toBeVisible();

    /* None held, and no switch on its row: the calling-rates module being on
       does not put the international pool on the plan. */
    const international = card(page, 'International calling pool');
    await expect(international).toContainText('Not on your plan');
    await expect(international).toContainText('Add to your plan');

    /* The plan's own tree has the switch this row names. */
    await expect(card(page, 'AI Copilot')).toContainText('On your plan');

    /* The plan's tree says "send fax" - a switch from before fax was a
       licence - and the company holds no licence. Fax is counted, not
       switched: it is not on the plan. */
    const fax = card(page, 'Fax line');
    await expect(fax.getByTestId('fax-fact-Fax licences')).toHaveText('0 held · 0 in use · 0 spare');
    await expect(fax).toContainText('Not on your plan');

    await expect(page.getByText('1 of 3 are on your plan already.')).toBeVisible();
  });

  test('a switch that is off in the tree is not "on your plan", whatever module is on', async ({ page }) => {
    await open(page, '/admin-settings/billing/add-ons', {
      addonCatalogue: [COPILOT_ROW],
      heldAddons: [],
      planFeatures: { ai: { IS_SHOW: true }, advance_call_management: { IS_SHOW: true, access: { TRANSCRIPTION: false } } },
    });
    await expect(card(page, 'AI Copilot')).toContainText('Not on your plan');
  });
});

test.describe('an add-on the company\'s plan includes', () => {
  test('says so on its card, and stopping it does not quote a price it is not charged', async ({ page }) => {
    await open(page, '/admin-settings/billing/add-ons', {
      /* The back office marked the copilot Included on this company's plan:
         the catalogue answers price 0 and `included`. The held row keeps the
         catalogue's own price, which is not charged while the plan includes it. */
      addonCatalogue: [{ ...COPILOT_ROW, price: 0, included: true }],
      heldAddons: [held({})],
    });
    const copilot = card(page, 'AI Copilot');
    await expect(copilot.getByTestId('addon-price-words')).toHaveText('Included with your plan');
    await expect(copilot).toContainText('Included with your plan.');
    await expect(copilot).toContainText('On your plan: 3');
    await copilot.getByRole('button', { name: 'Stop' }).click();
    const question = page.getByTestId('stop-addon');
    await expect(question).toContainText('3, included with your plan stays on your plan until the end of the current plan period');
    await expect(question).not.toContainText('11.25');
  });
});

test.describe('an add-on that is held and no longer sold', () => {
  test('not sold on this plan any more: no Add, and it can still be stopped', async ({ page }) => {
    const api = await open(page, '/admin-settings/billing/add-ons', {
      addonCatalogue: [{ ...COPILOT_ROW, purchasable: false, reason: 'Not available on your plan.' }],
      heldAddons: [held({})],
    });
    const copilot = card(page, 'AI Copilot');
    await expect(copilot).toContainText('On your plan: 3');
    await expect(copilot).toContainText('Not available on your plan.');
    await expect(copilot).toContainText('What you already hold stays on your plan and renews with it until you stop it');
    await expect(copilot.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);

    await copilot.getByRole('button', { name: 'Stop' }).click();
    const question = page.getByTestId('stop-addon');
    await expect(question).toContainText('3 at $11.25 a seat a month');
    await question.getByRole('button', { name: 'Stop at the end of the period' }).click();
    await expect.poll(() => api.lastBody('/api/company-addon/cancel')).toEqual({ uuid: 'held-1' });
    await expect(page.getByText('The add-on will end with the current plan period.')).toBeVisible();
    /* Stopped: it says when it ends, and there is nothing left to stop. */
    await expect(copilot).toContainText('Stopping: 3 end ');
    await expect(copilot.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  });

  test('switched off in the back office: it has no card, and is listed with a way to stop it', async ({ page }) => {
    const api = await open(page, '/admin-settings/billing/add-ons', {
      /* The catalogue lists what is on offer. The copilot is not on it. */
      addonCatalogue: [INTERNATIONAL_ROW],
      heldAddons: [
        held({}),
        held({ uuid: 'held-2', qty: 1, status: 'CANCELLED', ends_at: '2026-10-16' }),
        held({ uuid: 'held-3', addon_id: 'spam-watch', name: 'Spam and robocall watch', qty: 1, status: 'ENDED', ends_at: '2026-09-16' }),
      ],
    });
    const section = page.getByTestId('addons-not-offered');
    await expect(section).toContainText('On your plan, and no longer on offer');
    const copilot = section.locator('section.mcm-setcard', { has: page.getByRole('heading', { name: 'AI Copilot', exact: true }) });
    await expect(copilot).toContainText('3 at $11.25 a seat a month');
    await expect(copilot).toContainText('Renews with your plan.');
    await expect(copilot).toContainText('1 at $11.25 a seat a month');
    await expect(copilot).toContainText('Stopping: ends');
    /* What has ended is not held, and is not listed. */
    await expect(section).not.toContainText('Spam and robocall watch');
    /* One Stop: the purchase still running. The stopped one has none. */
    await expect(copilot.getByRole('button', { name: 'Stop' })).toHaveCount(1);

    await copilot.getByRole('button', { name: 'Stop' }).click();
    await page.getByTestId('stop-addon').getByRole('button', { name: 'Stop at the end of the period' }).click();
    await expect.poll(() => api.lastBody('/api/company-addon/cancel')).toEqual({ uuid: 'held-1' });
    await expect(copilot.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  });

  test('everything held is on offer: no such section', async ({ page }) => {
    await open(page, '/admin-settings/billing/add-ons', { addonCatalogue: [COPILOT_ROW], heldAddons: [held({})] });
    await expect(card(page, 'AI Copilot')).toContainText('On your plan: 3');
    await expect(page.getByTestId('addons-not-offered')).toHaveCount(0);
  });

  test('while the catalogue cannot be read, nothing is called "no longer on offer"', async ({ page }) => {
    await open(page, '/admin-settings/billing/add-ons', { heldAddons: [held({})] });
    await expect(page.getByRole('heading', { name: 'What this page can and cannot tell you' })).toBeVisible();
    await expect(page.getByTestId('addons-not-offered')).toHaveCount(0);
  });
});

test.describe('Licences & resources', () => {
  const HELD = [
    held({}),
    held({ uuid: 'held-fax', addon_id: 'fax', name: 'Fax line', qty: 2, unit_price: '9.5000', per: 'number' }),
  ];
  const line = (page: Page, label: string) => page.locator('tr.mcm-soa-nested').filter({ hasText: label });

  test('a held add-on that is charged prints what it costs, not "Included"', async ({ page }) => {
    await open(page, '/admin-settings/billing/resources', { addonCatalogue: [COPILOT_ROW, FAX_ROW], heldAddons: HELD });
    await expect(line(page, 'AI Copilot')).toContainText('3 × $11.25');
    await expect(line(page, 'AI Copilot')).toContainText('$33.75');
    await expect(line(page, 'AI Copilot')).not.toContainText('Included');
    await expect(line(page, 'Fax line')).toContainText('$19.00');
    await expect(page.locator('tr.mcm-soa-subtotal')).toContainText('$52.75');
  });

  test('one the company\'s plan includes is printed as included, and is not in the total', async ({ page }) => {
    await open(page, '/admin-settings/billing/resources', {
      /* The back office marked the copilot Included on this company's plan. */
      addonCatalogue: [{ ...COPILOT_ROW, price: 0, included: true }, FAX_ROW],
      heldAddons: HELD,
    });
    const copilot = line(page, 'AI Copilot');
    await expect(copilot).toContainText('Included with your plan');
    await expect(copilot.locator('td.num').last()).toHaveText('Included');
    /* Not the price its row carries. */
    await expect(copilot).not.toContainText('11.25');
    await expect(copilot).not.toContainText('33.75');
    await expect(line(page, 'Fax line')).toContainText('$19.00');
    await expect(page.locator('tr.mcm-soa-subtotal')).toContainText('$19.00');
  });
});

test.describe('the Billing summary', () => {
  test('says which add-ons are held, and that the estimate does not include them', async ({ page }) => {
    await open(page, '/admin-settings/billing/summary', {
      heldAddons: [
        held({}),
        held({ uuid: 'held-fax', addon_id: 'fax', name: 'Fax line', qty: 2, unit_price: '0.0000', per: 'number' }),
        held({ uuid: 'held-stop', qty: 1, status: 'CANCELLED', ends_at: '2026-10-16' }),
      ],
    });
    /* An administrator with nothing charged lands on the example, which is
       nobody's account and says nothing about this one's add-ons. */
    await expect(page.getByText('Example only.')).toBeVisible();
    await expect(page.getByTestId('summary-held-addons')).toHaveCount(0);

    await page.getByRole('button', { name: 'Show my real billing' }).click();
    const note = page.getByTestId('summary-held-addons');
    await expect(note).toContainText('This account holds 3 × AI Copilot, 2 × Fax line.');
    await expect(note).toContainText('the next bill estimate above does not include them');
    await expect(note.getByRole('link', { name: 'Licences & resources' })).toBeVisible();
    /* Words and quantities; no price of its own. */
    expect(await note.innerText()).not.toContain('$');
  });

  test('holding nothing, it says nothing', async ({ page }) => {
    await open(page, '/admin-settings/billing/summary', { heldAddons: [] });
    await page.getByRole('button', { name: 'Show my real billing' }).click();
    await expect(page.getByText('No add-ons have been charged on this plan this period.')).toBeVisible();
    await expect(page.getByTestId('summary-held-addons')).toHaveCount(0);
  });
});

test.describe('Plans & pricing, in the portal', () => {
  /* What the portal used to print when it had no price list: the tiers of a
     catalogue typed into it, at that catalogue's prices. */
  const TYPED = ['$20.00', '$32.00', '$65.00', '$95.00', '$125.00', '$45.00', '$25.00'];
  const plan = {
    uuid: 'p-std', plan_name: 'Business phone Standard', product_line: 'BUSINESS', tier: 'Standard', tier_rank: 1,
    billing_model: 'PER_SEAT', show_on_pricing: 1, status: 'A', min_seats: 1, licenses: 50, free_calls: 999999999, free_sms: 100,
    cost: [
      { type: 'MONTHLY', original_price: 21.5, discount_price: 0, discount_enabled: false },
      { type: 'YEARLY', original_price: 258, discount_price: 0, discount_enabled: false },
    ],
  };

  test('the plans and prices are the records\'', async ({ page }) => {
    await open(page, '/admin-settings/billing/plans-pricing', { plans: [plan], addonCatalogue: [] });
    await expect(page.getByRole('heading', { name: 'Standard', exact: true })).toBeVisible();
    await expect(page.getByText('$21.50')).toBeVisible();
    await expect(page.getByTestId('pricing-plans-words')).toHaveCount(0);
  });

  test('with no price list from the server it says so, and prints no plan and no price', async ({ page }) => {
    await open(page, '/admin-settings/billing/plans-pricing', {
      addonCatalogue: [],
      refuse: { '/api/plan/list': refusal('Unavailable.', undefined, 500) },
    });
    const words = page.getByTestId('pricing-plans-words');
    await expect(words).toHaveText(
      'The price list could not be read just now, so no plans and no prices are shown. Nothing about your plan has changed. Reload the page to try again.',
    );
    expect(await words.innerText()).not.toMatch(/[$\d]/);
    /* No tier of the typed catalogue, no price of it, nothing to choose. */
    await expect(page.getByRole('button', { name: /^Choose / })).toHaveCount(0);
    await expect(page.getByText('standard published prices')).toHaveCount(0);
    const text = await page.locator('main, body').first().innerText();
    for (const old of TYPED) expect(text, `a typed price is still printed: ${old}`).not.toContain(old);
  });

  test('a price list with nothing on it is told apart from one that did not arrive', async ({ page }) => {
    await open(page, '/admin-settings/billing/plans-pricing', { plans: [], addonCatalogue: [] });
    await expect(page.getByTestId('pricing-plans-words')).toHaveText('No plans are on the price list for this account just now.');
    await expect(page.getByRole('button', { name: /^Choose / })).toHaveCount(0);
  });
});

test.describe('the public pricing page', () => {
  const cost = (m: number) => [
    { type: 'MONTHLY', original_price: m, discount_price: 0, discount_enabled: false },
    { type: 'YEARLY', original_price: m * 12, discount_price: 0, discount_enabled: false },
  ];
  const plan = (over: Record<string, unknown>) => ({
    product_line: 'BUSINESS', billing_model: 'PER_SEAT', show_on_pricing: 1, status: 'A', min_seats: 1, licenses: 50,
    free_calls: 999999999, free_sms: 100, did_count: 1,
    fax_rate_card_uuid: '8c0e5d5e-0000-4000-8000-00000000fa01',
    ...over,
  });
  const messages = (fax: boolean) => ({ plan_features: { messages: { IS_SHOW: true, access: { SMS: true, MMS: true, FAX: fax }, action: { send_fax: fax } } } });
  const PLANS = [
    /* The back office creates a plan with the FAX flag ON. It is still an add-on. */
    plan({ uuid: 'p-std', plan_name: 'Business phone Standard', tier: 'Standard', tier_rank: 1, cost: cost(21), features: messages(true) }),
    plan({ uuid: 'p-pro', plan_name: 'Business phone Pro', tier: 'Pro', tier_rank: 2, cost: cost(33), features: messages(false) }),
    /* No fax rate card: there is nothing to price a page by, so it is not sold fax. */
    plan({ uuid: 'p-lite', plan_name: 'Business phone Lite', tier: 'Lite', tier_rank: 3, cost: cost(44), features: messages(true), fax_rate_card_uuid: null }),
  ];

  test('fax is an add-on on every plan with fax rates, never a tick, and a dash where there are none', async ({ page }) => {
    await mockApi(page, { plans: PLANS });
    await page.goto('/pricing');
    const table = page.locator('table.pp-table');
    await expect(table).toBeVisible();
    const row = table.locator('tr').filter({ has: page.getByRole('rowheader', { name: 'Internet fax', exact: true }) });
    const cells = row.locator('td');
    await expect(cells).toHaveCount(4);
    /* Standard, Pro, Lite, and the quoted Enterprise rung the page adds. */
    await expect(cells.nth(0)).toHaveText('Add-on');
    await expect(cells.nth(1)).toHaveText('Add-on');
    await expect(cells.nth(2)).toContainText('Not included');
    await expect(cells.nth(3)).toHaveText('Add-on');
    await expect(row.locator('.pp-tick')).toHaveCount(0);
  });
});
