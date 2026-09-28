// PA-7 / pack E3, E5, E6 and defect D-4.
//
// D-4 is the auto-recharge that fired three times in nine minutes for one
// company on 28 July. The proof it is closed: a replayed retry with the same
// idempotency key produces ONE charge, and the control is that a different key
// produces a second one, so the assertion is able to fail.
//
// Evidence host: throwaway mysql:8.0 container pa-test-int on 127.0.0.1:33620,
// on 134.119.214.215 ("215"). Never 104.194.8.181.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  call,
  control,
  exec,
  main,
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

let server: TestServer;
let owner: TestAdmin;
let support: TestAdmin;

const ISSUED_AT = new Date('2026-09-01T00:00:00Z');
let nextMonth = 0;
const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'];

async function issuedInvoiceFor(
  name: string,
  price = 30,
): Promise<{ companyUuid: string; invoiceUuid: string; dueMicros: number }> {
  const month = MONTHS[nextMonth] as string;
  nextMonth += 1;
  const company = await seedCompanyOnPlan({ name, monthlyPrice: price, licenses: 1 });
  await call(server, 'POST', '/invoices/runs', { token: owner.token, body: { month } });
  const draft = await one<Row & { uuid: string }>(
    control(),
    `SELECT uuid FROM invoice WHERE company_uuid = ? AND status = 'draft'`,
    [company.companyUuid],
  );
  if (draft === null) throw new Error(`no draft for ${name}`);
  await transaction(control(), (conn) => issueInvoice(conn, draft.uuid, owner.uuid, ISSUED_AT));
  const issued = await one<Row & { amount_due_micros: number }>(
    control(),
    'SELECT amount_due_micros FROM invoice WHERE uuid = ?',
    [draft.uuid],
  );
  return {
    companyUuid: company.companyUuid,
    invoiceUuid: draft.uuid,
    dueMicros: Number(issued!.amount_due_micros),
  };
}

before(async () => {
  await resetForPa7();
  server = await startServer();
  owner = await makeAdminAndSignIn(server, { email: 'pay-owner@example.com', roleKey: 'platform_owner' });
  support = await makeAdminAndSignIn(server, { email: 'pay-l1@example.com', roleKey: 'support_l1' });
});

after(async () => {
  await server.stop();
  await shutdown();
});

describe('defect D-4: a replayed retry cannot charge twice', () => {
  it('charges once for an idempotency key, however many times it is called', async () => {
    const { companyUuid, invoiceUuid, dueMicros } = await issuedInvoiceFor('Replay Co');
    const key = `retry-${invoiceUuid}-1`;

    const first = await call<{ data: { replayed: boolean; attempt: { uuid: string; status: string } } }>(
      server,
      'POST',
      '/payments/retry',
      { token: owner.token, body: { invoice_uuid: invoiceUuid, idempotency_key: key } },
    );
    assert.equal(first.status, 201);
    assert.equal(first.body.data.replayed, false);
    assert.equal(first.body.data.attempt.status, 'succeeded');

    for (let i = 0; i < 3; i += 1) {
      const replay = await call<{ data: { replayed: boolean; attempt: { uuid: string } } }>(
        server,
        'POST',
        '/payments/retry',
        { token: owner.token, body: { invoice_uuid: invoiceUuid, idempotency_key: key } },
      );
      assert.equal(replay.status, 200);
      assert.equal(replay.body.data.replayed, true);
      assert.equal(replay.body.data.attempt.uuid, first.body.data.attempt.uuid);
    }

    const attempts = await rows<Row & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM payment_attempt WHERE invoice_uuid = ?',
      [invoiceUuid],
    );
    assert.equal(Number(attempts[0]!.c), 1, 'four calls, one charge');

    const settled = await one<Row & { status: string; paid_micros: number; amount_due_micros: number }>(
      control(),
      'SELECT status, paid_micros, amount_due_micros FROM invoice WHERE uuid = ?',
      [invoiceUuid],
    );
    assert.equal(settled?.status, 'paid');
    assert.equal(Number(settled?.paid_micros), dueMicros);
    assert.equal(Number(settled?.amount_due_micros), 0);

    const cash = await rows<Row & { c: number }>(
      control(),
      `SELECT COUNT(*) AS c FROM ledger_entry WHERE account_code = '1000' AND company_uuid = ?`,
      [companyUuid],
    );
    assert.equal(Number(cash[0]!.c), 1, 'and one posting to cash, not four');
  });

  it('the control: a different key is a genuinely new attempt', async () => {
    const { invoiceUuid } = await issuedInvoiceFor('Control Co');
    await call(server, 'POST', '/payments/retry', {
      token: owner.token,
      body: { invoice_uuid: invoiceUuid, idempotency_key: `ctl-${invoiceUuid}-a-decline` },
    });
    const second = await call<{ data: { replayed: boolean } }>(server, 'POST', '/payments/retry', {
      token: owner.token,
      body: { invoice_uuid: invoiceUuid, idempotency_key: `ctl-${invoiceUuid}-b` },
    });
    assert.equal(second.status, 201);
    assert.equal(second.body.data.replayed, false, 'the guard really is the key, not the invoice');

    const attempts = await rows<Row & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM payment_attempt WHERE invoice_uuid = ?',
      [invoiceUuid],
    );
    assert.equal(Number(attempts[0]!.c), 2);
  });

  it('records the failure category when the provider refuses', async () => {
    const { invoiceUuid } = await issuedInvoiceFor('Declined Co');
    const res = await call<{ data: { attempt: { status: string; failure_category: string } } }>(
      server,
      'POST',
      '/payments/retry',
      {
        token: owner.token,
        body: { invoice_uuid: invoiceUuid, idempotency_key: `fail-${invoiceUuid}-nofunds` },
      },
    );
    assert.equal(res.body.data.attempt.status, 'failed');
    assert.equal(res.body.data.attempt.failure_category, 'insufficient_funds');

    const unpaid = await one<Row & { status: string }>(
      control(),
      'SELECT status FROM invoice WHERE uuid = ?',
      [invoiceUuid],
    );
    assert.equal(unpaid?.status, 'issued', 'a failed payment settles nothing');
  });

  it('refuses a retry for more than is outstanding', async () => {
    const { invoiceUuid, dueMicros } = await issuedInvoiceFor('Overpay Co');
    const res = await call<{ error: { code: string } }>(server, 'POST', '/payments/retry', {
      token: owner.token,
      body: {
        invoice_uuid: invoiceUuid,
        idempotency_key: `over-${invoiceUuid}`,
        amount_micros: dueMicros + 1,
      },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'AMOUNT_EXCEEDS_OUTSTANDING');
  });

  it('a support person cannot retry a payment', async () => {
    const draft = await one<Row & { uuid: string }>(
      control(),
      `SELECT uuid FROM invoice WHERE status = 'issued' LIMIT 1`,
    );
    const res = await call(server, 'POST', '/payments/retry', {
      token: support.token,
      body: { invoice_uuid: draft!.uuid, idempotency_key: 'support-should-not' },
    });
    assert.equal(res.status, 403);
  });
});

