// PA-7 / pack E2. The invoice object: drafts, gapless numbering at issue only,
// immutability once issued, and a void that keeps its number.
//
// Evidence host: throwaway mysql:8.0 container pa-test-int on 127.0.0.1:33620,
// on 134.119.214.215 ("215"). Never 104.194.8.181.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  call,
  control,
  createCompany,
  exec,
  main,
  makeAdminAndSignIn,
  one,
  resetForPa7,
  seedAddon,
  seedBilling,
  seedCompanyOnPlan,
  seedDid,
  seedUsage,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa7-support';
import { rows, type Row } from '../../src/db/query';

let server: TestServer;
let finance: TestAdmin;
let owner: TestAdmin;
let secondOwner: TestAdmin;

const PERIOD = { month: '2026-08', start: '2026-08-01', end: '2026-08-31' };

before(async () => {
  await resetForPa7();
  server = await startServer();
  finance = await makeAdminAndSignIn(server, { email: 'pa7-finance@example.com', roleKey: 'finance' });
  owner = await makeAdminAndSignIn(server, { email: 'pa7-owner@example.com', roleKey: 'platform_owner' });
  secondOwner = await makeAdminAndSignIn(server, {
    email: 'pa7-owner2@example.com',
    roleKey: 'platform_owner',
  });
});

after(async () => {
  await server.stop();
  await shutdown();
});

describe('a draft is built from the tables the running platform actually uses', () => {
  it('builds one draft per company with a line for each thing it is paying for', async () => {
    const acme = await seedCompanyOnPlan({ name: 'Acme', monthlyPrice: 25, licenses: 4 });
    await seedAddon({ companyUuid: acme.companyUuid, name: 'Extra storage', qty: 2, unitPrice: 5 });
    await seedDid({ companyUuid: acme.companyUuid, number: '+441234567890', monthlyCost: 1.5 });
    await seedUsage({
      companyUuid: acme.companyUuid,
      startStamp: '2026-08-10 09:00:00',
      klass: 'INTERNATIONAL',
      minutes: 30,
      wouldCharge: 0.6,
      mode: 'charged',
    });
    // Report-mode usage must not be billed by surprise.
    await seedUsage({
      companyUuid: acme.companyUuid,
      startStamp: '2026-08-11 09:00:00',
      klass: 'DOMESTIC',
      minutes: 100,
      wouldCharge: 2.5,
      mode: 'report',
    });

    const created = await call<{ data: { built: number; runUuid: string } }>(
      server,
      'POST',
      '/invoices/runs',
      { token: finance.token, body: { month: PERIOD.month } },
    );
    assert.equal(created.status, 201);
    assert.ok(created.body.data.built >= 1);

    const list = await call<{ data: { uuid: string; status: string; invoice_number: string | null }[] }>(
      server,
      'GET',
      `/invoices?company_uuid=${acme.companyUuid}`,
      { token: finance.token },
    );
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 1);
    const draft = list.body.data[0]!;
    assert.equal(draft.status, 'draft');
    assert.equal(draft.invoice_number, null, 'a draft must not burn an invoice number');

    const lines = await call<{ data: { kind: string; source_kind: string; amount_micros: number }[] }>(
      server,
      'GET',
      `/invoices/${draft.uuid}/lines`,
      { token: finance.token },
    );
    const kinds = lines.body.data.map((l) => l.kind).sort();
    assert.deepEqual(kinds, ['addon', 'did_rental', 'subscription', 'usage']);
    assert.ok(
      lines.body.data.every((l) => l.source_kind.length > 0),
      'every line traces to the row it came from',
    );

    const subscription = lines.body.data.find((l) => l.kind === 'subscription');
    assert.equal(subscription?.amount_micros, 100_000_000, '25.00 x 4 licences');
    const usage = lines.body.data.find((l) => l.kind === 'usage');
    assert.equal(usage?.amount_micros, 600_000, 'only the charged rows, not the report-mode ones');
  });

  it('carries an honest label when no tax rate has ever been recorded', async () => {
    const found = await one<Row & { tax_mode: string; tax_note: string }>(
      control(),
      'SELECT tax_mode, tax_note FROM invoice ORDER BY id DESC LIMIT 1',
    );
    assert.equal(found?.tax_mode, 'not_configured');
    assert.ok(found?.tax_note?.includes('Tax not configured'));
  });

  it('reuses the tax rate the platform itself recorded on the charge row', async () => {
    const taxed = await seedCompanyOnPlan({ name: 'Taxed Co', monthlyPrice: 100, licenses: 1 });
    await seedBilling({
      companyUuid: taxed.companyUuid,
      status: 'Completed',
      totalAmount: 120,
      taxPercentage: 20,
      createdAt: '2026-07-01 10:00:00',
    });

    const run = await call<{ data: { built: number } }>(server, 'POST', '/invoices/runs', {
      token: finance.token,
      body: { period_start: '2026-07-01', period_end: '2026-07-31' },
    });
    assert.equal(run.status, 201);

    const list = await call<{ data: { uuid: string; tax_mode: string; tax_micros: number; subtotal_micros: number }[] }>(
      server,
      'GET',
      `/invoices?company_uuid=${taxed.companyUuid}`,
      { token: finance.token },
    );
    const invoice = list.body.data[0]!;
    assert.equal(invoice.tax_mode, 'recorded_rate');
    assert.equal(invoice.subtotal_micros, 100_000_000);
    assert.equal(invoice.tax_micros, 20_000_000, '20 per cent, the rate the platform last used');
  });

  it('refuses to build for a period that has not finished', async () => {
    const future = new Date();
    future.setUTCFullYear(future.getUTCFullYear() + 1);
    const month = `${future.getUTCFullYear()}-01`;
    const res = await call<{ error: { code: string } }>(server, 'POST', '/invoices/runs', {
      token: finance.token,
      body: { month },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'PERIOD_NOT_CLOSED');
  });
});

