import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_POLICY,
  addMonths,
  addonAvailability,
  buildBill,
  cancelScheduled,
  classifyChange,
  cycleBounds,
  dueChanges,
  quotePlanChange,
  quoteSeats,
  replaceScheduled,
  resolvePayment,
  seatPrice,
  startTrial,
  topUpNeeded,
  type LicensingPolicy,
  type PricingPlan,
} from './rules';

/* Plans shaped like the server's /api/plan/list records. Prices are the ones the
   licensing guide prints, used here only as test inputs. */
const plan = (uuid: string, name: string, month: number, year: number | null, extra: Partial<PricingPlan> = {}): PricingPlan => ({
  uuid,
  plan_name: name,
  cost: [
    { type: 'MONTHLY', original_price: month },
    ...(year === null ? [] : [{ type: 'YEARLY', original_price: year }]),
  ],
  ...extra,
});

const standard = plan('bp-std', 'Business phone Standard', 20, 204);
const pro = plan('bp-pro', 'Business phone Pro', 32, 326);
const sell = plan('sell-ess', 'Sell Essentials', 45, 420, { product_line: 'SELL' });
const chat = plan('ai-chat', 'AI chat agent', 25, 255, { product_line: 'AI' });
const sellAdv = plan('sell-adv', 'Sell Advanced', 99, 1020, { product_line: 'SELL', sales_led: 1 });
const enterprise = plan('bp-ent', 'Business phone Enterprise', 0, null, { billing_model: 'QUOTE' });

const policy = (over: Partial<LicensingPolicy> = {}): LicensingPolicy => ({ ...DEFAULT_POLICY, ...over });

/* Today 14 Oct 2026, renewal 14 Nov 2026 (guide, Conventions). */
const TODAY = '2026-10-14';
const RENEWAL = '2026-11-14';

test('7.1 the monthly bill is the sum of seats at their own plan price', () => {
  const four = ['a', 'b', 'c', 'd'].map((seatId) => ({ seatId, plan: standard }));
  assert.equal(buildBill(four, [], 'MONTHLY', 0).totalCents, 8000);
  const mixed = [...four.slice(0, 3), { seatId: 'd', plan: chat }];
  assert.equal(buildBill(mixed, [], 'MONTHLY', 0).totalCents, 3 * 2000 + 2500);
});

test('bill adds add-ons and tax, and never bills an unpriced seat as zero', () => {
  const seats = [
    { seatId: 'a', plan: standard },
    { seatId: 'x', plan: enterprise },
  ];
  const bill = buildBill(seats, [{ addonId: 'intl', name: 'International calling pool', qty: 2, unitCents: 800 }], 'MONTHLY', 0.0825);
  assert.deepEqual(bill.unpriced, ['x']);
  assert.equal(bill.subtotalCents, 2000 + 1600);
  assert.equal(bill.taxCents, Math.round(3600 * 0.0825));
});

test('annual price is the yearly total, shown per month as a twelfth', () => {
  const p = seatPrice(pro, 'YEARLY')!;
  assert.equal(p.periodCents, 32600);
  assert.equal(p.perMonthCents, 2717);
  assert.equal(seatPrice(enterprise, 'MONTHLY'), null);
});

test('7.2 an immediate upgrade charges the full new price, not the difference', () => {
  const q = quotePlanChange({ from: standard, to: pro, cycle: 'MONTHLY', when: 'now', today: TODAY, renewal: RENEWAL, policy: policy() })!;
  assert.equal(q.kind, 'upgrade');
  assert.equal(q.charge.totalCents, 3200);
  assert.equal(q.scheduled, false);
  assert.equal(q.effective, TODAY);
});

