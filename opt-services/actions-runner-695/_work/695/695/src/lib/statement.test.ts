import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  amountOf,
  buildStatement,
  exampleStatement,
  inPeriod,
  kindOf,
  pickExamplePlan,
  sectionOf,
  statusOf,
  taxOf,
  invoiceOf,
  exampleInvoiceTxn,
  EXAMPLE_ADD_ONS_NOT_SENT,
} from './statement';
import { readCatalogue } from './addons';

/* Shapes as /api/billing/list and current-plan-detail return them (15 Sep 2026). */
const txn = (type: string, total: number, status = 'completed', created_at = '2026-09-10T10:00:00Z', tax = 0) => ({
  type,
  status,
  created_at,
  bill_no: `B-${type.slice(0, 3)}-${total}`,
  desc: `${type} line`,
  tax_detail: { total_amount: total, tax_amount: tax },
});

const planDetail = {
  plan_name: 'Business phone Standard',
  original_price: 20,
  discount_enabled: false,
  plan_duration: 1,
  plan_start_date: '2026-09-01',
  plan_expiration_date: '2026-10-01',
  call_duration: 999999999,
  call_duration_used: 3412,
  sms: 500,
  sms_used: 120,
  licenses: 5,
  is_trial: 'N',
};
const cost = (m: number) => [{ type: 'MONTHLY', original_price: m }, { type: 'YEARLY', original_price: m * 12, discount_enabled: true, discount_price: Math.round(m * 12 * 0.85) }];
/* The live ladder of 15 Sep, the fields the statement reads. */
const rows = [
  { uuid: 'std', plan_name: 'Business phone Standard', product_line: 'BUSINESS', tier: 'Standard', billing_model: 'PER_SEAT', show_on_pricing: 1, free_sms: 100, free_calls: 999999999, intl_pool_minutes: 2000, ai_message_free_reply: 0, ai_message_rate: '0.02', free_storage: '5.00', cost: cost(20) },
  { uuid: 'ccp', plan_name: 'Contact centre Premium', product_line: 'SUPPORT', tier: 'Premium', billing_model: 'PER_SEAT', show_on_pricing: 1, free_sms: 500, free_calls: 999999999, intl_pool_minutes: 2000, ai_message_free_reply: 1000, ai_message_rate: '0.02', free_storage: '10.00', cost: cost(125) },
  { uuid: 'aiv', plan_name: 'AI voice agent', product_line: 'AI', tier: 'AI voice agent', billing_model: 'PER_SEAT', show_on_pricing: 1, ai_call_free_minutes: 100, ai_call_rate: '0.25', cost: cost(45) },
  { uuid: 'aic', plan_name: 'AI chat agent', product_line: 'AI', tier: 'AI chat agent', billing_model: 'PER_SEAT', show_on_pricing: 1, ai_message_free_reply: 1000, ai_message_rate: '0.02', cost: cost(25) },
  { uuid: 'ent', plan_name: 'Business phone Enterprise', product_line: 'BUSINESS', tier: 'Enterprise', billing_model: 'QUOTE', show_on_pricing: 0, cost: cost(0) },
];

test('ledger types land in the bill sections the reference uses', () => {
  assert.equal(sectionOf({ type: 'Plan Payment' }), 'licences');
  assert.equal(sectionOf({ type: 'License Purchase' }), 'changes');
  assert.equal(sectionOf({ type: 'DID Purchase' }), 'other');
  assert.equal(sectionOf({ type: 'Storage Payment' }), 'other');
  assert.equal(sectionOf({ type: 'Balance Deduct' }), 'beyond');
  assert.equal(sectionOf({ type: 'TOPUP' }), 'payments');
  assert.equal(sectionOf({ type: 'Something New' }), 'other', 'an unknown type is filed, never dropped');
  assert.equal(kindOf({ type: 'TOPUP' }), 'credit');
  assert.equal(kindOf({ type: 'Plan Renew' }), 'charge');
});

