// PA-7 / pack E7. The metrics, and the honest explanation of the old dashboard
// tile that read "0 - Payment not settled" while 69 per cent of billed value
// was failing.
//
// Evidence host: throwaway mysql:8.0 container pa-test-int on 127.0.0.1:33620,
// on 134.119.214.215 ("215"). Never 104.194.8.181.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  call,
  control,
  makeAdminAndSignIn,
  one,
  resetForPa7,
  seedBilling,
  seedCompanyOnPlan,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa7-support';
import { rows, transaction, type Row } from '../../src/db/query';
import { issueInvoice } from '../../src/modules/invoices/service';
import { attemptPayment } from '../../src/modules/payments/service';
import { ageing, legacyRevenue, revenueMetrics } from '../../src/modules/revenue/service';

let server: TestServer;
let owner: TestAdmin;

const AUGUST = { start: '2026-08-01', end: '2026-08-31' };
const JULY = { start: '2026-07-01', end: '2026-07-31' };
const ISSUED_AT = new Date('2026-09-05T00:00:00Z');
const SEPTEMBER = { start: '2026-09-01', end: '2026-09-30' };

let monthly: string;
let yearly: string;

before(async () => {
  await resetForPa7();
  server = await startServer();
  owner = await makeAdminAndSignIn(server, { email: 'rev-owner@example.com', roleKey: 'platform_owner' });

  // One monthly customer at 25.00 x 4, and one yearly customer at 600.00 x 1.
  const a = await seedCompanyOnPlan({ name: 'Monthly Co', monthlyPrice: 25, licenses: 4 });
  const b = await seedCompanyOnPlan({
    name: 'Yearly Co',
    monthlyPrice: 600,
    licenses: 1,
    planDurationMonths: 12,
  });
  monthly = a.companyUuid;
  yearly = b.companyUuid;

  await call(server, 'POST', '/invoices/runs', {
    token: owner.token,
    body: { period_start: AUGUST.start, period_end: AUGUST.end },
  });
  const drafts = await rows<Row & { uuid: string }>(
    control(),
    `SELECT uuid FROM invoice WHERE period_start = ? AND status = 'draft' ORDER BY id`,
    [AUGUST.start],
  );
  for (const draft of drafts) {
    await transaction(control(), (conn) => issueInvoice(conn, draft.uuid, owner.uuid, ISSUED_AT));
  }

  // The charge rows the platform has had all along, for the legacy view.
  await seedBilling({ companyUuid: monthly, status: 'Completed', totalAmount: 100, createdAt: '2026-08-04 09:00:00' });
  await seedBilling({ companyUuid: monthly, status: 'Failed', totalAmount: 250, createdAt: '2026-08-06 09:00:00' });
  await seedBilling({ companyUuid: yearly, status: 'Failed', totalAmount: 600, createdAt: '2026-08-07 09:00:00' });
  await seedBilling({ companyUuid: yearly, status: 'Pending', totalAmount: 40, createdAt: '2026-08-08 09:00:00' });
});

after(async () => {
  await server.stop();
  await shutdown();
});