test('7.2 the same upgrade under the prorated-difference policy charges only the days left', () => {
  const q = quotePlanChange({ from: standard, to: pro, cycle: 'MONTHLY', when: 'now', today: TODAY, renewal: RENEWAL, policy: policy({ upgradeCharge: 'prorated_difference' }) })!;
  const { days } = cycleBounds(RENEWAL, 'MONTHLY');
  assert.equal(days, 31);
  assert.equal(q.charge.totalCents, Math.round((1200 * 31) / 31));
  const mid = quotePlanChange({ from: standard, to: pro, cycle: 'MONTHLY', when: 'now', today: '2026-10-30', renewal: RENEWAL, policy: policy({ upgradeCharge: 'prorated_difference' }) })!;
  assert.equal(mid.charge.totalCents, Math.round((1200 * 15) / 31));
});

test('7.3 an upgrade from next month charges nothing today and starts at the renewal', () => {
  const q = quotePlanChange({ from: standard, to: pro, cycle: 'MONTHLY', when: 'renewal', today: TODAY, renewal: RENEWAL, policy: policy() })!;
  assert.equal(q.charge.totalCents, 0);
  assert.equal(q.scheduled, true);
  assert.equal(q.effective, RENEWAL);
});

test('7.4 a downgrade is ALWAYS at the next billing, whatever was asked, with nothing charged', () => {
  for (const when of ['now', 'renewal'] as const) {
    const q = quotePlanChange({ from: pro, to: standard, cycle: 'MONTHLY', when, today: TODAY, renewal: RENEWAL, policy: policy() })!;
    assert.equal(q.kind, 'downgrade');
    assert.equal(q.scheduled, true);
    assert.equal(q.effective, RENEWAL);
    assert.equal(q.charge.totalCents, 0);
    assert.deepEqual(q.whenOptions, []);
  }
});

test('an equal price counts as a downgrade, never as an immediate change', () => {
  const sameCost = plan('other', 'Other $32', 32, 326);
  assert.equal(classifyChange(pro, sameCost, 'MONTHLY'), 'downgrade');
});

test('7.5 an immediate upgrade on an annual subscription charges the whole year', () => {
  const q = quotePlanChange({ from: standard, to: pro, cycle: 'YEARLY', when: 'now', today: TODAY, renewal: '2027-03-26', policy: policy() })!;
  assert.equal(q.charge.totalCents, 32600);
});

test('a sales-led or quote plan cannot be moved to on a screen', () => {
  assert.equal(classifyChange(sell, sellAdv, 'MONTHLY'), 'sales');
  assert.equal(classifyChange(standard, enterprise, 'MONTHLY'), 'sales');
  assert.equal(quotePlanChange({ from: sell, to: sellAdv, cycle: 'MONTHLY', when: 'now', today: TODAY, renewal: RENEWAL, policy: policy() })!.charge.totalCents, 0);
});

test('moving to the plan you are on is refused', () => {
  assert.equal(classifyChange(pro, pro, 'MONTHLY'), 'same');
});

test('tax is added to a charge at the company rate', () => {
  const q = quotePlanChange({ from: standard, to: pro, cycle: 'MONTHLY', when: 'now', today: TODAY, renewal: RENEWAL, policy: policy({ taxRate: 0.0825 }) })!;
  assert.equal(q.charge.taxCents, Math.round(3200 * 0.0825));
  assert.equal(q.charge.totalCents, 3200 + Math.round(3200 * 0.0825));
});

test('7.7 a seat bought part-way through is prorated to the shared renewal date', () => {
  const full = quoteSeats(sell, 1, 'MONTHLY', '2026-10-14', RENEWAL, policy())!;
  assert.equal(full.charge.subtotalCents, 4500);
  const half = quoteSeats(sell, 1, 'MONTHLY', '2026-10-30', RENEWAL, policy())!;
  assert.equal(half.charge.subtotalCents, Math.round((4500 * 15) / 31));
  assert.equal(half.perPeriodCents, 4500);
  assert.equal(half.nextBill, RENEWAL);
  assert.equal(quoteSeats(enterprise, 1, 'MONTHLY', TODAY, RENEWAL, policy()), null);
  assert.equal(quoteSeats(sell, 0, 'MONTHLY', TODAY, RENEWAL, policy()), null);
});

