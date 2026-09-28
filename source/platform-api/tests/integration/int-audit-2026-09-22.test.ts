// Regressions for the defects the independent audit of 22 September raised
// against platform-api. Each one reproduces the auditor's own reproduction
// first, so the test would have failed before the fix, and carries the control
// the auditor used.
//
//   D-PA7-1  the invoice run can bill a company twice for the same month
//   D-PA8-1  the audit table says "allowed" for a request that was refused
//   D-PA1-1  the grants script covers 13 of the 74 tables
//   D-PA6-1  /margin/summary returns available:false beside a block of zeros
//
// Evidence host: 134.119.214.215 ("215"), throwaway container pa-test-int on
// 127.0.0.1:33620. Never 104.194.8.181, never ucaas-mysql, never c12-rehearsal.

import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  call,
  control,
  exec,
  main,
  makeAdminAndSignIn,
  one,
  resetForPa7,
  rootConnection,
  seedCompanyOnPlan,
  shutdown,
  startServer,
  TEST_DB,
  type TestAdmin,
  type TestServer,
} from './pa7-support';
import { createPa4Fixtures } from '../fixtures/pa6-pa4-schema';
// The audit row is written when the response finishes, so it can land a moment
// after the call returns. The harness helper waits for it.
import { auditFor } from './harness';
import { rows, type Row } from '../../src/db/query';
import { monthPeriod } from '../../src/modules/invoices/period';
import { createOrResumeRun, executeRun, runSummary } from '../../src/modules/invoices/run';

// A month of its own per test: `createOrResumeRun` is keyed on the period, so
// two tests sharing one month would share one run and its fixed company list.
const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'];
let nextMonth = 0;
function ownMonth(): ReturnType<typeof monthPeriod> {
  const month = MONTHS[nextMonth] as string;
  nextMonth += 1;
  return monthPeriod(month);
}
const AFTER_PERIOD = new Date('2026-09-05T00:00:00Z');

let server: TestServer;
let owner: TestAdmin;

