import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exampleStatement, buildStatement } from './statement';
import { readCatalogue } from './addons';
import {
  addOnsOf,
  examplePaymentMethodOf,
  invoiceRowsFromStatement,
  invoiceRowsOf,
  invoiceWord,
  paymentMethodOf,
  summaryOf,
} from './billing-summary';

/* Shapes as /api/billing/list and current-plan-detail return them (15 Sep 2026). */
const txn = (type: string, total: number, status = 'completed', created_at = '2026-09-10T10:00:00Z', extra: any = {}) => ({
  type,
  status,
  created_at,
  bill_no: `B-${type.slice(0, 3)}-${total}`,
  tax_detail: { total_amount: total, tax_amount: 0 },
  ...extra,
});

const planDetail = {
  plan_name: 'Business phone Standard',
  original_price: 20,
  discount_enabled: false,
  plan_duration: 1,
  plan_start_date: '2026-09-01',
  plan_expiration_date: '2026-10-01',
  licenses: 5,
  is_trial: 'N',
};
const cost = (m: number) => [{ type: 'MONTHLY', original_price: m }];
const rows = [
  { uuid: 'std', plan_name: 'Business phone Standard', product_line: 'BUSINESS', tier: 'Standard', billing_model: 'PER_SEAT', show_on_pricing: 1, free_sms: 100, cost: cost(20) },
  { uuid: 'ccp', plan_name: 'Contact centre Premium', product_line: 'SUPPORT', tier: 'Premium', billing_model: 'PER_SEAT', show_on_pricing: 1, free_sms: 500, ai_message_free_reply: 1000, cost: cost(125) },
];

test('the ledger status becomes the three words the history prints', () => {
  assert.equal(invoiceWord('settled'), 'Paid');
  assert.equal(invoiceWord('pending'), 'Owing');
  assert.equal(invoiceWord('failed'), 'Failed');
  assert.equal(invoiceWord(undefined), null, 'an unknown status is not guessed');
});

test('invoice history: one row per ledger row, every period, newest first', () => {
  const list = invoiceRowsOf([
    txn('Plan Payment', 100, 'completed', '2026-08-01T00:00:00Z', { uuid: 'a', desc: 'Renewal' }),
    txn('TOPUP', 25, 'processing', '2026-09-05T00:00:00Z', { uuid: 'b' }),
    txn('TOPUP', 25, 'failed', '2026-09-06T00:00:00Z', { uuid: 'c' }),
    { type: 'Mystery', status: 'odd', uuid: 'd' },
  ]);
  assert.equal(list.length, 4, 'last period is kept — this is the whole history');
  assert.deepEqual(list.map((r) => r.id), ['c', 'b', 'a', 'd'], 'newest first; an undated row sinks to the bottom');
  assert.equal(list[0].status, 'Failed');
  assert.equal(list[1].status, 'Owing');
  assert.equal(list[2].status, 'Paid');
  assert.equal(list[2].description, 'Renewal', 'the free-text description when there is one');
  assert.equal(list[1].description, 'TOPUP', 'else the ledger type');
  assert.equal(list[2].reference, 'B-Pla-100');
  assert.equal(list[3].amount, null, 'no figure is null, never zero');
  assert.equal(list[3].status, null);
});

/* The add-on catalogue as the server answers, read as the screens read it:
   the example's add-on lines are priced from it. */
const catalogue = readCatalogue({
  data: {
    data: {
      result: {
        addons: [
          { id: 'ai-copilot', name: 'AI copilot', price: 10, setup_fee: 0, per: 'seat', purchasable: true },
          { id: 'toll-free', name: 'Toll-free number', price: 12, setup_fee: 0, per: 'number', purchasable: true },
          { id: 'compliance', name: 'Messaging compliance pack', price: 10, setup_fee: 25, per: 'brand', purchasable: true },
        ],
      },
    },
  },
});

test('the example history is the example bill flattened, add-ons included', () => {
  const s = exampleStatement(rows, new Date('2026-09-15T12:00:00Z'), catalogue);
  const list = invoiceRowsFromStatement(s);
  const lines = s.sections.reduce((n, sec) => n + sec.lines.reduce((m, l) => m + 1 + (l.children?.length ?? 0), 0), 0);
  assert.equal(list.length, lines);
  assert.ok(list.some((r) => r.status === 'Failed'), 'the declined top-up is there');
  assert.ok(list.every((r) => r.reference?.startsWith('EX-')), 'example references only');
  for (let i = 1; i < list.length; i += 1) {
    assert.ok(Date.parse(list[i - 1].date!) >= Date.parse(list[i].date!), 'newest first');
  }
});

