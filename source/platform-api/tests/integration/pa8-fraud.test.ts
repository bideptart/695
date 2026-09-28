// The fraud engine end to end: a fake clock, synthetic ledger rows, real
// deduplication, and the optional automatic restriction that ships off.
//
// Measured on 134.119.214.215 ("215"), container pa-test-int. Never 181.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  addMeterRows,
  control,
  dropTenants,
  exec,
  main,
  makeTenant,
  resetPa8,
  shutdownPa8,
  type SyntheticTenant,
} from './pa8-harness';
import { call, makeAdminAndSignIn, startServer, type TestAdmin, type TestServer } from './harness';
import { one, rows } from '../../src/db/query';
import { runFraudTick, seedDefaultRules } from '../../src/modules/fraud/engine';

const NOW = new Date('2026-09-20T12:00:00.000Z');
const HIGH_COST_PREFIX = '88213';
const names = ['pa8t_fraud_a', 'pa8t_fraud_b'];

let server: TestServer;
let owner: TestAdmin;
let ops: TestAdmin;
let l1: TestAdmin;
let suspect: SyntheticTenant;
let innocent: SyntheticTenant;

/** Fifty calls in two minutes, ending four minutes before the tick. */
async function spike(tenant: SyntheticTenant, destination: string, klass: string): Promise<void> {
  const first = new Date(NOW.getTime() - 4 * 60_000);
  await addMeterRows(
    Array.from({ length: 50 }, (_unused, i) => ({
      dbName: tenant.dbName,
      companyUuid: tenant.companyUuid,
      callHistoryId: 100_000 + i + (destination === HIGH_COST_PREFIX + '5550000' ? 0 : 500),
      startStamp: new Date(first.getTime() + i * 2_400),
      destination,
      klass,
      billsec: 45,
      minutes: 0.75,
      wouldCharge: 0.25,
    })),
  );
}

