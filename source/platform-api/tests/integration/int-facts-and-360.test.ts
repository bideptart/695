// Lane PA-8 built its revenue and cost collection behind feature detection,
// because the tables belonged to lanes that had not landed. They have landed.
//
// Two things are proved here:
//  1. The collector reads lane PA-7's invoice books, lane PA-6's recomputed AI
//     cost and lane PA-4's wallet and usage_cost tables, and the revenue it
//     writes AGREES with lane PA-7's own revenue metric for the same month.
//  2. The support console's company 360 shows dunning state and open invoices
//     from PA-7, the subscription and plan version from PA-6, and the reasons
//     held against the company.
//
// PA-4's tables are loaded from PA-4's own .up.sql files, never redefined here.
//
// Evidence host: 134.119.214.215 ("215"), throwaway container pa-test-int on
// 127.0.0.1:33620. Never 104.194.8.181, never ucaas-mysql, never c12-rehearsal.

import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  control,
  dropTenants,
  exec,
  main,
  makeTenant,
  resetPa8,
  rootConnection,
  shutdownPa8,
  TEST_DB,
  type SyntheticTenant,
} from './pa8-harness';
import { createPa4Fixtures, pa4Schema } from '../fixtures/pa6-pa4-schema';
import { one, rows, scalar, transaction, type Row } from '../../src/db/query';
import { collect } from '../../src/modules/rollups/collector';
import { company360 } from '../../src/modules/support/company-360';
import { issueInvoice } from '../../src/modules/invoices/service';
import { monthPeriod } from '../../src/modules/invoices/period';
import { revenueMetrics } from '../../src/modules/revenue/service';
import { placeHold } from '../../src/modules/company/service';

const MONTH = '2026-08';
const PERIOD = monthPeriod(MONTH);
const DAY_FROM = '2026-08-01';
const DAY_TO = '2026-08-31';
const ISSUED_AT = new Date('2026-08-10T00:00:00Z');

let companyA = '';
let companyB = '';
const ORG = 'aaaaaaaa-0000-4000-8000-00000000000a';
const TENANTS = ['pa8t_facts_a', 'pa8t_facts_b', 'pa8t_360'];

/** An issued invoice for a company, built by hand so the figures are known. */
/**
 * One invoice per customer per period is now a UNIQUE key (migration 402), so
 * a second invoice for the same customer in the same month takes a different
 * period WITHIN that month. The revenue figures here are summed over the whole
 * month either way, which is what this file is about.
 */
let periodSlice = 0;
function nextSlice(): { start: string; end: string } {
  periodSlice += 1;
  const day = String(periodSlice).padStart(2, '0');
  return { start: `2026-08-${day}`, end: `2026-08-${day}` };
}

async function issueFor(companyUuid: string, organisationUuid: string, subtotal: number): Promise<string> {
  const invoiceUuid = randomUUID();
  const slice = nextSlice();
  await exec(
    control(),
    `INSERT INTO invoice
       (uuid, company_uuid, organisation_uuid, period_start, period_end, status, currency,
        subtotal_micros, tax_micros, total_micros, amount_due_micros)
     VALUES (?,?,?, ?, ?, 'draft', 'USD', ?, 0, ?, ?)`,
    [invoiceUuid, companyUuid, organisationUuid, slice.start, slice.end, subtotal, subtotal, subtotal],
  );
  await exec(
    control(),
    `INSERT INTO invoice_line
       (uuid, invoice_uuid, line_no, kind, description, quantity, unit, unit_price_micros,
        amount_micros, source_kind, source_ref)
     VALUES (?,?, 1, 'subscription', 'Plan', 1, 'licence', ?, ?, 'plan', 'legacy')`,
    [randomUUID(), invoiceUuid, subtotal, subtotal],
  );
  await transaction(control(), (conn) => issueInvoice(conn, invoiceUuid, null, ISSUED_AT));
  return invoiceUuid;
}

