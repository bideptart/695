// PA-7 / pack W4.2. "For one closed month, the sum of invoice totals equals the
// revenue figure, equals the sum of ledger credits to the revenue account.
// Three paths, one number."
//
// CONTROL, as the pack specifies it: issue a credit note, and all three paths
// move together by the same amount. There is a second control below that
// deliberately breaks one path and requires the comparison to fail, so the
// assertion is known to be able to fail.
//
// Evidence host: throwaway mysql:8.0 container pa-test-int on 127.0.0.1:33620,
// on 134.119.214.215 ("215"). Never 104.194.8.181.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  call,
  control,
  makeAdminAndSignIn,
  resetForPa7,
  seedCompanyOnPlan,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa7-support';
import { one, rows, transaction, type Row } from '../../src/db/query';
import { ACCOUNTS, netRevenueMicros, unbalancedJournals } from '../../src/modules/invoices/ledger';
import { issueInvoice } from '../../src/modules/invoices/service';
import { threePaths } from '../../src/modules/revenue/service';

const PERIOD = { start: '2026-08-01', end: '2026-08-31' };
const ISSUED_AT = new Date('2026-09-01T10:00:00Z');

let server: TestServer;
let finance: TestAdmin;
let owner: TestAdmin;
let secondOwner: TestAdmin;
let companies: string[] = [];

before(async () => {
  await resetForPa7();
  server = await startServer();
  finance = await makeAdminAndSignIn(server, { email: 'w42-finance@example.com', roleKey: 'finance' });
  owner = await makeAdminAndSignIn(server, { email: 'w42-owner@example.com', roleKey: 'platform_owner' });
  secondOwner = await makeAdminAndSignIn(server, {
    email: 'w42-owner2@example.com',
    roleKey: 'platform_owner',
  });

  const organisationUuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  companies = [];
  for (const [name, price, licenses] of [
    ['Ledger One', 25, 4],
    ['Ledger Two', 40, 2],
    ['Ledger Three', 12.5, 3],
  ] as [string, number, number][]) {
    const seeded = await seedCompanyOnPlan({
      name,
      organisationUuid,
      monthlyPrice: price,
      licenses,
    });
    companies.push(seeded.companyUuid);
  }

  await call(server, 'POST', '/invoices/runs', {
    token: finance.token,
    body: { period_start: PERIOD.start, period_end: PERIOD.end },
  });

  // Issue with a fixed date, so the accounting period is the one being proved.
  const drafts = await rows<Row & { uuid: string }>(
    control(),
    `SELECT uuid FROM invoice WHERE period_start = ? AND status = 'draft' ORDER BY id`,
    [PERIOD.start],
  );
  for (const draft of drafts) {
    await transaction(control(), (conn) => issueInvoice(conn, draft.uuid, owner.uuid, ISSUED_AT));
  }
});

after(async () => {
  await server.stop();
  await shutdown();
});

const PROOF_PERIOD = { start: '2026-09-01', end: '2026-09-30' };

describe('three paths, one number', () => {
  it('every journal balances before anything else is claimed', async () => {
    const broken = await unbalancedJournals();
    assert.deepEqual(broken, [], 'no journal has debits that differ from its credits');
  });

  it('invoice totals, the revenue metric and the ledger agree exactly', async () => {
    const proof = await threePaths(PROOF_PERIOD);
    assert.ok(proof.path_a_invoice_totals_micros > 0, 'the control: there is money to compare');
    assert.equal(proof.spread_micros, 0);
    assert.equal(proof.agree, true);
    assert.equal(proof.path_a_invoice_totals_micros, proof.path_b_revenue_metric_micros);
    assert.equal(proof.path_b_revenue_metric_micros, proof.path_c_ledger_revenue_micros);
  });

  it('the same answer comes back through the API', async () => {
    const res = await call<{ data: { agree: boolean; path_c_ledger_revenue_micros: number } }>(
      server,
      'GET',
      `/revenue/three-paths?month=2026-09`,
      { token: owner.token },
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.data.agree, true);
    const direct = await threePaths(PROOF_PERIOD);
    assert.equal(res.body.data.path_c_ledger_revenue_micros, direct.path_c_ledger_revenue_micros);
  });
});