describe('the reconciler reads the existing records and changes nothing by default', () => {
  it('reports what this service has never seen, without writing anything', async () => {
    const company = await seedCompanyOnPlan({ name: 'Legacy Co' });
    await seedBilling({
      companyUuid: company.companyUuid,
      status: 'Completed',
      totalAmount: 100,
      createdAt: '2026-08-05 10:00:00',
    });
    await seedBilling({
      companyUuid: company.companyUuid,
      status: 'Failed',
      totalAmount: 250,
      createdAt: '2026-08-06 10:00:00',
    });

    const dry = await call<{
      data: { rows_read: number; rows_applied: number; dry_run: boolean; by_status: { status: string }[] };
    }>(server, 'POST', '/payments/reconcile/dry-run', {
      token: owner.token,
      body: { from: '2026-08-01', to: '2026-08-31' },
    });
    assert.equal(dry.status, 200);
    assert.equal(dry.body.data.dry_run, true);
    assert.equal(dry.body.data.rows_read, 2);
    assert.equal(dry.body.data.rows_applied, 0, 'a dry run writes no payment attempt');

    const before = await rows<Row & { c: number }>(
      control(),
      `SELECT COUNT(*) AS c FROM payment_attempt WHERE provider = 'legacy'`,
    );
    assert.equal(Number(before[0]!.c), 0);

    const applied = await call<{ data: { rows_applied: number } }>(
      server,
      'POST',
      '/payments/reconcile/apply',
      { token: owner.token, body: { from: '2026-08-01', to: '2026-08-31', confirm: true } },
    );
    assert.equal(applied.body.data.rows_applied, 1, 'only the settled one is recorded');

    const again = await call<{ data: { rows_applied: number; rows_matched: number } }>(
      server,
      'POST',
      '/payments/reconcile/apply',
      { token: owner.token, body: { from: '2026-08-01', to: '2026-08-31', confirm: true } },
    );
    assert.equal(again.body.data.rows_applied, 0, 'running it again records nothing twice');
    assert.equal(again.body.data.rows_matched, 1);
  });
});