describe('the metrics are computed from invoices and the ledger', () => {
  it('normalises a yearly plan into a monthly figure for MRR', async () => {
    const metrics = await revenueMetrics(SEPTEMBER, null);
    // 25.00 x 4 monthly = 100.00; 600.00 yearly = 50.00 a month. MRR = 150.00.
    assert.equal(metrics.mrr_micros, 150_000_000);
    assert.equal(metrics.arr_micros, 1_800_000_000);
    assert.equal(metrics.paying_companies, 2);
    assert.equal(metrics.arpu_micros, 75_000_000);
  });

  it('bills the yearly customer the whole year on the invoice, not a twelfth', async () => {
    const invoice = await one<Row & { subtotal_micros: number }>(
      control(),
      'SELECT subtotal_micros FROM invoice WHERE company_uuid = ?',
      [yearly],
    );
    assert.equal(
      Number(invoice?.subtotal_micros),
      600_000_000,
      'the invoice is what is owed; MRR is a separate, stated, calculation',
    );
  });

  it('carries the formula for every figure in the response itself', async () => {
    const res = await call<{ data: { formulas: Record<string, string>; mrr_micros: number } }>(
      server,
      'GET',
      '/revenue/metrics?month=2026-09',
      { token: owner.token },
    );
    assert.equal(res.status, 200);
    for (const key of [
      'mrr_micros',
      'arr_micros',
      'arpu_micros',
      'logo_churn_rate',
      'revenue_churn_rate',
      'net_revenue_micros',
      'ageing_buckets',
      'failed_payment_rate',
    ]) {
      assert.ok(
        typeof res.body.data.formulas[key] === 'string' && res.body.data.formulas[key].length > 20,
        `${key} is explained in words, not just returned as a number`,
      );
    }
  });

  it('counts collected against billed, and failed payments by value', async () => {
    const invoice = await one<Row & { uuid: string; amount_due_micros: number; currency: string }>(
      control(),
      'SELECT uuid, amount_due_micros, currency FROM invoice WHERE company_uuid = ?',
      [monthly],
    );
    await attemptPayment({
      companyUuid: monthly,
      invoiceUuid: invoice!.uuid,
      amountMicros: Number(invoice!.amount_due_micros),
      currency: invoice!.currency,
      idempotencyKey: `rev-paid-${invoice!.uuid}`,
      description: 'settled',
      requestedBy: owner.uuid,
      now: new Date('2026-09-20T00:00:00Z'),
    });

    const failing = await one<Row & { uuid: string; amount_due_micros: number; currency: string }>(
      control(),
      'SELECT uuid, amount_due_micros, currency FROM invoice WHERE company_uuid = ?',
      [yearly],
    );
    await attemptPayment({
      companyUuid: yearly,
      invoiceUuid: failing!.uuid,
      amountMicros: Number(failing!.amount_due_micros),
      currency: failing!.currency,
      idempotencyKey: `rev-decline-${failing!.uuid}`,
      description: 'refused',
      requestedBy: owner.uuid,
      now: new Date('2026-09-20T00:00:00Z'),
    });

    const metrics = await revenueMetrics(SEPTEMBER, null);
    assert.equal(metrics.collected_micros, 100_000_000);
    assert.equal(metrics.failed_payment_count, 1);
    assert.equal(metrics.failed_payment_micros, 600_000_000);
    assert.equal(metrics.failed_payment_rate_by_count, 0.5);
    assert.ok(metrics.collected_vs_billed_rate > 0 && metrics.collected_vs_billed_rate < 1);
  });

  it('measures churn against the month before', async () => {
    const august = await revenueMetrics(
      { start: '2026-08-01', end: '2026-08-31' },
      { start: '2026-07-01', end: '2026-07-31' },
    );
    assert.equal(august.logo_churn_rate, 0, 'nothing was invoiced in July, so nothing churned');

    const october = await revenueMetrics(
      { start: '2026-10-01', end: '2026-10-31' },
      SEPTEMBER,
    );
    assert.equal(
      october.logo_churn_rate,
      1,
      'both customers were invoiced in September and neither in October',
    );
    assert.equal(october.revenue_churn_rate, 1);
  });
});

describe('ageing', () => {
  it('puts what is outstanding into buckets by how far past due it is', async () => {
    const buckets = await ageing(new Date('2026-11-01T00:00:00Z'));
    assert.deepEqual(
      buckets.map((b) => b.bucket),
      ['current', '1-30', '31-60', '61-90', '90+'],
    );
    const owing = buckets.filter((b) => b.amount_due_micros > 0);
    assert.ok(owing.length > 0, 'the control: something is genuinely outstanding');
    assert.equal(
      owing.every((b) => b.bucket !== 'current'),
      true,
      'by November an invoice due on 19 September is not current',
    );
  });
});

describe('the legacy view, labelled as legacy', () => {
  it('reports billed, collected and failed from the charge rows', async () => {
    const legacy = await legacyRevenue(AUGUST);
    assert.equal(legacy.source, 'billings');
    assert.match(legacy.labelled, /^LEGACY/);
    assert.equal(legacy.billed_micros, 990_000_000, '100 + 250 + 600 + 40');
    assert.equal(legacy.collected_micros, 100_000_000);
    assert.equal(legacy.failed_micros, 850_000_000);
    assert.equal(Number(legacy.failed_rate_by_value.toFixed(4)), 0.8586);
    assert.equal(legacy.plan_payment_failures, 2);
  });

  it('explains the old dashboard tile in words, with all three numbers', async () => {
    const res = await call<{
      data: {
        from_charge_rows: { billed_micros: number; collected_micros: number; failed_micros: number };
        from_invoices: { net_revenue_micros: number };
        the_old_tile: string;
        why_they_differ: string;
      };
    }>(server, 'GET', '/revenue/dashboard-explained?month=2026-08', { token: owner.token });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.from_charge_rows.billed_micros, 990_000_000);
    assert.equal(res.body.data.from_charge_rows.collected_micros, 100_000_000);
    assert.equal(res.body.data.from_charge_rows.failed_micros, 850_000_000);
    assert.match(res.body.data.the_old_tile, /Payment not settled/);
    assert.match(res.body.data.why_they_differ, /legitimately zero/);
    assert.equal(
      res.body.data.from_invoices.net_revenue_micros,
      0,
      'August has no invoices issued in it, and the response says why rather than hiding it',
    );
  });

  it('reports zero honestly for a month with no charge rows at all', async () => {
    const legacy = await legacyRevenue(JULY);
    assert.equal(legacy.billed_micros, 0);
    assert.deepEqual(legacy.by_status, []);
    assert.match(legacy.labelled, /Invoices did not exist in this period/);
  });
});