describe('the control: a credit note moves all three paths by the same amount', () => {
  it('moves every path down by the net value of the credit', async () => {
    const before = await threePaths(PROOF_PERIOD);
    const invoice = await one<Row & { uuid: string; company_uuid: string }>(
      control(),
      `SELECT uuid, company_uuid FROM invoice WHERE period_start = ? AND status = 'issued' ORDER BY id LIMIT 1`,
      [PERIOD.start],
    );
    assert.ok(invoice !== null);

    const creditNet = 7_500_000;
    const issued = await call<{ data: { total_micros: number; credit_number: string } }>(
      server,
      'POST',
      '/credits/notes',
      {
        token: owner.token,
        body: {
          company_uuid: invoice.company_uuid,
          destination: 'invoice',
          invoice_uuid: invoice.uuid,
          reason: 'agreed goodwill on a disputed line',
          lines: [{ description: 'Goodwill', amount_micros: creditNet, tax_micros: 0 }],
        },
      },
    );
    assert.equal(issued.status, 201, 'below the two-person bound, one approver is enough');

    const after = await threePaths(PROOF_PERIOD);
    assert.equal(after.agree, true, 'the three paths still agree after the credit');
    assert.equal(
      before.path_a_invoice_totals_micros - after.path_a_invoice_totals_micros,
      creditNet,
      'path A moved by the credit',
    );
    assert.equal(
      before.path_b_revenue_metric_micros - after.path_b_revenue_metric_micros,
      creditNet,
      'path B moved by the same amount',
    );
    assert.equal(
      before.path_c_ledger_revenue_micros - after.path_c_ledger_revenue_micros,
      creditNet,
      'path C moved by the same amount',
    );

    const stillBalanced = await unbalancedJournals();
    assert.deepEqual(stillBalanced, []);
  });

  it('a credit note above the bound needs a second administrator', async () => {
    const invoice = await one<Row & { uuid: string; company_uuid: string }>(
      control(),
      `SELECT uuid, company_uuid FROM invoice WHERE period_start = ? AND status IN ('issued','partially_paid') ORDER BY id DESC LIMIT 1`,
      [PERIOD.start],
    );

    const big = await call<{ data: { approval_request_uuid: string } }>(
      server,
      'POST',
      '/credits/notes',
      {
        token: owner.token,
        body: {
          company_uuid: invoice!.company_uuid,
          destination: 'wallet',
          reason: 'large goodwill credit',
          lines: [{ description: 'Large goodwill', amount_micros: 60_000_000, tax_micros: 0 }],
        },
      },
    );
    assert.equal(big.status, 202, 'above CREDIT_TWO_PERSON_BOUND_MICROS this waits');

    const approve = await call(
      server,
      'POST',
      `/approvals/${big.body.data.approval_request_uuid}/approve`,
      { token: secondOwner.token, body: { note: 'agreed' } },
    );
    assert.equal(approve.status, 200);
  });
});

describe('the control on the control: the comparison is able to fail', () => {
  it('a deliberately mis-stated ledger makes the three paths disagree', async () => {
    const asserted = await threePaths(PROOF_PERIOD);
    assert.equal(asserted.agree, true, 'starting from agreement');

    // Post a lopsided pair by hand, straight into the table, the way a bug
    // somewhere else would. If the proof cannot see this, the proof is useless.
    await rows(
      control(),
      `INSERT INTO ledger_journal (uuid, idempotency_key, kind, amount_micros, currency, posted_at)
       VALUES (UUID(), 'deliberate-control', 'control', 1000000, 'USD', ?)`,
      [new Date('2026-09-15T00:00:00Z')],
    );
    await rows(
      control(),
      `INSERT INTO ledger_entry
         (uuid, journal_uuid, account_code, side, amount_micros, currency, ref_type, ref_uuid, posted_at)
       SELECT UUID(), uuid, ?, 'credit', 1000000, 'USD', 'control', 'control', posted_at
         FROM ledger_journal WHERE idempotency_key = 'deliberate-control'`,
      [ACCOUNTS.revenue],
    );

    const broken = await threePaths(PROOF_PERIOD);
    assert.equal(broken.agree, false, 'the proof notices');
    assert.equal(broken.spread_micros, 1_000_000);

    const unbalanced = await unbalancedJournals();
    assert.equal(unbalanced.length, 1, 'and the balance check names the journal');

    const revenue = await netRevenueMicros(PROOF_PERIOD.start, PROOF_PERIOD.end);
    assert.equal(revenue, asserted.path_c_ledger_revenue_micros + 1_000_000);
  });
});