describe('the wallet reports drift instead of fixing it', () => {
  it('agrees when the ledger and the balance agree', async () => {
    const company = await seedCompanyOnPlan({ name: 'Wallet Co', credits: 0 });
    const credit = await call<{ data: { total_micros: number } }>(server, 'POST', '/credits/notes', {
      token: owner.token,
      body: {
        company_uuid: company.companyUuid,
        destination: 'wallet',
        reason: 'goodwill after an outage',
        lines: [{ description: 'Goodwill', amount_micros: 5_000_000, tax_micros: 0 }],
      },
    });
    assert.equal(credit.status, 201);

    const ledger = await call<{ data: { kind: string; amount_micros: number }[] }>(
      server,
      'GET',
      `/wallet/${company.companyUuid}/ledger`,
      { token: owner.token },
    );
    assert.equal(ledger.body.data.length, 1);
    assert.equal(ledger.body.data[0]!.kind, 'credit');
    assert.equal(Number(ledger.body.data[0]!.amount_micros), 5_000_000);

    const check = await call<{ data: { agrees: boolean; drift_micros: number; balance_micros: number } }>(
      server,
      'GET',
      `/wallet/${company.companyUuid}/reconcile`,
      { token: owner.token },
    );
    assert.equal(check.body.data.agrees, true);
    assert.equal(check.body.data.drift_micros, 0);
    assert.equal(check.body.data.balance_micros, 5_000_000, 'companies.credits moved with the row');
  });

  it('reports the drift, and changes neither side, when they disagree', async () => {
    const company = await seedCompanyOnPlan({ name: 'Drifting Co', credits: 0 });
    await call(server, 'POST', '/credits/notes', {
      token: owner.token,
      body: {
        company_uuid: company.companyUuid,
        destination: 'wallet',
        reason: 'goodwill',
        lines: [{ description: 'Goodwill', amount_micros: 2_000_000, tax_micros: 0 }],
      },
    });

    // Something outside this service moves the balance. This is exactly the
    // situation the endpoint exists to surface.
    await exec(main(), 'UPDATE companies SET credits = credits + 3 WHERE uuid = ?', [
      company.companyUuid,
    ]);

    const check = await call<{ data: { agrees: boolean; drift_micros: number; note: string } }>(
      server,
      'GET',
      `/wallet/${company.companyUuid}/reconcile`,
      { token: owner.token },
    );
    assert.equal(check.body.data.agrees, false);
    assert.equal(check.body.data.drift_micros, 3_000_000);
    assert.match(check.body.data.note, /Nothing here changes either of them/);

    const after = await one<Row & { credits: string }>(
      main(),
      'SELECT credits FROM companies WHERE uuid = ?',
      [company.companyUuid],
    );
    assert.equal(Number(after!.credits), 5, 'the balance was not quietly corrected');
  });

  it('a wallet credit is idempotent on its key', async () => {
    const before = await rows<Row & { c: number }>(
      main(),
      `SELECT COUNT(*) AS c FROM wallet_transaction WHERE kind = 'credit'`,
    );
    const note = await one<Row & { wallet_idempotency_key: string; company_uuid: string }>(
      control(),
      `SELECT wallet_idempotency_key, company_uuid FROM credit_note WHERE destination = 'wallet' LIMIT 1`,
    );
    await assert.rejects(
      () =>
        exec(
          main(),
          `INSERT INTO wallet_transaction (company_uuid, kind, amount_micros, currency, idempotency_key)
           VALUES (?, 'credit', 1, 'USD', ?)`,
          [note!.company_uuid, note!.wallet_idempotency_key],
        ),
      /Duplicate entry/,
      'the UNIQUE key is what stops a replayed credit, not a check in code',
    );
    const after = await rows<Row & { c: number }>(
      main(),
      `SELECT COUNT(*) AS c FROM wallet_transaction WHERE kind = 'credit'`,
    );
    assert.equal(Number(after[0]!.c), Number(before[0]!.c));
  });
});

describe('write-off', () => {
  it('gives up on an invoice honestly, and posts it to bad debt', async () => {
    const { companyUuid, invoiceUuid, dueMicros } = await issuedInvoiceFor('Gone Away Co');
    const res = await call<{ data: { invoice_status: string; amountMicros: number } }>(
      server,
      'POST',
      `/invoices/${invoiceUuid}/write-off`,
      { token: owner.token, body: { reason: 'the customer has gone out of business' } },
    );
    assert.equal(res.status, 201);
    assert.equal(res.body.data.invoice_status, 'uncollectible');

    const invoice = await one<Row & { status: string }>(
      control(),
      'SELECT status FROM invoice WHERE uuid = ?',
      [invoiceUuid],
    );
    assert.equal(invoice?.status, 'uncollectible', 'the invoice stays, it is not deleted');

    const badDebt = await one<Row & { amount_micros: number }>(
      control(),
      `SELECT amount_micros FROM ledger_entry
        WHERE account_code = '6000' AND company_uuid = ? AND side = 'debit'`,
      [companyUuid],
    );
    assert.equal(Number(badDebt?.amount_micros), dueMicros);
  });
});
