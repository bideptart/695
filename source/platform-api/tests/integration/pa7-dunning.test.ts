// PA-7 / pack E4 and section 1.4. A failed payment walks the whole ladder on a
// fake clock; a payment mid-ladder reverses it; an override pauses it; and
// shadow mode changes nothing at all.
//
// Evidence host: throwaway mysql:8.0 container pa-test-int on 127.0.0.1:33620,
// on 134.119.214.215 ("215"). Never 104.194.8.181.

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  call,
  control,
  exec,
  main,
  makeAdminAndSignIn,
  one,
  resetForPa7,
  seedCompanyOnPlan,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa7-support';
import { rows, transaction, type Row } from '../../src/db/query';
import { issueInvoice } from '../../src/modules/invoices/service';
import { attemptPayment } from '../../src/modules/payments/service';
import { tick } from '../../src/modules/dunning/service';

let server: TestServer;
let owner: TestAdmin;

const ISSUED_AT = new Date('2026-09-01T00:00:00Z');
/** Due 14 days after issue: 2026-09-15. Offsets below are from that date. */
const DUE = new Date('2026-09-15T23:59:59Z');

/**
 * A run is keyed by its period and its company list is fixed when the run is
 * created, so each customer here gets its own closed month. They are all issued
 * on the same day, which keeps one due date across the whole test.
 */
const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];
let nextMonth = 0;

function daysAfterDue(days: number): Date {
  return new Date(DUE.getTime() + days * 86_400_000);
}

async function issueOneFor(name: string): Promise<{ companyUuid: string; invoiceUuid: string }> {
  const month = MONTHS[nextMonth] as string;
  nextMonth += 1;
  const company = await seedCompanyOnPlan({ name, monthlyPrice: 30, licenses: 1 });
  await call(server, 'POST', '/invoices/runs', { token: owner.token, body: { month } });
  const draft = await one<Row & { uuid: string }>(
    control(),
    `SELECT uuid FROM invoice WHERE company_uuid = ? AND status = 'draft'`,
    [company.companyUuid],
  );
  if (draft === null) throw new Error(`no draft was built for ${name} in ${month}`);
  await transaction(control(), (conn) => issueInvoice(conn, draft.uuid, owner.uuid, ISSUED_AT));
  return { companyUuid: company.companyUuid, invoiceUuid: draft.uuid };
}

async function serviceStatusOf(companyUuid: string): Promise<string | null> {
  const found = await one<Row & { service_status: string | null }>(
    main(),
    'SELECT service_status FROM companies WHERE uuid = ?',
    [companyUuid],
  );
  return found?.service_status ?? null;
}

async function setMode(mode: 'off' | 'shadow' | 'enforce'): Promise<void> {
  await exec(control(), `UPDATE dunning_policy SET mode = ? WHERE scope = 'platform'`, [mode]);
}

before(async () => {
  await resetForPa7();
  server = await startServer();
  owner = await makeAdminAndSignIn(server, { email: 'dun-owner@example.com', roleKey: 'platform_owner' });
  await call(server, 'GET', '/dunning/policies', { token: owner.token });
});

after(async () => {
  await server.stop();
  await shutdown();
});

describe('shadow mode is the default and changes no customer', () => {
  it('records what it would have done, and leaves service_status alone', async () => {
    await setMode('shadow');
    const { companyUuid, invoiceUuid } = await issueOneFor('Shadow Co');
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE', 'the control: it starts ACTIVE');

    for (const offset of [3, 7, 14, 21]) {
      await tick(daysAfterDue(offset));
    }

    const events = await rows<Row & { step_no: number; action: string; applied: number; would_have: string }>(
      control(),
      'SELECT step_no, action, applied, would_have FROM dunning_event WHERE invoice_uuid = ? ORDER BY step_no',
      [invoiceUuid],
    );
    assert.deepEqual(
      events.map((e) => e.action),
      ['remind', 'warn', 'restrict', 'suspend'],
      'all four steps were reached',
    );
    assert.ok(events.every((e) => Number(e.applied) === 0), 'and none of them were applied');
    assert.ok(events[2]!.would_have.includes('RESTRICTED'), 'it says what it would have done');
    assert.equal(
      await serviceStatusOf(companyUuid),
      'ACTIVE',
      'the customer was never touched in shadow mode',
    );

    const sent = await rows<Row & { status: string }>(
      control(),
      'SELECT status FROM notification_outbox WHERE ref_uuid = ?',
      [invoiceUuid],
    );
    assert.equal(sent.length, 4);
    assert.ok(sent.every((s) => s.status === 'suppressed'), 'nothing was queued for sending');
  });
});