describe('fraud detection', () => {
  before(async () => {
    await resetPa8();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa8-fraud-owner@example.com', roleKey: 'platform_owner' });
    ops = await makeAdminAndSignIn(server, { email: 'pa8-fraud-ops@example.com', roleKey: 'network_ops' });
    l1 = await makeAdminAndSignIn(server, { email: 'pa8-fraud-l1@example.com', roleKey: 'support_l1' });
    suspect = await makeTenant({ name: 'pa8t_fraud_a' });
    innocent = await makeTenant({ name: 'pa8t_fraud_b' });
    await seedDefaultRules();
  });

  after(async () => {
    await server.stop();
    await dropTenants(names);
    await shutdownPa8();
  });

  it('the high-cost destination list starts empty and is dated', async () => {
    const res = await call<{ data: unknown[]; note: string }>(server, 'GET', '/fraud/destinations', {
      token: ops.token,
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, []);
    assert.match(res.body.note, /switch lanes read/);
  });

  it('a high-cost destination can be added, and defaults to blocking new companies', async () => {
    const res = await call<{ data: Record<string, unknown> }>(server, 'POST', '/fraud/destinations', {
      token: ops.token,
      body: { prefix: HIGH_COST_PREFIX, label: 'a high-cost range', effective_from: '2026-01-01' },
    });
    assert.equal(res.status, 201);
    const row = await one<RowDataPacket>(control(), 'SELECT * FROM fraud_destination_list WHERE prefix = ?', [
      HIGH_COST_PREFIX,
    ]);
    assert.equal(row?.['risk'], 'blocked');
    assert.equal(Number(row?.['block_new_companies']), 1);
    assert.equal(row?.['effective_to'], null);
  });

  it('CONTROL: a support_l1 token cannot add one', async () => {
    const res = await call(server, 'POST', '/fraud/destinations', {
      token: l1.token,
      body: { prefix: '999', effective_from: '2026-01-01' },
    });
    assert.equal(res.status, 403);
  });

  it('PROOF: 50 calls to a high-cost destination raise an alert within five minutes', async () => {
    await spike(suspect, `${HIGH_COST_PREFIX}5550000`, 'INTERNATIONAL');
    const result = await runFraudTick({ now: NOW, windowMinutes: 60 });
    assert.equal(result.available, true);
    assert.equal(result.rowsExamined, 50);
    assert.ok(result.alertsRaised >= 1);

    const alert = await one<RowDataPacket>(
      control(),
      "SELECT * FROM fraud_alert WHERE company_uuid = ? AND rule_key = 'burst_high_cost'",
      [suspect.companyUuid],
    );
    assert.ok(alert !== null, 'no burst alert was raised');
    assert.equal(alert['severity'], 'critical');
    assert.equal(alert['status'], 'open');

    const firstSeen = new Date(alert['first_seen_at'] as Date);
    const detectedWithinMs = NOW.getTime() - firstSeen.getTime();
    assert.ok(
      detectedWithinMs <= 5 * 60_000,
      `the alert names a first call ${Math.round(detectedWithinMs / 1000)}s before the tick, which is over five minutes`,
    );

    const detail = JSON.parse(String(alert['detail'])) as Record<string, unknown>;
    assert.equal(detail['calls_in_window'], 50);
    assert.match(String(detail['source']), /usage_meter/);
  });

  it('the run is recorded, with what it looked at and where it came from', async () => {
    const run = await one<RowDataPacket>(control(), 'SELECT * FROM fraud_run ORDER BY started_at DESC LIMIT 1');
    assert.equal(run?.['status'], 'complete');
    assert.equal(Number(run?.['rows_examined']), 50);
    assert.match(String(run?.['source']), /usage_meter/);
  });

  it('CONTROL: the same 50 calls to a domestic destination raise nothing', async () => {
    const before = await rows(control(), 'SELECT uuid FROM fraud_alert');
    await spike(innocent, '15550009999', 'DOMESTIC');
    await runFraudTick({ now: NOW, windowMinutes: 60 });
    const innocentAlerts = await rows(
      control(),
      "SELECT uuid FROM fraud_alert WHERE company_uuid = ? AND rule_key = 'burst_high_cost'",
      [innocent.companyUuid],
    );
    assert.deepEqual(innocentAlerts, [], 'a domestic spike raised a toll-fraud alert');
    const after = await rows(control(), 'SELECT uuid FROM fraud_alert');
    assert.ok(after.length >= before.length);
  });

  it('CONTROL on the control: putting the domestic prefix on the list makes the same calls fire', async () => {
    await call(server, 'POST', '/fraud/destinations', {
      token: ops.token,
      body: { prefix: '1555000', label: 'planted for the control', effective_from: '2026-01-01' },
    });
    await runFraudTick({ now: NOW, windowMinutes: 60 });
    const innocentAlerts = await rows(
      control(),
      "SELECT uuid FROM fraud_alert WHERE company_uuid = ? AND rule_key = 'burst_high_cost'",
      [innocent.companyUuid],
    );
    assert.equal(innocentAlerts.length, 1, 'the detector cannot see a spike it should see');
    // Put the list back.
    await exec(control(), "DELETE FROM fraud_destination_list WHERE prefix = '1555000'");
    await exec(control(), 'DELETE FROM fraud_alert WHERE company_uuid = ?', [innocent.companyUuid]);
  });

  it('a second tick inside the dedupe window folds into the same alert rather than making a new one', async () => {
    const before = await one<RowDataPacket>(
      control(),
      "SELECT uuid, occurrences FROM fraud_alert WHERE company_uuid = ? AND rule_key = 'burst_high_cost'",
      [suspect.companyUuid],
    );
    const result = await runFraudTick({ now: new Date(NOW.getTime() + 60_000), windowMinutes: 60 });
    assert.ok(result.alertsRepeated >= 1);
    const after = await rows<RowDataPacket>(
      control(),
      "SELECT uuid, occurrences FROM fraud_alert WHERE company_uuid = ? AND rule_key = 'burst_high_cost'",
      [suspect.companyUuid],
    );
    assert.equal(after.length, 1, 'the same burst produced a second alert');
    assert.equal(after[0]?.['uuid'], before?.['uuid']);
    assert.ok(Number(after[0]?.['occurrences']) > Number(before?.['occurrences']));

    const events = await rows(control(), 'SELECT * FROM fraud_alert_event WHERE alert_uuid = ?', [
      before?.['uuid'],
    ]);
    assert.ok(events.length >= 2, 'the repeat was not recorded as an event');
  });

  it('an alert can be acknowledged and then resolved, and each step is recorded', async () => {
    const alert = await one<RowDataPacket>(
      control(),
      "SELECT uuid FROM fraud_alert WHERE company_uuid = ? AND status = 'open' LIMIT 1",
      [suspect.companyUuid],
    );
    const uuid = String(alert?.['uuid']);

    const ack = await call(server, 'POST', `/fraud/alerts/${uuid}/acknowledge`, {
      token: ops.token,
      body: { note: 'looking at it' },
    });
    assert.equal(ack.status, 200);

    const twice = await call(server, 'POST', `/fraud/alerts/${uuid}/acknowledge`, {
      token: ops.token,
      body: {},
    });
    assert.equal(twice.status, 409, 'an already-acknowledged alert was acknowledged again');

    const resolve = await call(server, 'POST', `/fraud/alerts/${uuid}/resolve`, {
      token: ops.token,
      body: { resolution: 'the customer confirmed the calls' },
    });
    assert.equal(resolve.status, 200);

    const row = await one<RowDataPacket>(control(), 'SELECT * FROM fraud_alert WHERE uuid = ?', [uuid]);
    assert.equal(row?.['status'], 'resolved');
    assert.equal(row?.['acknowledged_by'], ops.uuid);
    assert.equal(row?.['resolved_by'], ops.uuid);
    assert.match(String(row?.['resolution']), /confirmed/);
  });

  it('CONTROL: a support_l1 token can neither acknowledge nor resolve', async () => {
    const alert = await one<RowDataPacket>(control(), 'SELECT uuid FROM fraud_alert LIMIT 1');
    for (const action of ['acknowledge', 'resolve']) {
      const res = await call(server, 'POST', `/fraud/alerts/${String(alert?.['uuid'])}/${action}`, {
        token: l1.token,
        body: { resolution: 'no' },
      });
      assert.equal(res.status, 403, `support_l1 could ${action} an alert`);
    }
  });

  it('automatic restriction is off by default, so nothing was restricted', async () => {
    const company = await one<RowDataPacket>(main(), 'SELECT service_status FROM companies WHERE uuid = ?', [
      suspect.companyUuid,
    ]);
    assert.equal(company?.['service_status'], 'ACTIVE');
    const alerts = await rows(control(), 'SELECT auto_action FROM fraud_alert WHERE auto_action IS NOT NULL');
    assert.deepEqual(alerts, [], 'something was restricted while every rule ships with it off');
  });

  it('CONTROL: turned on for one rule, the same alert does restrict the company', async () => {
    await exec(control(), 'DELETE FROM fraud_alert');
    await call(server, 'PUT', '/fraud/rules/burst_high_cost', {
      token: ops.token,
      body: { auto_restrict: true },
    });
    const result = await runFraudTick({ now: new Date(NOW.getTime() + 120_000), windowMinutes: 60 });
    assert.ok(result.autoRestricted.includes(suspect.companyUuid), 'the company was not restricted');

    const company = await one<RowDataPacket>(
      main(),
      'SELECT service_status, service_status_reason FROM companies WHERE uuid = ?',
      [suspect.companyUuid],
    );
    assert.equal(company?.['service_status'], 'RESTRICTED');
    // Was 'fraud:burst_high_cost'. service_status is now derived from the
    // reasons held against a company, and the column names the source that is
    // holding it, so the dunning ladder cannot lift this one by accident.
    assert.equal(company?.['service_status_reason'], 'fraud: burst_high_cost');
    const hold = await one<RowDataPacket>(
      control(),
      `SELECT source, status, ref_type FROM company_service_hold
        WHERE company_uuid = ? AND released_at IS NULL`,
      [suspect.companyUuid],
    );
    assert.equal(hold?.['source'], 'fraud', 'the engine holds its own reason');
    assert.equal(hold?.['status'], 'RESTRICTED');
    assert.equal(hold?.['ref_type'], 'fraud_alert');

    const alert = await one<RowDataPacket>(
      control(),
      "SELECT auto_action FROM fraud_alert WHERE rule_key = 'burst_high_cost' AND company_uuid = ?",
      [suspect.companyUuid],
    );
    assert.equal(alert?.['auto_action'], 'restricted');

    // Put everything back.
    await call(server, 'PUT', '/fraud/rules/burst_high_cost', {
      token: ops.token,
      body: { auto_restrict: false },
    });
    await exec(main(), "UPDATE companies SET service_status = 'ACTIVE' WHERE uuid = ?", [suspect.companyUuid]);
  });

  it('a disabled rule detects nothing, which is how a rule is turned off in an incident', async () => {
    await exec(control(), 'DELETE FROM fraud_alert');
    await call(server, 'PUT', '/fraud/rules/burst_high_cost', { token: ops.token, body: { enabled: false } });
    await runFraudTick({ now: new Date(NOW.getTime() + 180_000), windowMinutes: 60 });
    const alerts = await rows(control(), "SELECT uuid FROM fraud_alert WHERE rule_key = 'burst_high_cost'");
    assert.deepEqual(alerts, []);
    await call(server, 'PUT', '/fraud/rules/burst_high_cost', { token: ops.token, body: { enabled: true } });
  });

  it('a spend cap raises an alert at its threshold (pack C8)', async () => {
    await exec(control(), 'DELETE FROM fraud_alert');
    const res = await call(server, 'PUT', `/fraud/spend-caps/${suspect.companyUuid}`, {
      token: owner.token,
      body: { cap_micros: 10_000_000, cap_window: 'month', alert_at_pct: 80, action: 'alert' },
    });
    assert.equal(res.status, 200);

    // The spike is 50 calls at 0.25 each, which is 12.5 units, over a cap of 10.
    const result = await runFraudTick({ now: new Date(NOW.getTime() + 240_000), windowMinutes: 60 });
    assert.ok(result.alertsRaised >= 1);
    const capAlert = await one<RowDataPacket>(
      control(),
      "SELECT * FROM fraud_alert WHERE rule_key = 'spend_cap' AND company_uuid = ?",
      [suspect.companyUuid],
    );
    assert.ok(capAlert !== null, 'no spend cap alert');
    assert.equal(capAlert['severity'], 'critical', 'over the cap should be critical, not a warning');
    const detail = JSON.parse(String(capAlert['detail'])) as Record<string, unknown>;
    assert.equal(detail['cap_micros'], 10_000_000);
    assert.ok(Number(detail['spent_micros']) >= 12_000_000);
  });

  it('CONTROL: a cap nobody is near raises nothing', async () => {
    await exec(control(), 'DELETE FROM fraud_alert');
    await call(server, 'PUT', `/fraud/spend-caps/${suspect.companyUuid}`, {
      token: owner.token,
      body: { cap_micros: 1_000_000_000, cap_window: 'month', alert_at_pct: 80, action: 'alert' },
    });
    await runFraudTick({ now: new Date(NOW.getTime() + 300_000), windowMinutes: 60 });
    const capAlerts = await rows(control(), "SELECT uuid FROM fraud_alert WHERE rule_key = 'spend_cap'");
    assert.deepEqual(capAlerts, []);
  });

  it('the rule catalogue is readable and says which rules can restrict', async () => {
    const res = await call<{ data: Record<string, unknown>[] }>(server, 'GET', '/fraud/rules', {
      token: ops.token,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 6);
    for (const rule of res.body.data) {
      assert.equal(typeof rule['auto_restrict'], 'boolean');
      assert.equal(typeof rule['params'], 'object');
    }
  });

  it('with no meter table at all it says so, rather than reporting no fraud', async () => {
    const { dropTable } = await import('./pa8-harness');
    await dropTable('usage_meter');
    const result = await runFraudTick({ now: NOW });
    assert.equal(result.available, false);
    assert.equal(result.alertsRaised, 0);
    assert.match(result.reason ?? '', /usage_meter does not exist/);
  });
});