describe('issuing allocates a gapless number, and only then', () => {
  it('numbers invoices 1, 2, 3 inside an organisation with nothing missing', async () => {
    const organisationUuid = '11111111-2222-3333-4444-555555555555';
    const companies = [];
    for (const name of ['Org One', 'Org Two', 'Org Three']) {
      const company = await seedCompanyOnPlan({ name, organisationUuid, monthlyPrice: 10 });
      companies.push(company.companyUuid);
    }

    await call(server, 'POST', '/invoices/runs', {
      token: finance.token,
      body: { period_start: '2026-06-01', period_end: '2026-06-30' },
    });

    const drafts = await rows<Row & { uuid: string }>(
      control(),
      `SELECT uuid FROM invoice WHERE organisation_uuid = ? AND status = 'draft' ORDER BY id`,
      [organisationUuid],
    );
    assert.equal(drafts.length, 3);

    const issued = await call<{ data: { issued_count: number } }>(
      server,
      'POST',
      '/invoices/issue-bulk',
      { token: finance.token, body: { invoice_uuids: drafts.map((d) => d.uuid) } },
    );
    assert.equal(issued.body.data.issued_count, 3);

    const numbers = await rows<Row & { invoice_number: string }>(
      control(),
      'SELECT invoice_number FROM invoice WHERE organisation_uuid = ? ORDER BY invoice_number',
      [organisationUuid],
    );
    const sequence = numbers.map((n) => Number(n.invoice_number.split('-')[3]));
    assert.deepEqual(sequence, [1, 2, 3], 'gapless, and starting at one');
  });

  it('refuses to issue the same invoice twice', async () => {
    const draft = await one<Row & { uuid: string }>(
      control(),
      `SELECT uuid FROM invoice WHERE status = 'draft' ORDER BY id LIMIT 1`,
    );
    const first = await call(server, 'POST', `/invoices/${draft!.uuid}/issue`, {
      token: finance.token,
      body: {},
    });
    assert.equal(first.status, 200);
    const second = await call<{ error: { code: string } }>(
      server,
      'POST',
      `/invoices/${draft!.uuid}/issue`,
      { token: finance.token, body: {} },
    );
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'INVOICE_NOT_DRAFT');
  });
});

describe('an issued invoice is immutable, in the service and in the database', () => {
  it('refuses a direct UPDATE of the money on an issued invoice', async () => {
    const issued = await one<Row & { uuid: string }>(
      control(),
      `SELECT uuid FROM invoice WHERE status = 'issued' ORDER BY id LIMIT 1`,
    );
    assert.ok(issued !== null, 'the control: there is an issued invoice to attack');

    await assert.rejects(
      () => exec(control(), 'UPDATE invoice SET total_micros = 1 WHERE uuid = ?', [issued.uuid]),
      /immutable/i,
      'the database trigger, not the service, refuses this',
    );

    await assert.rejects(
      () => exec(control(), 'DELETE FROM invoice WHERE uuid = ?', [issued.uuid]),
      /never deleted/i,
    );
  });

  it('allows the settlement columns to move, because they must', async () => {
    const issued = await one<Row & { uuid: string }>(
      control(),
      `SELECT uuid FROM invoice WHERE status = 'issued' ORDER BY id LIMIT 1`,
    );
    const result = await exec(
      control(),
      'UPDATE invoice SET amount_due_micros = amount_due_micros WHERE uuid = ?',
      [issued!.uuid],
    );
    assert.equal(result.affectedRows, 1);
  });

  it('refuses a new line on an issued invoice, and refuses to delete one', async () => {
    const issued = await one<Row & { uuid: string }>(
      control(),
      `SELECT uuid FROM invoice WHERE status = 'issued' ORDER BY id LIMIT 1`,
    );
    await assert.rejects(
      () =>
        exec(
          control(),
          `INSERT INTO invoice_line (uuid, invoice_uuid, line_no, kind, description, source_kind, source_ref)
           VALUES (UUID(), ?, 99, 'adjustment', 'sneaked in', 'plan', 'x')`,
          [issued!.uuid],
        ),
      /No line may be added/i,
    );
    await assert.rejects(
      () => exec(control(), 'DELETE FROM invoice_line WHERE invoice_uuid = ?', [issued!.uuid]),
      /never deleted/i,
    );
  });

  it('keeps the ledger append-only', async () => {
    await assert.rejects(
      () => exec(control(), 'UPDATE ledger_entry SET amount_micros = 0 WHERE id > 0'),
      /append-only/i,
    );
    await assert.rejects(
      () => exec(control(), 'DELETE FROM ledger_entry WHERE id > 0'),
      /append-only/i,
    );
  });
});