describe('enforce mode walks the whole ladder on a fake clock', () => {
  let companyUuid = '';
  let invoiceUuid = '';

  beforeEach(async () => {
    await setMode('enforce');
  });

  it('remind, warn, restrict, suspend, one step per tick', async () => {
    const issued = await issueOneFor('Ladder Co');
    companyUuid = issued.companyUuid;
    invoiceUuid = issued.invoiceUuid;

    const before = await tick(daysAfterDue(1));
    assert.equal(
      before.actions.filter((a) => a.invoice_uuid === invoiceUuid).length,
      0,
      'nothing happens before the first step is due',
    );

    await tick(daysAfterDue(3));
    assert.equal(await stepOf(invoiceUuid), 1);
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE', 'a reminder changes no state');

    await tick(daysAfterDue(7));
    assert.equal(await stepOf(invoiceUuid), 2);
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE');

    await tick(daysAfterDue(14));
    assert.equal(await stepOf(invoiceUuid), 3);
    assert.equal(
      await serviceStatusOf(companyUuid),
      'RESTRICTED',
      'step three restricts chargeable outbound calls',
    );

    await tick(daysAfterDue(21));
    assert.equal(await stepOf(invoiceUuid), 4);
    assert.equal(await serviceStatusOf(companyUuid), 'SUSPENDED');
  });

  it('a second tick at the same moment repeats nothing', async () => {
    const before = await rows<Row & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM dunning_event WHERE invoice_uuid = ?',
      [invoiceUuid],
    );
    await tick(daysAfterDue(21));
    await tick(daysAfterDue(21));
    const after = await rows<Row & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM dunning_event WHERE invoice_uuid = ?',
      [invoiceUuid],
    );
    assert.equal(Number(after[0]!.c), Number(before[0]!.c), 'idempotent');
  });

  it('the state only ever reaches the company through the PA-1 state service', async () => {
    const found = await one<Row & { service_status_reason: string | null }>(
      main(),
      'SELECT service_status_reason FROM companies WHERE uuid = ?',
      [companyUuid],
    );
    assert.match(
      found?.service_status_reason ?? '',
      /dunning step/,
      'the reason column was written by setServiceStatus, not by a raw UPDATE here',
    );
  });
});

describe('a payment mid-ladder reverses it', () => {
  it('puts the customer back to ACTIVE with a reason, and closes the ladder', async () => {
    await setMode('enforce');
    const { companyUuid, invoiceUuid } = await issueOneFor('Pays Up Co');

    await tick(daysAfterDue(3));
    await tick(daysAfterDue(7));
    await tick(daysAfterDue(14));
    assert.equal(await serviceStatusOf(companyUuid), 'RESTRICTED', 'the control: it really was restricted');

    const invoice = await one<Row & { amount_due_micros: number; currency: string }>(
      control(),
      'SELECT amount_due_micros, currency FROM invoice WHERE uuid = ?',
      [invoiceUuid],
    );
    const paid = await attemptPayment({
      companyUuid,
      invoiceUuid,
      amountMicros: Number(invoice!.amount_due_micros),
      currency: invoice!.currency,
      idempotencyKey: `pays-up-${invoiceUuid}`,
      description: 'settling up',
      requestedBy: null,
    });
    assert.equal(paid.attempt.status, 'succeeded');

    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE', 'reversed on payment');
    // Was: the column reads 'payment received'. service_status is now derived
    // from the reasons held against a company, so ACTIVE means there is no
    // reason left to name, and the reversal is recorded on the hold it released.
    const reason = await one<Row & { service_status_reason: string | null }>(
      main(),
      'SELECT service_status_reason FROM companies WHERE uuid = ?',
      [companyUuid],
    );
    assert.equal(reason?.service_status_reason, null, 'nothing holds them, so nothing is named');
    const released = await one<Row & { source: string; release_reason: string | null }>(
      control(),
      `SELECT source, release_reason FROM company_service_hold
        WHERE company_uuid = ? AND released_at IS NOT NULL ORDER BY id DESC LIMIT 1`,
      [companyUuid],
    );
    assert.equal(released?.source, 'dunning');
    assert.equal(released?.release_reason, 'payment received');

    const state = await one<Row & { status: string }>(
      control(),
      'SELECT status FROM dunning_state WHERE invoice_uuid = ?',
      [invoiceUuid],
    );
    assert.equal(state?.status, 'resolved');

    const reversal = await one<Row & { action: string; company_status_to: string }>(
      control(),
      `SELECT action, company_status_to FROM dunning_event WHERE invoice_uuid = ? AND action = 'reverse'`,
      [invoiceUuid],
    );
    assert.equal(reversal?.company_status_to, 'ACTIVE', 'the reversal is recorded, not silent');

    // Nothing further happens to a resolved ladder.
    const later = await tick(daysAfterDue(21));
    assert.equal(later.actions.filter((a) => a.invoice_uuid === invoiceUuid).length, 0);
  });
});