test('status, amount and tax are read defensively', () => {
  assert.equal(statusOf('Completed'), 'settled');
  assert.equal(statusOf('processing'), 'pending');
  assert.equal(statusOf('FAILED'), 'failed');
  assert.equal(statusOf(undefined), undefined);
  assert.equal(amountOf({ tax_detail: { total_amount: '12.50' } }), 12.5);
  assert.equal(amountOf({ amount: 3 }), 3);
  assert.equal(amountOf({}), null, 'no figure is null, never zero');
  assert.equal(taxOf({ tax_detail: { tax_amount: '1.25' } }), 1.25);
  assert.equal(taxOf({}), null);
});

test('only this period counts, undated rows are kept', () => {
  assert.equal(inPeriod({ created_at: '2026-09-15' }, '2026-09-01'), true);
  assert.equal(inPeriod({ created_at: '2026-08-15' }, '2026-09-01'), false);
  assert.equal(inPeriod({}, '2026-09-01'), true);
});

test('a real statement: summary and sections agree, tax is the sum recorded on the charges', () => {
  const s = buildStatement({
    planDetail,
    licenceDetail: { total_licenses: 5 },
    nextBilling: { next_billing_date: '2026-10-01' },
    planRecord: rows[0],
    wallet: '37.50',
    transactions: [
      txn('Plan Payment', 108.25, 'completed', '2026-09-01T00:00:00Z', 8.25),
      txn('DID Purchase', 3, 'completed', '2026-09-03T00:00:00Z', 0),
      txn('License Purchase', 21.66, 'completed', '2026-09-12T00:00:00Z', 1.66),
      txn('Balance Deduct', 0.84),
      txn('TOPUP', 50),
      txn('TOPUP', 25, 'processing'),
      txn('TOPUP', 25, 'failed'),
      txn('Plan Payment', 100, 'completed', '2026-08-01T00:00:00Z'), // last period: excluded
    ],
  });
  assert.equal(s.example, false);
  assert.equal(s.plan.seats, 5);
  const by = Object.fromEntries(s.sections.map((x) => [x.id, x]));
  assert.equal(by.licences.subtotal, 108.25);
  assert.equal(by.other.subtotal, 3);
  assert.equal(by.changes.subtotal, 21.66);
  assert.equal(by.beyond.subtotal, 0.84);
  assert.equal(by.taxes.subtotal, 9.91, 'tax recorded on each charge, summed');
  assert.equal(by.payments.subtotal, 50, 'only the settled top-up counts');
  assert.equal(s.summary.totalTax, 9.91);
  assert.equal(s.summary.creditsApplied, 50);
  assert.equal(s.summary.pending, 25);
  assert.equal(s.summary.failed, 25);
  assert.equal(s.summary.totalDue, null, 'nothing owing: no failed or pending charge');
  assert.equal(s.summary.dueDate, '2026-10-01');
  assert.equal(s.summary.wallet, 37.5);
  assert.equal(by.licences.lines.length, 1, 'last period line excluded');
});

test('allowances come from the record times seats and say when nothing counts them', () => {
  const s = buildStatement({ planDetail, licenceDetail: { total_licenses: 5 }, planRecord: rows[0], wallet: 0, transactions: [] });
  const texts = s.allowances.find((x) => x.label === 'Text messages')!;
  assert.equal(texts.included, 500);
  assert.equal(texts.used, 120);
  const pool = s.allowances.find((x) => x.label === 'International landline minutes')!;
  assert.equal(pool.included, 10000);
  assert.equal(pool.used, null);
  assert.match(String(pool.note), /not published/);
  assert.equal(s.summary.totalTax, null, 'no charges: no tax figure, not zero');
});

/* The add-on catalogue as GET /api/company-addon/catalogue answers, read the
   way the screens read it. The example's add-on lines are priced from this and
   from nothing kept in the portal. */