describe('void is two-person, keeps the number, and deletes nothing', () => {
  it('answers 202 for the first administrator and voids for the second', async () => {
    const lonely = await seedCompanyOnPlan({ name: 'To Be Voided', monthlyPrice: 40 });
    await call(server, 'POST', '/invoices/runs', {
      token: finance.token,
      body: { period_start: '2026-05-01', period_end: '2026-05-31' },
    });
    const draft = await one<Row & { uuid: string }>(
      control(),
      `SELECT uuid FROM invoice WHERE company_uuid = ? AND status = 'draft'`,
      [lonely.companyUuid],
    );
    await call(server, 'POST', `/invoices/${draft!.uuid}/issue`, { token: finance.token, body: {} });

    const before = await one<Row & { invoice_number: string }>(
      control(),
      'SELECT invoice_number FROM invoice WHERE uuid = ?',
      [draft!.uuid],
    );
    assert.ok(before?.invoice_number);

    const pending = await call<{ data: { approval_request_uuid: string } }>(
      server,
      'POST',
      `/invoices/${draft!.uuid}/void`,
      { token: owner.token, body: { reason: 'billed the wrong period' } },
    );
    assert.equal(pending.status, 202, 'invoice.void is two-person');

    const approve = await call(
      server,
      'POST',
      `/approvals/${pending.body.data.approval_request_uuid}/approve`,
      { token: secondOwner.token, body: { note: 'agreed' } },
    );
    assert.equal(approve.status, 200);

    const voided = await call<{ data: { status: string; invoice_number: string } }>(
      server,
      'POST',
      `/invoices/${draft!.uuid}/void`,
      { token: owner.token, body: { reason: 'billed the wrong period' } },
    );
    assert.equal(voided.status, 200);
    assert.equal(voided.body.data.status, 'void');
    assert.equal(
      voided.body.data.invoice_number,
      before!.invoice_number,
      'a void invoice keeps the number it was given',
    );

    const stillThere = await one<Row & { status: string; invoice_number: string }>(
      control(),
      'SELECT status, invoice_number FROM invoice WHERE uuid = ?',
      [draft!.uuid],
    );
    assert.equal(stillThere?.status, 'void');
    assert.equal(stillThere?.invoice_number, before!.invoice_number);

    const journals = await rows<Row & { kind: string }>(
      control(),
      `SELECT kind FROM ledger_journal WHERE idempotency_key IN (?, ?)`,
      [`invoice:issue:${draft!.uuid}`, `invoice:void:${draft!.uuid}`],
    );
    assert.equal(journals.length, 2, 'the issue is reversed by a second journal, not erased');
  });
});

describe('the run is idempotent per company and period', () => {
  it('a second run for the same period produces the identical set', async () => {
    const before = await rows<Row & { uuid: string }>(control(), 'SELECT uuid FROM invoice ORDER BY uuid');
    const again = await call<{ data: { new_run: boolean; built: number } }>(
      server,
      'POST',
      '/invoices/runs',
      { token: finance.token, body: { month: PERIOD.month } },
    );
    assert.equal(again.status, 200);
    assert.equal(again.body.data.new_run, false, 'one run per period');
    const after = await rows<Row & { uuid: string }>(control(), 'SELECT uuid FROM invoice ORDER BY uuid');
    assert.deepEqual(
      after.map((r) => r.uuid),
      before.map((r) => r.uuid),
      'no duplicate invoices',
    );
  });

  it('skips a company with nothing billable, and says why', async () => {
    const empty = await createCompany({ name: 'Nothing To Bill' });
    await exec(main(), 'UPDATE companies SET plan_uuid = NULL WHERE uuid = ?', [empty]);
    await call(server, 'POST', '/invoices/runs', {
      token: finance.token,
      body: { period_start: '2026-04-01', period_end: '2026-04-30' },
    });
    const step = await one<Row & { state: string; skip_reason: string }>(
      control(),
      'SELECT state, skip_reason FROM invoice_run_company WHERE company_uuid = ? ORDER BY id DESC LIMIT 1',
      [empty],
    );
    assert.equal(step?.state, 'skipped');
    assert.match(step!.skip_reason, /nothing billable/);
  });
});