describe('a human can pause the ladder with a reason', () => {
  it('holds the customer where they are until the pause expires', async () => {
    await setMode('enforce');
    const { companyUuid, invoiceUuid } = await issueOneFor('Paused Co');
    await tick(daysAfterDue(3));
    assert.equal(await stepOf(invoiceUuid), 1);

    const state = await one<Row & { uuid: string }>(
      control(),
      'SELECT uuid FROM dunning_state WHERE invoice_uuid = ?',
      [invoiceUuid],
    );

    const paused = await call<{ data: { status: string; paused_until: string } }>(
      server,
      'POST',
      `/dunning/states/${state!.uuid}/override`,
      {
        token: owner.token,
        body: {
          action: 'pause',
          reason: 'customer has agreed a payment plan with finance',
          paused_until: '2026-12-31',
        },
      },
    );
    assert.equal(paused.status, 200);
    assert.equal(paused.body.data.status, 'paused');

    await tick(daysAfterDue(14));
    await tick(daysAfterDue(21));
    assert.equal(await stepOf(invoiceUuid), 1, 'the ladder did not advance while paused');
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE', 'and the customer was not restricted');

    const recorded = await one<Row & { reason: string }>(
      control(),
      `SELECT reason FROM dunning_event WHERE state_uuid = ? AND action = 'override'`,
      [state!.uuid],
    );
    assert.match(recorded!.reason, /payment plan/, 'the reason is on the record');

    const resumed = await call(server, 'POST', `/dunning/states/${state!.uuid}/override`, {
      token: owner.token,
      body: { action: 'resume', reason: 'the payment plan lapsed' },
    });
    assert.equal(resumed.status, 200);

    // One step per tick, always, even after a long pause. A ladder that caught
    // up in a single tick could take a customer from remind to suspended with
    // nothing in between, which is the opposite of what a ladder is for.
    await tick(daysAfterDue(14));
    assert.equal(await stepOf(invoiceUuid), 2, 'it picks up where it left off, one step');
    await tick(daysAfterDue(14));
    assert.equal(await stepOf(invoiceUuid), 3, 'and takes the next step on the next tick');
    assert.equal(await serviceStatusOf(companyUuid), 'RESTRICTED');
  });
});

describe('off means off', () => {
  it('records nothing at all', async () => {
    await setMode('off');
    const { invoiceUuid } = await issueOneFor('Switched Off Co');
    await tick(daysAfterDue(21));
    const events = await rows<Row & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM dunning_event WHERE invoice_uuid = ?',
      [invoiceUuid],
    );
    assert.equal(Number(events[0]!.c), 0);
  });
});

async function stepOf(invoiceUuid: string): Promise<number> {
  const found = await one<Row & { current_step: number }>(
    control(),
    'SELECT current_step FROM dunning_state WHERE invoice_uuid = ?',
    [invoiceUuid],
  );
  return Number(found?.current_step ?? 0);
}