test('7.6 a free trial ends after the trial days and the first bill is that day', () => {
  const t = startTrial('2026-10-14', 14);
  assert.equal(t.end, '2026-10-28');
  assert.equal(t.firstBill, '2026-10-28');
});

test('month arithmetic clamps to the end of a short month', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2026-11-14', -1), '2026-10-14');
  assert.equal(addMonths('2027-03-26', -12), '2026-03-26');
});

test('payment: credits-only is refused when short and reports how much is missing', () => {
  const short = resolvePayment(4500, 'credits', 2000);
  assert.equal(short.ok, false);
  assert.equal(short.shortByCents, 2500);
  const ok = resolvePayment(4500, 'credits', 23500);
  assert.equal(ok.ok, true);
  assert.equal(ok.creditsCents, 4500);
});

test('payment: card pays everything, and credits-then-card splits the charge', () => {
  assert.equal(resolvePayment(4500, 'card', 99999).cardCents, 4500);
  const split = resolvePayment(4500, 'credits_then_card', 3000);
  assert.deepEqual([split.creditsCents, split.cardCents, split.source], [3000, 1500, 'credits_and_card']);
  assert.equal(resolvePayment(0, 'credits', 0).source, 'none');
});

test('payment: a card remainder below the processor minimum is lifted without overcharging', () => {
  const p = resolvePayment(4500, 'credits_then_card', 4480);
  assert.equal(p.creditsCents + p.cardCents, 4500);
  assert.ok(p.cardCents >= 51);
});

test('auto top-up buys whole steps until the charge is covered', () => {
  assert.equal(topUpNeeded(4500, 2000, 10000), 10000);
  assert.equal(topUpNeeded(4500, 9000, 10000), 0);
  assert.equal(topUpNeeded(25000, 0, 10000), 30000);
});

test('scheduled changes: due ones run before the renewal bill; a new choice replaces the old', () => {
  let list = replaceScheduled([], { seatId: 's1', toPlanUuid: 'bp-pro', effective: RENEWAL, requestedBy: 'maya' });
  list = replaceScheduled(list, { seatId: 's1', toPlanUuid: 'bp-std', effective: RENEWAL, requestedBy: 'maya' });
  assert.equal(list.length, 1);
  assert.equal(list[0].toPlanUuid, 'bp-std');
  assert.equal(dueChanges(list, RENEWAL).length, 1);
  assert.equal(dueChanges(list, '2026-11-13').length, 0);
  assert.equal(cancelScheduled(list, 's1').length, 0);
});

test('add-ons are offered only from the catalogue row and the plan override', () => {
  assert.equal(addonAvailability({ purchasable: true, priceCents: 1500 }, null), 'ok');
  assert.equal(addonAvailability({ purchasable: true, priceCents: null }, null), 'contact_sales');
  assert.equal(addonAvailability({ purchasable: true, priceCents: 1500 }, { state: 'NOT_AVAILABLE' }), 'not_offered');
  assert.equal(addonAvailability({ purchasable: true, priceCents: 1500 }, { state: 'INCLUDED' }), 'included');
  assert.equal(addonAvailability({ purchasable: false, priceCents: 1500 }, null), 'not_on_sale');
  assert.equal(addonAvailability({ purchasable: true, priceCents: 1500 }, { state: 'ADD_ON', overridePriceCents: 900 }), 'ok');
  // an override price of 0 is not "free": it falls back to the catalogue price
  assert.equal(addonAvailability({ purchasable: true, priceCents: null }, { state: 'ADD_ON', overridePriceCents: 0 }), 'contact_sales');
  assert.equal(addonAvailability({ purchasable: true, priceCents: 1500 }, { state: 'ADD_ON', overridePriceCents: 0 }), 'ok');
  // a price hidden from the role is not "sold by Sales"
  assert.equal(addonAvailability({ purchasable: true, priceCents: null, priceHidden: true }, null), 'ok');
  assert.equal(addonAvailability({ purchasable: true, priceCents: null, priceHidden: true }, { state: 'NOT_AVAILABLE' }), 'not_offered');
});