/** An issued invoice for a company, raised by hand, exactly as the auditor had. */
async function issueByHand(
  companyUuid: string,
  organisationUuid: string,
  number: string,
  period: ReturnType<typeof monthPeriod>,
): Promise<string> {
  const issuedAt = new Date(`${period.start}T00:00:00Z`);
  const invoiceUuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO invoice
       (uuid, company_uuid, organisation_uuid, period_start, period_end, status, currency,
        subtotal_micros, tax_micros, total_micros, amount_due_micros)
     VALUES (?,?,?, ?, ?, 'draft', 'USD', 20000000, 0, 20000000, 20000000)`,
    [invoiceUuid, companyUuid, organisationUuid, period.start, period.end],
  );
  await exec(
    control(),
    `INSERT INTO invoice_line
       (uuid, invoice_uuid, line_no, kind, description, quantity, unit, unit_price_micros,
        amount_micros, source_kind, source_ref)
     VALUES (?,?, 1, 'subscription', 'By hand', 1, 'licence', 20000000, 20000000, 'plan', 'x')`,
    [randomUUID(), invoiceUuid],
  );
  await exec(
    control(),
    `UPDATE invoice SET status = 'issued', invoice_number = ?, issued_at = ?,
        due_at = DATE_ADD(?, INTERVAL 14 DAY) WHERE uuid = ?`,
    [number, issuedAt, issuedAt, invoiceUuid],
  );
  return invoiceUuid;
}

async function invoicesFor(companyUuid: string): Promise<RowDataPacket[]> {
  return rows<RowDataPacket>(
    control(),
    `SELECT uuid, invoice_number, status, period_start, period_end, total_micros
       FROM invoice WHERE company_uuid = ? ORDER BY id`,
    [companyUuid],
  );
}

describe('D-PA7-1: one invoice per customer per period (host: 215)', () => {
  before(async () => {
    await resetForPa7();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, {
      email: 'audit-fix-owner@example.test',
      roleKey: 'platform_owner',
    });
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  // THE AUDITOR'S REPRODUCTION. Before the fix this produced two invoices for
  // one company and one month, and the run called itself `complete`.
  it('a run does not bill a company that already has an issued invoice for the period', async () => {
    const company = await seedCompanyOnPlan({
      name: 'Already Invoiced Co',
      monthlyPrice: 60,
      licenses: 1,
    });
    const period = ownMonth();
    await issueByHand(company.companyUuid, company.organisationUuid, 'INV-BY-HAND-000001', period);

    const run = await createOrResumeRun({
      period,
      requestedBy: owner.uuid,
      concurrency: 1,
      now: AFTER_PERIOD,
      companyUuids: [company.companyUuid],
    });
    const summary = await executeRun(run.runUuid, { now: AFTER_PERIOD });

    assert.equal(summary.built, 0, 'a second invoice was built for a month already invoiced');
    assert.equal(summary.alreadyInvoiced, 1, 'the run did not report it as already invoiced');
    assert.equal(summary.failed, 0, 'this is not a failure; it is the right answer');

    const found = await invoicesFor(company.companyUuid);
    assert.equal(found.length, 1, `${String(found.length)} invoices for one company and one month`);
    assert.equal(found[0]?.['invoice_number'], 'INV-BY-HAND-000001');
  });

  it('the run row names WHICH invoice already covers the period', async () => {
    const row = await one<Row & { state: string; skip_reason: string | null; invoice_uuid: string | null }>(
      control(),
      `SELECT state, skip_reason, invoice_uuid FROM invoice_run_company
        WHERE state = 'already_invoiced' ORDER BY id DESC LIMIT 1`,
    );
    assert.equal(row?.state, 'already_invoiced');
    assert.match(String(row?.skip_reason), /already invoiced for this period by INV-BY-HAND-000001/);
    assert.ok(row?.invoice_uuid !== null, 'it does not say which invoice');
  });

  // CONTROL 1. A company with nothing already invoiced IS billed by the same
  // run, so `built 0` above is the guard working and not the run doing nothing.
  it('CONTROL: the same run still bills a company that has no invoice for the period', async () => {
    const company = await seedCompanyOnPlan({ name: 'Not Yet Invoiced Co', monthlyPrice: 45, licenses: 1 });
    const run = await createOrResumeRun({
      period: ownMonth(),
      requestedBy: owner.uuid,
      concurrency: 1,
      now: AFTER_PERIOD,
      companyUuids: [company.companyUuid],
    });
    const summary = await executeRun(run.runUuid, { now: AFTER_PERIOD });
    assert.equal(summary.built, 1, 'the guard is refusing everybody, which is not the fix');
    assert.equal(summary.alreadyInvoiced, 0);
    assert.equal((await invoicesFor(company.companyUuid)).length, 1);
  });

  // CONTROL 2. A SECOND run over the same period bills nobody twice. This is
  // the case the old per-run guard could not see: its idempotency was between a
  // run and itself.
  it('CONTROL: a second run over the same period bills nobody twice', async () => {
    const company = await seedCompanyOnPlan({ name: 'Two Runs Co', monthlyPrice: 33, licenses: 1 });
    const period = ownMonth();
    const first = await createOrResumeRun({
      period,
      requestedBy: owner.uuid,
      concurrency: 1,
      now: AFTER_PERIOD,
      companyUuids: [company.companyUuid],
    });
    await executeRun(first.runUuid, { now: AFTER_PERIOD });
    assert.equal((await invoicesFor(company.companyUuid)).length, 1, 'the first run did not bill them');

    // A genuinely separate run row over the same period. `invoice_run` is
    // UNIQUE on (period_start, period_end), so the first one is moved aside —
    // which is what somebody with database access could do, and is the only way
    // to reach the case at all.
    await exec(control(), `UPDATE invoice_run SET period_end = '2025-12-31' WHERE uuid = ?`, [
      first.runUuid,
    ]);
    const second = await createOrResumeRun({
      period,
      requestedBy: owner.uuid,
      concurrency: 1,
      now: AFTER_PERIOD,
      companyUuids: [company.companyUuid],
    });
    assert.notEqual(second.runUuid, first.runUuid, 'this is not a second run, so it proves nothing');

    const summary = await executeRun(second.runUuid, { now: AFTER_PERIOD });
    assert.equal(summary.built, 0, 'a second run billed the same month again');
    assert.equal(summary.alreadyInvoiced, 1);
    assert.equal(
      (await invoicesFor(company.companyUuid)).length,
      1,
      'two invoices for one company and one month',
    );
  });

  // The database refuses it even if every line of the run is bypassed.
  it('the DATABASE refuses a second non-void invoice for the same customer and period', async () => {
    const company = await seedCompanyOnPlan({ name: 'Raw Insert Co', monthlyPrice: 10, licenses: 1 });
    const period = ownMonth();
    await issueByHand(company.companyUuid, company.organisationUuid, 'INV-RAW-000001', period);

    await assert.rejects(
      () =>
        exec(
          control(),
          `INSERT INTO invoice
             (uuid, company_uuid, organisation_uuid, period_start, period_end, status, currency,
              subtotal_micros, tax_micros, total_micros, amount_due_micros)
           VALUES (?,?,?, ?, ?, 'draft', 'USD', 1, 0, 1, 1)`,
          [randomUUID(), company.companyUuid, company.organisationUuid, period.start, period.end],
        ),
      (err: unknown) => (err as { code?: string }).code === 'ER_DUP_ENTRY',
      'the database let a second invoice for the same period in',
    );

    // CONTROL A: a DIFFERENT period is accepted, so the key is not refusing
    // everything.
    const other = monthPeriod('2026-11');
    await exec(
      control(),
      `INSERT INTO invoice
         (uuid, company_uuid, organisation_uuid, period_start, period_end, status, currency,
          subtotal_micros, tax_micros, total_micros, amount_due_micros)
       VALUES (?,?,?, ?, ?, 'draft', 'USD', 1, 0, 1, 1)`,
      [randomUUID(), company.companyUuid, company.organisationUuid, other.start, other.end],
    );

    // CONTROL B: voiding the first frees the period, which is the correction
    // path an issued invoice has.
    await exec(
      control(),
      `UPDATE invoice SET status = 'void', voided_at = NOW() WHERE invoice_number = 'INV-RAW-000001'`,
    );
    await exec(
      control(),
      `INSERT INTO invoice
         (uuid, company_uuid, organisation_uuid, period_start, period_end, status, currency,
          subtotal_micros, tax_micros, total_micros, amount_due_micros)
       VALUES (?,?,?, ?, ?, 'draft', 'USD', 2, 0, 2, 2)`,
      [randomUUID(), company.companyUuid, company.organisationUuid, period.start, period.end],
    );
    const found = await invoicesFor(company.companyUuid);
    assert.equal(
      found.filter((r) => String(r['status']) !== 'void').length,
      2,
      'the other month plus the replacement',
    );
  });

  it('the summary a reader sees carries already_invoiced too', async () => {
    const company = await seedCompanyOnPlan({ name: 'Summary Co', monthlyPrice: 15, licenses: 1 });
    const period = ownMonth();
    await issueByHand(company.companyUuid, company.organisationUuid, 'INV-SUMMARY-000001', period);
    const run = await createOrResumeRun({
      period,
      requestedBy: owner.uuid,
      concurrency: 1,
      now: AFTER_PERIOD,
      companyUuids: [company.companyUuid],
    });
    await executeRun(run.runUuid, { now: AFTER_PERIOD });
    const summary = await runSummary(run.runUuid);
    assert.equal(summary?.alreadyInvoiced, 1);
    assert.equal(summary?.remaining, 0, 'it must not look like somebody still waiting to be billed');
  });
});

describe('D-PA8-1: the audit outcome follows the response, not the gate (host: 215)', () => {
  let l2: TestAdmin;
  let ownCompany = '';
  let otherCompany = '';

  before(async () => {
    await resetForPa7();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, {
      email: 'audit-outcome-owner@example.test',
      roleKey: 'platform_owner',
    });
    l2 = await makeAdminAndSignIn(server, {
      email: 'audit-outcome-l2@example.test',
      roleKey: 'compliance',
    });
    ownCompany = (await seedCompanyOnPlan({ name: 'Own Tenant Co', monthlyPrice: 10 })).companyUuid;
    otherCompany = (await seedCompanyOnPlan({ name: 'Other Tenant Co', monthlyPrice: 10 })).companyUuid;
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  // THE AUDITOR'S REPRODUCTION, over HTTP. Before the fix this row read
  // outcome='allowed', reason='ALLOWED', status_code=403.
  it('a handler-level 403 is recorded as REFUSED, with the handler’s own reason', async () => {
    await exec(control(), `UPDATE admin_session SET last_reauth_at = NOW(3) WHERE admin_user_uuid = ?`, [
      l2.uuid,
    ]);
    const res = await call<{ error: { code: string } }>(
      server,
      'POST',
      '/compliance/recordings/access-check',
      {
        token: l2.token,
        body: {
          company_uuid: ownCompany,
          owning_company_uuid: otherCompany,
          recording_ref: 'rec-cross-tenant-1',
          purpose: 'audit regression',
        },
      },
    );
    assert.equal(res.status, 403, 'the cross-tenant read was not refused at all');
    assert.equal(res.body.error.code, 'CROSS_TENANT');
    assert.equal(res.headers.get('x-platform-gate'), 'allow', 'the GATE allowed it; the handler did not');

    const row = await auditFor(res.headers.get('x-request-id') as string);
    assert.ok(row, 'the refusal was not audited at all');
    assert.equal(row['outcome'], 'refused', 'the audit row still says the request was allowed');
    assert.equal(row['status_code'], 403);
    assert.equal(row['reason'], 'CROSS_TENANT', 'the row does not say why it was refused');
    assert.equal(row['permission_key'], 'recording.play');
    // Nothing is lost: grant_uuid is set only when the gate allowed, so this is
    // still distinguishable from a refusal by the gate itself.
    assert.ok(row['grant_uuid'] !== null, 'the gate’s own decision is no longer recorded');
  });

  // CONTROL. The same route, own tenant, must still be `allowed` — otherwise
  // the assertion above would pass with everything marked refused.
  it('CONTROL: the same route on its own tenant is still recorded as allowed', async () => {
    await exec(control(), `UPDATE admin_session SET last_reauth_at = NOW(3) WHERE admin_user_uuid = ?`, [
      l2.uuid,
    ]);
    const res = await call(server, 'POST', '/compliance/recordings/access-check', {
      token: l2.token,
      body: {
        company_uuid: ownCompany,
        owning_company_uuid: ownCompany,
        recording_ref: 'rec-own-tenant-1',
        purpose: 'audit regression control',
      },
    });
    assert.equal(res.status, 200);
    const row = await auditFor(res.headers.get('x-request-id') as string);
    assert.equal(row?.['outcome'], 'allowed');
    assert.equal(row?.['status_code'], 200);
  });

  // The query the auditor said returned nothing must now return the refusal.
  it('an investigator’s query for refused recording reads finds it', async () => {
    const found = await rows<RowDataPacket>(
      control(),
      `SELECT status_code, reason FROM admin_action_audit
        WHERE outcome = 'refused' AND permission_key = 'recording.play'`,
    );
    assert.equal(found.length, 1, 'WHERE outcome=refused AND permission_key=recording.play found nothing');
    assert.equal(Number(found[0]?.['status_code']), 403);

    // CONTROL for that one: the same query shape finds the allowed read too.
    const allowed = await rows<RowDataPacket>(
      control(),
      `SELECT status_code FROM admin_action_audit
        WHERE outcome = 'allowed' AND permission_key = 'recording.play'`,
    );
    assert.equal(allowed.length, 1);
  });

  it('a validation refusal is recorded as refused, and names the validation', async () => {
    const res = await call(server, 'POST', '/companies/not-a-uuid/suspend', {
      token: owner.token,
      body: {},
    });
    assert.equal(res.status, 400);
    const row = await auditFor(res.headers.get('x-request-id') as string);
    assert.equal(row?.['outcome'], 'refused', 'a 400 is not a request that did what it asked');
    assert.equal(row?.['reason'], 'VALIDATION_FAILED', 'the gate’s "ALLOWED" was kept as the reason');
  });

  it('a 202 is pending and a 5xx is an error, which the status alone decides', async () => {
    const { outcomeFor } = await import('../../src/middleware/audit-writer');
    assert.equal(outcomeFor(200, 'refused'), 'allowed');
    assert.equal(outcomeFor(201, null), 'allowed');
    assert.equal(outcomeFor(202, 'allowed'), 'pending');
    assert.equal(outcomeFor(401, 'allowed'), 'refused');
    assert.equal(outcomeFor(403, 'allowed'), 'refused');
    assert.equal(outcomeFor(409, 'allowed'), 'refused');
    assert.equal(outcomeFor(429, 'allowed'), 'refused');
    assert.equal(outcomeFor(500, 'allowed'), 'error');
    // Fails closed on anything this service does not return.
    assert.equal(outcomeFor(302, 'allowed'), 'error');
  });
});

describe('D-PA6-1: an unavailable margin prints no figure at all (host: 215)', () => {
  before(async () => {
    await resetForPa7();
    // PA-4 owns usage_cost. Without it the margin short-circuits on
    // NO_COST_LEDGER and never reaches the coverage question this test asks.
    const conn = await rootConnection();
    await createPa4Fixtures(conn, TEST_DB.mainDb);
    await conn.end();
  });

  after(async () => {
    await shutdown();
  });

  it('reports no totals block when there is nothing to work a margin out from', async () => {
    const { marginBy } = await import('../../src/modules/cost/margin');
    const report = await marginBy({
      dimension: 'company',
      from: new Date('2020-01-01T00:00:00Z'),
      to: new Date('2020-01-31T23:59:59Z'),
      limit: 10,
    });
    assert.equal(report.available, false);
    // It used to answer available:false beside a totals block of zeros, and a
    // console that rendered totals without checking the flag would print
    // $0.00 profit as if somebody had measured it.
    assert.equal(report.totals, null, 'a block of zeros is still being returned');
    assert.deepEqual(report.rows, []);
    assert.ok(String(report.reason).length > 0, 'it does not say why');
  });

  it('reports the revenue it DOES know, and nulls the cost it does not', async () => {
    const { marginBy } = await import('../../src/modules/cost/margin');
    const company = await seedCompanyOnPlan({ name: 'No Cost Rows Co', monthlyPrice: 10 });
    await exec(
      main(),
      `INSERT INTO usage_meter
         (db_name, service, call_history_id, company_uuid, start_stamp, direction, destination,
          klass, minutes, units, rate, would_charge, mode)
       VALUES ('mcm_t', 'CALL', ?, ?, '2026-06-10 10:00:00', 'outbound', '441234',
               'INTERNATIONAL', 2.00, 2.00, 0.0500, 0.1000, 'charged')`,
      [Math.floor(Math.random() * 1_000_000), company.companyUuid],
    );

    const report = await marginBy({
      dimension: 'company',
      from: new Date('2026-06-01T00:00:00Z'),
      to: new Date('2026-06-30T23:59:59Z'),
      limit: 10,
    });
    assert.equal(report.available, false, 'there are no cost rows, so there is no margin');
    assert.equal(report.reason, 'NO_COST_COVERAGE');
    assert.ok(report.totals !== null, 'the calls and the revenue ARE known and should be reported');
    assert.equal(report.totals.calls, 1);
    assert.equal(report.totals.revenue_micros, 100_000);
    // The control on the whole point: cost and margin are NULL, never zero.
    assert.equal(report.totals.cost_micros, null, 'a zero cost reads as "we spent nothing"');
    assert.equal(report.totals.cost, null);
    assert.equal(report.totals.margin_micros, null);
    assert.equal(report.totals.margin, null);
  });
});