const catalogue = readCatalogue({
  data: {
    data: {
      result: {
        addons: [
          { id: 'ai-copilot', name: 'AI copilot', price: 10, setup_fee: 0, per: 'seat', purchasable: true },
          { id: 'screen-capture', name: 'Screen capture', price: 6, setup_fee: 0, per: 'seat', purchasable: true },
          { id: 'toll-free', name: 'Toll-free number', price: 12, setup_fee: 0, per: 'number', purchasable: true },
          { id: 'spam-watch', name: 'Spam monitoring', price: 15, setup_fee: 0, per: 'number', purchasable: true },
          { id: 'compliance', name: 'Messaging compliance pack', price: 10, setup_fee: 25, per: 'brand', purchasable: true },
          { id: 'storage', name: 'Extra recording storage', price: 0, setup_fee: 0, per: 'GB', purchasable: false },
        ],
      },
    },
  },
});

test('the example picks the richest plan on sale and hangs every add-on off it', () => {
  assert.equal(pickExamplePlan(rows)?.uuid, 'ccp', 'Contact centre Premium');
  assert.equal(pickExamplePlan(rows.filter((r) => r.uuid !== 'ccp'))?.uuid, 'aiv', 'else the dearest per-seat plan shown');
  const s = exampleStatement(rows, new Date('2026-09-15T12:00:00Z'), catalogue);
  assert.equal(s.example, true);
  assert.equal(s.plan.name, 'Contact centre Premium');
  assert.equal(s.plan.seats, 8);
  const by = Object.fromEntries(s.sections.map((x) => [x.id, x]));
  const seatLine = by.licences.lines[0];
  assert.equal(seatLine.amount, 1000, '8 × $125');
  assert.equal(seatLine.children?.length, 2, 'AI copilot and screen capture nested under the licence');
  assert.equal(seatLine.children?.[0].amount, 80, '8 × $10 from the add-on catalogue');
  assert.equal(by.licences.subtotal, 1000 + 80 + 48 + 45 + 25, 'seats + nested add-ons + the two AI seats');
  assert.ok(by.other.lines.some((l) => l.label === 'Toll-free number' && l.amount === 12));
  assert.ok(by.other.lines.some((l) => l.label === 'Spam monitoring' && l.amount === 30));
  assert.ok(by.other.lines.some((l) => l.label === 'Messaging compliance pack — one-off fee' && l.amount === 25), 'the one-off fee is the catalogue\'s');
  assert.ok(!by.other.lines.some((l) => l.label === 'Extra recording storage'), 'a price of 0 in the catalogue is an unset price: no line');
  assert.ok(!by.other.lines.some((l) => l.kind === 'info'), 'with a catalogue nothing is said about a missing one');
  assert.ok(by.beyond.lines.some((l) => /AI voice minutes/.test(l.label) && l.amount === 11.5), '46 × $0.25 from the AI voice record');
  assert.equal(by.changes.lines[0].qty, 1);
  assert.ok((by.changes.subtotal ?? 0) > 0 && (by.changes.subtotal ?? 0) < 125, 'prorated seat');
  assert.equal(by.taxes.lines.length, 2);
  assert.equal(s.summary.totalTax, by.taxes.subtotal);
  assert.equal(s.summary.failed, 50, 'the declined top-up');
  assert.ok(s.allowances.some((a) => a.label === 'Text messages' && Number(a.used) > Number(a.included)), 'texts overrun so the meter shows "over"');
  assert.ok(s.summary.totalDue !== null && s.summary.totalDue > 0, 'usage and the change are owing on the next date');
});

test('with no add-on catalogue the example has no add-on figure, and says so', () => {
  const s = exampleStatement(rows, new Date('2026-09-15T12:00:00Z'));
  const by = Object.fromEntries(s.sections.map((x) => [x.id, x]));
  assert.equal(by.licences.lines[0].children?.length, 0, 'no add-on nested under the licence');
  assert.equal(by.licences.subtotal, 1000 + 45 + 25, 'the seats and the two AI seats, from the plan records');
  assert.deepEqual(by.other.lines.map((l) => [l.label, l.kind, l.amount, l.detail]), [['Add-ons', 'info', null, EXAMPLE_ADD_ONS_NOT_SENT]]);
  assert.equal(by.other.subtotal, null, 'nothing charged there: no subtotal, not zero');
  assert.ok(!/[$\d]/.test(EXAMPLE_ADD_ONS_NOT_SENT), 'words, with no figure in them');
});