test('the payment method is the primary card, brand and last four only', () => {
  const method = paymentMethodOf([
    { brand: 'mastercard', last4: '1111', exp_month: 1, exp_year: 2027, is_primary: false },
    { brand: 'visa', last4: '4242', exp_month: 9, exp_year: 2028, is_primary: 'Y' },
  ]);
  assert.equal(method?.summary, 'VISA ending 4242');
  assert.equal(method?.expiry, '09/2028');
  assert.equal(method?.others, 1);
  assert.equal(paymentMethodOf([]), null);
  assert.equal(paymentMethodOf(undefined), null);
  assert.equal(paymentMethodOf([{ brand: 'visa', last4: '0005' }])?.expiry, null, 'no expiry on the record: null, not a guess');
});

test('the example payment method comes from the example bill and nowhere else', () => {
  const s = exampleStatement(rows, new Date('2026-09-15T12:00:00Z'));
  assert.equal(examplePaymentMethodOf(s)?.summary, 'Visa ending 4242');
  const real = buildStatement({ planDetail, transactions: [], wallet: 0 });
  assert.equal(examplePaymentMethodOf(real), null, 'a real statement carries no card');
});

test('add-ons are the nested licence lines plus the other services', () => {
  const s = exampleStatement(rows, new Date('2026-09-15T12:00:00Z'), catalogue);
  const addOns = addOnsOf(s);
  const nested = s.sections.find((x) => x.id === 'licences')!.lines[0].children!.length;
  const other = s.sections.find((x) => x.id === 'other')!.lines.length;
  assert.equal(nested, 1, 'AI copilot, the one per-seat add-on this catalogue prices');
  assert.equal(addOns.length, nested + other);
  assert.ok(addOns.every((l) => l.kind === 'charge'));
});

test('with no add-on catalogue the example lists no add-on, and the note about it is not an invoice', () => {
  const s = exampleStatement(rows, new Date('2026-09-15T12:00:00Z'));
  assert.equal(addOnsOf(s).length, 0, 'no catalogue: no add-on line and no figure');
  const list = invoiceRowsFromStatement(s);
  assert.ok(list.every((r) => r.reference?.startsWith('EX-')), 'the line that says the catalogue is missing is not a row of the history');
});

test('the real summary reads the next bill from the plan detail and says nothing it was not told', () => {
  const real = buildStatement({
    planDetail,
    licenceDetail: { total_licenses: 5, used_licenses: 4, free_licenses: 1, payable_licenses: 5 },
    nextBilling: { next_billing_date: '2026-10-01' },
    transactions: [txn('DID Purchase', 3, 'completed', '2026-09-03T00:00:00Z')],
    wallet: '12.5',
  });
  const s = summaryOf(real, {
    nextBilling: { next_billing_date: '2026-10-01', next_billing_amount: '95.00', original_price: '100.00' },
    licenceDetail: { total_licenses: 5, used_licenses: 4, free_licenses: 1, payable_licenses: 5 },
  });
  assert.equal(s.example, false);
  assert.equal(s.nextBillDate, '2026-10-01');
  assert.equal(s.nextBillEstimate, 95);
  assert.equal(s.nextBillPerSeat, 100, 'original_price is the per-seat price, passed through');
  assert.deepEqual(s.licences, { purchased: 5, assigned: 4, spare: 1, billed: 5 });
  assert.equal(s.addOns.length, 1, 'the number bought this period is an add-on');
  assert.equal(s.wallet, 12.5);

  const bare = summaryOf(real, {});
  assert.equal(bare.nextBillEstimate, null, 'no figure came back: null, never zero');
  assert.equal(bare.nextBillPerSeat, null);
  assert.deepEqual(bare.licences, { purchased: null, assigned: null, spare: null, billed: null });

  const same = summaryOf(real, { nextBilling: { next_billing_amount: 95, original_price: 95 } });
  assert.equal(same.nextBillPerSeat, 95, 'the per-seat price is passed through as it came back');
});

test('the example summary ignores the real plan detail entirely', () => {
  const ex = exampleStatement(rows, new Date('2026-09-15T12:00:00Z'));
  const s = summaryOf(ex, {
    nextBilling: { next_billing_amount: 1, original_price: 2 },
    licenceDetail: { total_licenses: 99, used_licenses: 99 },
  });
  assert.equal(s.example, true);
  const licences = ex.sections.find((x) => x.id === 'licences')!.subtotal ?? 0;
  const other = ex.sections.find((x) => x.id === 'other')!.subtotal ?? 0;
  assert.equal(s.nextBillEstimate, Math.round((licences + other) * 100) / 100, 'the recurring part of the sample bill');
  assert.equal(s.nextBillPerSeat, null);
  assert.deepEqual(s.licences, { purchased: 9, assigned: 8, spare: 1, billed: 9 }, '8 seats plus the one added mid-cycle');
  assert.notEqual(s.licences.purchased, 99, 'the real licence count never leaks into the example');
});