describe('the collectors read the ledgers the other lanes landed (host: 215)', () => {
  before(async () => {
    await resetPa8();
    // PA-4's tables, from PA-4's own files.
    const conn = await rootConnection();
    await createPa4Fixtures(conn, TEST_DB.mainDb);
    await conn.end();

    companyA = (await makeTenant({ name: 'pa8t_facts_a', credits: 10 })).companyUuid;
    companyB = (await makeTenant({ name: 'pa8t_facts_b', credits: 10 })).companyUuid;
  });

  after(async () => {
    await dropTenants(TENANTS);
    await shutdownPa8();
  });

  it('loads PA-4’s DDL from PA-4’s own repository, not from a copy of it here', () => {
    const source = pa4Schema();
    assert.equal(
      source.from,
      'metering-repo',
      `${source.note} The metering repository should be the one definition of these tables.`,
    );
  });

  it('collects revenue from PA-7 invoices, and it agrees with PA-7’s revenue metric', async () => {
    await issueFor(companyA, ORG, 30_000_000);
    await issueFor(companyB, ORG, 20_000_000);
    // A credit note against the first, issued the same month.
    await exec(
      control(),
      `INSERT INTO credit_note
         (uuid, credit_number, company_uuid, organisation_uuid, currency, status,
          subtotal_micros, tax_micros, total_micros, reason, issued_at)
       VALUES (?, 'CN-1', ?, ?, 'USD', 'issued', 5000000, 0, 5000000, 'goodwill', ?)`,
      [randomUUID(), companyA, ORG, ISSUED_AT],
    );

    const result = await collect({
      dayFrom: DAY_FROM,
      dayTo: DAY_TO,
      includeTenants: false,
    });
    assert.equal(result.status, 'complete', 'the collection did not finish');
    assert.ok(result.sources.includes('invoice'), `invoice was not collected: ${result.sources.join(', ')}`);

    const collected = await scalar<number>(
      control(),
      `SELECT COALESCE(SUM(revenue_micros),0) AS c FROM fact_daily_company_revenue
        WHERE source = 'invoice' AND day BETWEEN ? AND ?`,
      [DAY_FROM, DAY_TO],
    );
    const metrics = await revenueMetrics(PERIOD, null, 'USD');

    // 30.00 + 20.00 less a 5.00 credit note = 45.00.
    assert.equal(Number(collected), 45_000_000, 'the fact table does not hold the figure it should');
    assert.equal(
      Number(collected),
      metrics.net_revenue_micros,
      'the roll-up and PA-7’s revenue metric disagree for the same month',
    );

    // CONTROL: the two figures move together. Issue one more invoice and both rise.
    await issueFor(companyB, ORG, 7_000_000);
    await collect({ dayFrom: DAY_FROM, dayTo: DAY_TO, includeTenants: false });
    const after = await scalar<number>(
      control(),
      `SELECT COALESCE(SUM(revenue_micros),0) AS c FROM fact_daily_company_revenue
        WHERE source = 'invoice' AND day BETWEEN ? AND ?`,
      [DAY_FROM, DAY_TO],
    );
    const metricsAfter = await revenueMetrics(PERIOD, null, 'USD');
    assert.equal(Number(after), 52_000_000);
    assert.equal(Number(after), metricsAfter.net_revenue_micros, 'they stopped agreeing when one moved');
  });

  it('a void invoice is in neither figure, which is the control on the filter', async () => {
    const voided = await issueFor(companyA, ORG, 11_000_000);
    await exec(control(), `UPDATE invoice SET status = 'void', voided_at = NOW() WHERE uuid = ?`, [
      voided,
    ]);
    await collect({ dayFrom: DAY_FROM, dayTo: DAY_TO, includeTenants: false });
    const collected = await scalar<number>(
      control(),
      `SELECT COALESCE(SUM(revenue_micros),0) AS c FROM fact_daily_company_revenue
        WHERE source = 'invoice' AND day BETWEEN ? AND ?`,
      [DAY_FROM, DAY_TO],
    );
    const metrics = await revenueMetrics(PERIOD, null, 'USD');
    assert.equal(Number(collected), 52_000_000, 'a void invoice reached the fact table');
    assert.equal(Number(collected), metrics.net_revenue_micros);
  });

  it('collects PA-6’s recomputed AI cost, and leaves the unpriced days out', async () => {
    await exec(
      control(),
      `INSERT INTO ai_cost_recompute
         (uuid, company_uuid, usage_date, total_tokens, recomputed_cost_micros, currency, priced)
       VALUES (?,?, '2026-08-05', 49084, 122710, 'USD', 1)`,
      [randomUUID(), companyA],
    );
    // A day nothing could price. It must not become a zero in the facts.
    await exec(
      control(),
      `INSERT INTO ai_cost_recompute
         (uuid, company_uuid, usage_date, total_tokens, recomputed_cost_micros, currency, priced,
          unpriced_reason)
       VALUES (?,?, '2026-08-06', 1000, 0, 'USD', 0, 'no price in force on that day')`,
      [randomUUID(), companyA],
    );

    const result = await collect({ dayFrom: DAY_FROM, dayTo: DAY_TO, includeTenants: false });
    assert.ok(result.sources.includes('ai_cost_recompute'), 'the AI cost was not collected');

    const facts = await rows<RowDataPacket>(
      control(),
      `SELECT day, cost_micros FROM fact_daily_company_cost
        WHERE source = 'ai_cost_recompute' AND company_uuid = ? ORDER BY day`,
      [companyA],
    );
    assert.equal(facts.length, 1, 'the unpriced day became a row, which would read as a zero cost');
    assert.equal(Number(facts[0]?.['cost_micros']), 122_710);
  });

  it('collects PA-4’s wallet and usage_cost tables now that they exist', async () => {
    await exec(
      main(),
      // PA-4's table has no uuid column. It is theirs, not ours, and the
      // fixture loads their DDL so a wrong assumption here fails loudly.
      `INSERT INTO wallet_transaction
         (company_uuid, kind, amount_micros, currency, idempotency_key, created_at)
       VALUES (?, 'usage_debit', -250000, 'USD', ?, '2026-08-12 09:00:00')`,
      [companyA, `usage:${randomUUID()}`],
    );
    const result = await collect({ dayFrom: DAY_FROM, dayTo: DAY_TO, includeTenants: false });
    assert.ok(
      result.sources.includes('wallet_transaction'),
      `PA-4's wallet table exists and was not read: ${result.sources.join(', ')}`,
    );
    const wallet = await scalar<number>(
      control(),
      `SELECT COALESCE(SUM(revenue_micros),0) AS c FROM fact_daily_company_revenue
        WHERE source = 'wallet_transaction' AND day BETWEEN ? AND ?`,
      [DAY_FROM, DAY_TO],
    );
    assert.equal(Number(wallet), 250_000, 'the wallet debit did not reach the facts');

    // The two sources are kept apart, so neither is double counted.
    const bySource = await rows<RowDataPacket>(
      control(),
      `SELECT source, COUNT(*) AS n FROM fact_daily_company_revenue
        WHERE day BETWEEN ? AND ? GROUP BY source ORDER BY source`,
      [DAY_FROM, DAY_TO],
    );
    assert.deepEqual(
      bySource.map((r) => String(r['source'])),
      ['invoice', 'wallet_transaction'],
      'every revenue fact names where it came from',
    );
  });
});

