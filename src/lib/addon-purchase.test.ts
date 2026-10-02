import test from 'node:test';
import assert from 'node:assert/strict';
import { buyPayloadOf, heldLicenceLines, heldMonthlyTotal, heldQty, quoteLines, type AddonQuote, type HeldAddon } from './addon-purchase';

const TYPES = { NEW_CARD: 'new-card', SAVED_CARD: 'saved-card' };

const quote: AddonQuote = {
  addon_id: 'compliance',
  name: 'Messaging compliance pack',
  per: 'brand',
  qty: 2,
  monthly_price: 10,
  setup_fee: 25,
  prorated_unit: 5,
  actual_cost: 30,
  sub_total: 60,
  monthly_total: 20,
  plan_days: 30,
  remaining_days: 15,
  tax_calculation_id: 'taxcalc_1',
  tax_amount: 4.95,
  tax_percentage: 8.25,
  total_amount: 64.95,
  tax_note: null,
  period_end: '2026-09-30',
};

test('buyPayloadOf: a new card sends its payment method, a saved card its uuid', () => {
  const fresh = buyPayloadOf(quote, { paymentType: 'NEW_CARD', id: 'pm_1' }, TYPES);
  assert.deepEqual(fresh, {
    addon_id: 'compliance',
    qty: 2,
    payment: { tax_calculation_id: 'taxcalc_1', type: 'new-card', charge_amount: 64.95, payment_method_id: 'pm_1' },
  });
  const saved = buyPayloadOf(quote, { paymentType: 'SAVED_CARD', uuid: 'card-9' }, TYPES);
  assert.equal(saved.payment.type, 'saved-card');
  assert.equal((saved.payment as any).card_id, 'card-9');
  assert.equal('payment_method_id' in saved.payment, false);
});

test('quoteLines: prorated part, registration, tax, total today, then monthly', () => {
  const lines = quoteLines(quote);
  assert.deepEqual(
    lines.map((l) => [l.label, l.amount]),
    [
      ['2 × Messaging compliance pack, rest of this period', 10],
      ['Registration, 2 brands', 50],
      ['Tax (8.25%)', 4.95],
      ['Total today', 64.95],
      ['Then, each month', 20],
    ],
  );
  assert.match(lines[0].note ?? '', /15 days left of 30/);
});

test('quoteLines: a tax rate the server did not send is not printed as 0.00%', () => {
  const lines = quoteLines({ ...quote, tax_percentage: undefined as any });
  const tax = lines.find((l) => /^Tax/.test(l.label));
  assert.equal(tax?.label, 'Tax', 'the amount is the server\'s; the rate is left out, not made 0');
  assert.equal(tax?.amount, 4.95);
  assert.equal(quoteLines({ ...quote, tax_percentage: 0 }).find((l) => /^Tax/.test(l.label))?.label, 'Tax (0.00%)', 'a rate of 0 the server SENT is a rate');
});

test('quoteLines: no registration line without a fee; untaxed quote says why', () => {
  const lines = quoteLines({ ...quote, setup_fee: 0, tax_calculation_id: null, tax_amount: 0, tax_note: 'Tax could not be calculated: no billing address', total_amount: 10 });
  assert.equal(lines.some((l) => /Registration/.test(l.label)), false);
  const tax = lines.find((l) => l.label === 'Tax');
  assert.equal(tax?.amount, null, 'unknown, not zero');
  assert.match(tax?.note ?? '', /no billing address/);
  assert.deepEqual(quoteLines(null), []);
});

const held: HeldAddon[] = [
  { uuid: 'a', addon_id: 'ai-copilot', name: 'AI Copilot', qty: 3, unit_price: 10, setup_fee: 0, per: 'seat', status: 'ACTIVE', starts_at: '2026-09-01', ends_at: null },
  { uuid: 'b', addon_id: 'ai-copilot', name: 'AI Copilot', qty: 2, unit_price: 10, setup_fee: 0, per: 'seat', status: 'CANCELLED', starts_at: '2026-08-01', ends_at: '2026-09-30' },
  { uuid: 'c', addon_id: 'spam-watch', name: 'Spam and robocall watch', qty: 1, unit_price: 15, setup_fee: 0, per: 'number', status: 'ENDED', starts_at: '2026-07-01', ends_at: '2026-08-31' },
];

test('heldQty: active and cancelled-but-paid count; ended do not', () => {
  assert.equal(heldQty(held, 'ai-copilot'), 5);
  assert.equal(heldQty(held, 'spam-watch'), 0);
  assert.equal(heldQty(undefined, 'ai-copilot'), 0);
});

test('heldLicenceLines: nested, qty × unit, cancelled says when it ends, ended hidden', () => {
  const lines = heldLicenceLines(held, (d) => `on ${d}`);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].nested, true);
  assert.equal(lines[0].amount, 30);
  assert.equal(lines[0].detail, '3 × $10 a seat a month');
  assert.equal(lines[1].amount, 20);
  assert.match(lines[1].detail ?? '', /ends on 2026-09-30/);
  assert.equal(heldMonthlyTotal(held), 50);
  assert.equal(heldMonthlyTotal([]), 0);
  assert.equal(heldMonthlyTotal([{ ...held[0], unit_price: 'x' as any }]), null, 'unknown price makes the total unknown');
});