test('one invoice: seats × rate, tax from the record, paid line, promotion as credit', () => {
  const inv = invoiceOf({
    bill_no: 'B-77', type: 'Plan Payment', status: 'completed', mode: 'Credit Card', last_four_digit: '4242',
    created_at: '2026-09-01T00:00:00Z', purchase_detail: { plan_name: 'Business phone Pro' }, total_license: 5,
    promo_discount: 10, promo_applied: 'WELCOME',
    tax_detail: { sub_total: 160, tax_amount: 13.2, total_amount: 163.2, licenses: 5, plan_cost: 32, tax_per_license: 2.64, tax_percentage: 8.25, tax_location: { city: 'Austin', state: 'TX', country: 'US' } },
  });
  const by = Object.fromEntries(inv.sections.map((x) => [x.id, x]));
  assert.equal(by.licences.lines[0].qty, 5);
  assert.equal(by.licences.lines[0].rate, 32);
  assert.equal(by.licences.subtotal, 160);
  assert.equal(by.taxes.subtotal, 13.2);
  assert.match(String(by.taxes.lines[0].detail), /8\.25%.*Austin/);
  assert.equal(by.other.lines.length, 0, 'no processing fee invented: total = net + tax - promo');
  assert.ok(by.payments.lines.some((l) => /Paid by Credit Card ending 4242/.test(l.label) && l.amount === 163.2));
  assert.ok(by.payments.lines.some((l) => /Promotion/.test(l.label) && l.amount === 10));
  assert.equal(inv.summary.totalDue, 0);
  assert.equal(inv.summary.totalTax, 13.2);
  assert.equal(inv.summary.creditsApplied, 10);
  assert.equal(inv.allowances.length, 0);
});

test('one invoice: a failed charge is owing, a top-up is a credit, a fee is reported when real', () => {
  const failed = invoiceOf({ type: 'License Purchase', status: 'failed', created_at: '2026-09-12', tax_detail: { total_amount: 21.66, sub_total: 20, tax_amount: 1.66 } });
  assert.equal(failed.summary.totalDue, 21.66);
  assert.equal(failed.summary.failed, 21.66);
  assert.equal(failed.sections.find((s) => s.id === 'changes')!.lines[0].status, 'failed');
  const topup = invoiceOf({ type: 'TOPUP', status: 'completed', created_at: '2026-09-05', tax_detail: { total_amount: 50 } });
  assert.equal(topup.sections.find((s) => s.id === 'payments')!.lines[0].kind, 'credit');
  const fee = invoiceOf({ type: 'DID Purchase', status: 'completed', created_at: '2026-09-03', tax_detail: { sub_total: 3, tax_amount: 0.25, total_amount: 3.55 } });
  assert.ok(fee.sections.find((s) => s.id === 'other')!.lines.some((l) => l.label === 'Processing fee' && l.amount === 0.3));
});

test('the example invoice is a ledger-shaped row that renders through the same path', () => {
  const txn = exampleInvoiceTxn(rows, new Date('2026-09-15T12:00:00Z'));
  assert.equal(txn.example, true);
  assert.equal(txn.tax_detail.licenses, 8);
  assert.equal(txn.tax_detail.plan_cost, 125);
  const inv = invoiceOf(txn);
  assert.equal(inv.example, true);
  assert.equal(inv.sections.find((s) => s.id === 'licences')!.subtotal, 1000);
  assert.equal(inv.summary.totalTax, 82.5);
  assert.equal(inv.summary.creditsApplied, 20);
  assert.equal(inv.summary.totalDue, 0);
});