describe('the support console shows what the other lanes know (host: 215)', () => {
  let companyUuid = '';
  let organisationUuid = '';

  before(async () => {
    await resetPa8();
    const conn = await rootConnection();
    await createPa4Fixtures(conn, TEST_DB.mainDb);
    await conn.end();
    const seeded: SyntheticTenant = await makeTenant({ name: 'pa8t_360', credits: 25 });
    companyUuid = seeded.companyUuid;
    organisationUuid = ORG;
  });

  after(async () => {
    await dropTenants(TENANTS);
    await shutdownPa8();
  });

  it('shows the open invoice and the amount due, from PA-7’s books', async () => {
    await issueFor(companyUuid, organisationUuid, 30_000_000);
    const view = await company360(companyUuid, 5);
    assert.ok(view);
    assert.equal(view.billing.available, true, view.billing.reason ?? '');
    assert.equal(view.billing.open_invoice_count, 1);
    assert.equal(view.billing.amount_due_micros, 30_000_000);
    assert.ok(
      view.sources.includes('mcm_control.invoice'),
      'the panel does not say where the figure came from',
    );
  });

  it('shows the dunning state, which used to be looked for in the wrong database', async () => {
    const invoiceUuid = await one<Row & { uuid: string }>(
      control(),
      'SELECT uuid FROM invoice WHERE company_uuid = ? ORDER BY id DESC LIMIT 1',
      [companyUuid],
    );
    await exec(
      control(),
      `INSERT INTO dunning_state (uuid, company_uuid, invoice_uuid, policy_uuid, current_step, status)
       VALUES (?,?,?,?, 3, 'active')`,
      [randomUUID(), companyUuid, invoiceUuid?.uuid, randomUUID()],
    );
    const view = await company360(companyUuid, 5);
    assert.ok(view);
    assert.equal(view.dunning.available, true, view.dunning.reason ?? '');
    assert.equal((view.dunning.data as RowDataPacket[]).length, 1);
    assert.equal(view.billing.dunning_state.length, 1);
    assert.equal(Number(view.billing.dunning_state[0]?.['current_step']), 3);
  });

  it('shows the subscription and the plan version, from PA-6', async () => {
    const before = await company360(companyUuid, 5);
    assert.ok(before);
    // CONTROL: with no subscription row it says so, rather than showing nothing.
    assert.equal(before.subscription.data, null);
    assert.match(String(before.subscription.reason), /no subscription row/);

    const planUuid = randomUUID();
    const versionUuid = randomUUID();
    await exec(
      control(),
      `INSERT INTO plan_version
         (uuid, plan_uuid, version_no, status, name, effective_from, price_micros, currency,
          billing_model, min_seats, published_at)
       VALUES (?,?, 2, 'published', 'Growth v2', '2026-01-01 00:00:00', 25000000, 'USD',
               'PER_SEAT', 1, NOW(3))`,
      [versionUuid, planUuid],
    );
    await exec(
      control(),
      `INSERT INTO subscription (uuid, company_uuid, plan_version_uuid, status, seats)
       VALUES (?,?,?, 'active', 2)`,
      [randomUUID(), companyUuid, versionUuid],
    );

    const view = await company360(companyUuid, 5);
    assert.ok(view);
    assert.equal(view.subscription.available, true);
    assert.equal(view.subscription.data?.['plan_version_uuid'], versionUuid);
    assert.equal(Number(view.subscription.data?.['version_no']), 2);
    assert.equal(view.subscription.data?.['plan_version_name'], 'Growth v2');
  });

  it('shows every reason the customer is being held, and by whom', async () => {
    await placeHold({
      companyUuid,
      source: 'fraud',
      status: 'RESTRICTED',
      reason: 'burst_high_cost',
    });
    await placeHold({
      companyUuid,
      source: 'dunning',
      status: 'SUSPENDED',
      reason: 'dunning step 4',
    });

    const view = await company360(companyUuid, 5);
    assert.ok(view);
    assert.equal(view.service_holds.available, true);
    assert.deepEqual(
      view.service_holds.data.map((h) => String(h['source'])).sort(),
      ['dunning', 'fraud'],
    );
    assert.equal(view.company.service_status, 'SUSPENDED', 'the most severe hold is the status');
  });
});
