// service_status is derived from the reasons held against a company, so the
// dunning ladder and the fraud engine cannot undo each other's work.
//
// Two lanes wrote the same column. With one column and one reason, a customer
// restricted for suspected toll fraud who then paid an overdue invoice had the
// fraud restriction lifted by the dunning reversal, because the reversal only
// asked "is the column still what I set it to" and RESTRICTED looks the same
// whoever wrote it. This test is that bug, both ways round.
//
// Evidence host: 134.119.214.215 ("215"), throwaway container pa-test-int on
// 127.0.0.1:33620. Never 104.194.8.181, never ucaas-mysql, never c12-rehearsal.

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
  seedCompanyOnPlan,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa7-support';
import { transaction, type Row } from '../../src/db/query';
import { issueInvoice } from '../../src/modules/invoices/service';
import { reverseForPayment, tick } from '../../src/modules/dunning/service';
import {
  activeHolds,
  placeHold,
  reevaluateServiceStatus,
  releaseHold,
  setServiceStatus,
} from '../../src/modules/company/service';

let server: TestServer;
let owner: TestAdmin;

const ISSUED_AT = new Date('2026-09-01T00:00:00Z');
const DUE = new Date('2026-09-15T23:59:59Z');
const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04'];
let nextMonth = 0;

function daysAfterDue(days: number): Date {
  return new Date(DUE.getTime() + days * 86_400_000);
}

async function serviceStatusOf(companyUuid: string): Promise<string | null> {
  const found = await one<Row & { service_status: string | null }>(
    main(),
    'SELECT service_status FROM companies WHERE uuid = ?',
    [companyUuid],
  );
  return found?.service_status ?? null;
}

async function reasonOf(companyUuid: string): Promise<string | null> {
  const found = await one<Row & { service_status_reason: string | null }>(
    main(),
    'SELECT service_status_reason FROM companies WHERE uuid = ?',
    [companyUuid],
  );
  return found?.service_status_reason ?? null;
}

async function setMode(mode: 'off' | 'shadow' | 'enforce'): Promise<void> {
  await exec(control(), `UPDATE dunning_policy SET mode = ? WHERE scope = 'platform'`, [mode]);
}

/** A company with an issued, overdue invoice, so the ladder has something to walk. */
async function overdueCompany(name: string): Promise<{ companyUuid: string; invoiceUuid: string }> {
  const month = MONTHS[nextMonth] as string;
  nextMonth += 1;
  const company = await seedCompanyOnPlan({ name, monthlyPrice: 30, licenses: 1 });
  await call(server, 'POST', '/invoices/runs', { token: owner.token, body: { month } });
  const draft = await one<Row & { uuid: string }>(
    control(),
    `SELECT uuid FROM invoice WHERE company_uuid = ? AND status = 'draft'`,
    [company.companyUuid],
  );
  if (draft === null) throw new Error(`no draft was built for ${name}`);
  await transaction(control(), (conn) => issueInvoice(conn, draft.uuid, owner.uuid, ISSUED_AT));
  return { companyUuid: company.companyUuid, invoiceUuid: draft.uuid };
}

describe('service_status is the most severe hold standing (host: 215, pa-test-int)', () => {
  before(async () => {
    await resetForPa7();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, {
      email: 'holds-owner@example.test',
      roleKey: 'platform_owner',
    });
    await call(server, 'GET', '/dunning/policies', { token: owner.token });
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('no holds means ACTIVE, and one hold sets the column and names its source', async () => {
    const { companyUuid } = await seedCompanyOnPlan({ name: 'Holds Basics Co', monthlyPrice: 10 });
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE', 'the control: it starts ACTIVE');

    const placed = await placeHold({
      companyUuid,
      source: 'fraud',
      status: 'RESTRICTED',
      reason: 'fraud rule burst_high_cost',
    });
    assert.equal(placed.status, 'RESTRICTED');
    assert.equal(await serviceStatusOf(companyUuid), 'RESTRICTED');
    assert.match(String(await reasonOf(companyUuid)), /^fraud: /, 'the column names who holds it');

    const lifted = await releaseHold({ companyUuid, source: 'fraud', reason: 'reviewed, not fraud' });
    assert.equal(lifted.released, true);
    assert.equal(lifted.status, 'ACTIVE');
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE');
    assert.equal(await reasonOf(companyUuid), null);
  });

  it('the most severe hold wins, and removing it falls back to the next one', async () => {
    const { companyUuid } = await seedCompanyOnPlan({ name: 'Severity Co', monthlyPrice: 10 });
    await placeHold({ companyUuid, source: 'fraud', status: 'RESTRICTED', reason: 'burst' });
    await placeHold({ companyUuid, source: 'manual', status: 'SUSPENDED', reason: 'asked by owner' });
    assert.equal(await serviceStatusOf(companyUuid), 'SUSPENDED', 'SUSPENDED outranks RESTRICTED');

    await releaseHold({ companyUuid, source: 'manual', reason: 'owner changed their mind' });
    assert.equal(
      await serviceStatusOf(companyUuid),
      'RESTRICTED',
      'the fraud hold is still standing, so it does not go ACTIVE',
    );

    await releaseHold({ companyUuid, source: 'fraud', reason: 'reviewed' });
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE');
  });

  it('a source holds one reason at a time: dunning restrict then suspend leaves one row', async () => {
    const { companyUuid } = await seedCompanyOnPlan({ name: 'One Row Co', monthlyPrice: 10 });
    await placeHold({ companyUuid, source: 'dunning', status: 'RESTRICTED', reason: 'step 3' });
    await placeHold({ companyUuid, source: 'dunning', status: 'SUSPENDED', reason: 'step 4' });
    const holds = await activeHolds(companyUuid);
    assert.equal(holds.length, 1, 'one source, one standing hold');
    assert.equal(holds[0]?.status, 'SUSPENDED');
    assert.equal(await serviceStatusOf(companyUuid), 'SUSPENDED');
  });

  // THE PROOF. This is the bug the single column could not express.
  it('PROOF: a dunning reversal does not lift a fraud restriction', async () => {
    await setMode('enforce');
    const { companyUuid, invoiceUuid } = await overdueCompany('Fraud And Overdue Co');

    await tick(daysAfterDue(3));
    await tick(daysAfterDue(7));
    await tick(daysAfterDue(14));
    assert.equal(await serviceStatusOf(companyUuid), 'RESTRICTED', 'the ladder restricted them');

    // The fraud engine restricts the same company, for its own reason.
    await placeHold({
      companyUuid,
      source: 'fraud',
      status: 'RESTRICTED',
      reason: 'fraud rule burst_high_cost',
    });
    assert.equal((await activeHolds(companyUuid)).length, 2, 'two reasons, two rows');

    const reversal = await reverseForPayment(invoiceUuid, 'payment received');
    assert.equal(reversal.reversed, true, 'the ladder did close');
    assert.equal(
      reversal.service_status_restored,
      false,
      'paying an invoice is not evidence the fraud was a false alarm',
    );
    assert.deepEqual(reversal.still_held_by, ['fraud'], 'and it says who is still holding them');

    assert.equal(await serviceStatusOf(companyUuid), 'RESTRICTED', 'still restricted, by fraud');
    assert.match(String(await reasonOf(companyUuid)), /^fraud: /, 'and the reason now names fraud');
    const left = await activeHolds(companyUuid);
    assert.deepEqual(
      left.map((h) => h.source),
      ['fraud'],
      'the dunning hold went; the fraud hold stayed',
    );

    // CONTROL. Lift the fraud hold too and the company comes back, which proves
    // the assertions above are the rule working and not the company being stuck.
    const cleared = await releaseHold({ companyUuid, source: 'fraud', reason: 'reviewed, not fraud' });
    assert.equal(cleared.status, 'ACTIVE');
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE');
  });

  // THE PROOF, the other way round.
  it('PROOF: lifting a fraud restriction does not lift a dunning suspension', async () => {
    await setMode('enforce');
    const { companyUuid } = await overdueCompany('Fraud Cleared Still Overdue Co');

    await tick(daysAfterDue(3));
    await tick(daysAfterDue(7));
    await tick(daysAfterDue(14));
    await tick(daysAfterDue(21));
    assert.equal(await serviceStatusOf(companyUuid), 'SUSPENDED', 'the ladder suspended them');

    await placeHold({ companyUuid, source: 'fraud', status: 'RESTRICTED', reason: 'burst' });
    assert.equal(
      await serviceStatusOf(companyUuid),
      'SUSPENDED',
      'a RESTRICTED hold does not soften a SUSPENDED one',
    );

    await releaseHold({ companyUuid, source: 'fraud', reason: 'reviewed, not fraud' });
    assert.equal(
      await serviceStatusOf(companyUuid),
      'SUSPENDED',
      'the invoice is still unpaid, so they are still suspended',
    );
    assert.deepEqual(
      (await activeHolds(companyUuid)).map((h) => h.source),
      ['dunning'],
    );
  });

  // CONTROL on the whole model: the old single-column setter still works, and
  // it works by holding a reason like everything else.
  it('CONTROL: the old setServiceStatus still behaves, as a manual hold', async () => {
    const { companyUuid } = await seedCompanyOnPlan({ name: 'Legacy Setter Co', monthlyPrice: 10 });
    assert.equal(await setServiceStatus({ uuid: companyUuid, status: 'SUSPENDED', reason: 'by hand' }), true);
    assert.equal(await serviceStatusOf(companyUuid), 'SUSPENDED');
    assert.deepEqual(
      (await activeHolds(companyUuid)).map((h) => h.source),
      ['manual'],
      'a hand-set status is a manual hold, not an unexplained column value',
    );

    assert.equal(await setServiceStatus({ uuid: companyUuid, status: 'ACTIVE', reason: 'reinstated' }), true);
    assert.equal(await serviceStatusOf(companyUuid), 'ACTIVE');
    assert.deepEqual(await activeHolds(companyUuid), []);
  });

  it('re-evaluating a company nobody holds is safe and reports ACTIVE', async () => {
    const { companyUuid } = await seedCompanyOnPlan({ name: 'Nothing Held Co', monthlyPrice: 10 });
    const state = await reevaluateServiceStatus(companyUuid);
    assert.equal(state.status, 'ACTIVE');
    assert.deepEqual(state.holds, []);
    assert.equal(state.changed, false, 'it was already ACTIVE, so nothing was written');
  });
});
