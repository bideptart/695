// Margin and its coverage (pack D5, D-6), and the collation trap on 181.
// HOST: 134.119.214.215 (215), container pa-test-int on 127.0.0.1:33620.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { main as mainPool } from '../../src/db/pool';
import { rows } from '../../src/db/query';
import {
  meteringSchemaPresent,
  normaliseSql,
  readCopy,
  readFromMeteringRepo,
} from '../fixtures/pa6-pa4-schema';
import {
  call,
  createCompany,
  main,
  makeAdminAndSignIn,
  resetWithPa6Fixtures,
  seedPlan,
  seedProvider,
  seedUsage,
  setCompanyPlan,
  shutdown,
  startServer,
  type FixtureState,
  type TestAdmin,
  type TestServer,
} from './pa6-harness';

let server: TestServer;
let owner: TestAdmin;
let fixtures: FixtureState;
let companyA: string;
let companyB: string;
let planUuid: string;
let carrierUuid: string;

interface MarginBody {
  data: {
    available: boolean;
    reason: string | null;
    dimension: string;
    totals: {
      calls: number;
      calls_with_cost: number;
      coverage_percent: number;
      revenue_micros: number;
      cost_micros: number;
      margin_micros: number;
    };
    rows: {
      key: string | null;
      label: string;
      calls: number;
      calls_with_cost: number;
      coverage_percent: number;
      revenue_micros: number;
      cost_micros: number;
      margin_micros: number;
      available: boolean;
      reason: string | null;
    }[];
    note: string;
  };
}

describe('lane PA-4 owns these tables, not this lane', () => {
  it('the fixture uses PA-4’s own schema files when they are there', async () => {
    fixtures = await resetWithPa6Fixtures();
    if (meteringSchemaPresent()) {
      assert.equal(fixtures.pa4.from, 'metering-repo', fixtures.pa4.note);
    } else {
      assert.equal(fixtures.pa4.from, 'local-copy');
    }
  });

  it('the fallback copy has not drifted from PA-4’s originals', () => {
    if (!meteringSchemaPresent()) {
      assert.ok(true, 'PA-4’s repository is not on this machine, so there is nothing to compare');
      return;
    }
    assert.equal(
      normaliseSql(readCopy()),
      normaliseSql(readFromMeteringRepo()),
      'tests/fixtures/pa6-pa4-schema-copy.sql has drifted from the metering repository. Refresh it.',
    );
  });

  it('usage_cost carries the columns contract 3.7 specifies', async () => {
    const columns = await rows(
      mainPool(),
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usage_cost'`,
    );
    const names = columns.map((c) => String(c['COLUMN_NAME']));
    for (const expected of [
      'usage_meter_id',
      'cost_type',
      'vendor',
      'cost_micros',
      'currency',
      'source',
      'buy_rate_ref',
      'reconciled_at',
    ]) {
      assert.ok(names.includes(expected), `usage_cost has no ${expected} column`);
    }
  });
});

describe('the collation trap measured on 181', () => {
  it('usage_meter and companies really do disagree, in the fixture as on 181', async () => {
    const collations = await rows(
      mainPool(),
      `SELECT TABLE_NAME, COLUMN_NAME, COLLATION_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND ((TABLE_NAME = 'usage_meter' AND COLUMN_NAME = 'company_uuid')
            OR (TABLE_NAME = 'companies' AND COLUMN_NAME = 'uuid'))`,
    );
    const byTable = new Map(collations.map((c) => [String(c['TABLE_NAME']), String(c['COLLATION_NAME'])]));
    assert.equal(byTable.get('usage_meter'), 'utf8mb4_0900_ai_ci');
    assert.equal(byTable.get('companies'), 'utf8mb4_unicode_ci');
  });

  // Control: the join that does NOT name a collation fails, which is why the
  // margin queries all name one.
  it('control: a join that does not name a collation is refused by MySQL', async () => {
    await assert.rejects(
      rows(
        mainPool(),
        'SELECT m.id FROM usage_meter m JOIN companies c ON c.uuid = m.company_uuid LIMIT 1',
      ),
      /Illegal mix of collations/,
    );
  });

  it('the same join naming a collation works', async () => {
    const joined = await rows(
      mainPool(),
      'SELECT m.id FROM usage_meter m JOIN companies c ON c.uuid = m.company_uuid COLLATE utf8mb4_unicode_ci LIMIT 1',
    );
    assert.ok(Array.isArray(joined));
  });
});

describe('margin (host: 215, container pa-test-int)', () => {
  before(async () => {
    fixtures = await resetWithPa6Fixtures();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa6-margin@example.test', roleKey: 'platform_owner' });
    companyA = await createCompany({ name: 'Margin Company A' });
    companyB = await createCompany({ name: 'Margin Company B' });
    planUuid = await seedPlan({ name: 'Margin Plan', monthlyPrice: 20 });
    carrierUuid = await seedProvider({ name: 'Margin Carrier', ratecardUuid: null });
    await setCompanyPlan(companyA, planUuid);
    await setCompanyPlan(companyB, planUuid);
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('says not available, with the reason, when there are no calls at all', async () => {
    const report = await call<MarginBody>(server, 'GET', '/margin/summary?by=company', {
      token: owner.token,
    });
    assert.equal(report.status, 200);
    assert.equal(report.body.data.available, false);
    assert.equal(report.body.data.reason, 'NO_CALLS_IN_PERIOD');
  });

  it('says not available, and why, when calls exist but not one has a cost row', async () => {
    // Three calls charged, no cost rows: exactly what 181 looks like today.
    const startStamp = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    await seedUsage({ companyUuid: companyA, planUuid, callHistoryId: 1, startStamp, wouldCharge: '1.1340' });
    await seedUsage({ companyUuid: companyA, planUuid, callHistoryId: 2, startStamp, wouldCharge: '0.5670' });
    await seedUsage({ companyUuid: companyB, planUuid, callHistoryId: 3, startStamp, wouldCharge: '0.0200' });

    const report = await call<MarginBody>(server, 'GET', '/margin/summary?by=company', {
      token: owner.token,
    });
    assert.equal(report.body.data.available, false);
    assert.equal(report.body.data.reason, 'NO_COST_COVERAGE');
    assert.match(report.body.data.note, /not one of them has a cost row/);
    assert.match(report.body.data.note, /a margin will not be invented/);
    // The revenue side is still reported, because that part IS known.
    assert.equal(report.body.data.totals.revenue_micros, 1_721_000);
    assert.equal(report.body.data.totals.calls, 3);
    assert.equal(report.body.data.rows.length, 0, 'no per-company margin is offered on zero coverage');
  });

  it('the coverage endpoint names the real reason and carries its own control', async () => {
    const coverage = await call<{
      data: {
        calls: number;
        calls_with_cost: number;
        coverage_percent: number;
        buy_cards: number;
        control: { usage_rows_all_time: number; note: string };
        note: string;
      };
    }>(server, 'GET', '/margin/coverage', { token: owner.token });
    assert.equal(coverage.status, 200);
    assert.equal(coverage.body.data.calls, 3);
    assert.equal(coverage.body.data.calls_with_cost, 0);
    assert.equal(coverage.body.data.coverage_percent, 0);
    assert.equal(coverage.body.data.buy_cards, 0);
    assert.match(coverage.body.data.note, /There is no Buy rate card on the platform/);
    // The control: the ledger is not empty, so the zero is about cost.
    assert.equal(coverage.body.data.control.usage_rows_all_time, 3);
    assert.match(coverage.body.data.control.note, /so a zero above is about this period or about cost/);
  });

  it('gives a margin, with the coverage figure beside it, once cost rows exist', async () => {
    const startStamp = new Date(Date.now() - 12 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    // Two calls with cost, one without, so coverage is deliberately partial.
    await seedUsage({
      companyUuid: companyA,
      planUuid,
      callHistoryId: 11,
      startStamp,
      wouldCharge: '1.1340',
      costMicros: 400_000,
      vendorUuid: carrierUuid,
      carrierProviderUuid: carrierUuid,
    });
    await seedUsage({
      companyUuid: companyA,
      planUuid,
      callHistoryId: 12,
      startStamp,
      wouldCharge: '0.5670',
      costMicros: 200_000,
      vendorUuid: carrierUuid,
      carrierProviderUuid: carrierUuid,
    });
    await seedUsage({
      companyUuid: companyB,
      planUuid,
      callHistoryId: 13,
      startStamp,
      wouldCharge: '0.0200',
      carrierProviderUuid: null,
    });

    const report = await call<MarginBody>(server, 'GET', '/margin/summary?by=company', {
      token: owner.token,
    });
    assert.equal(report.body.data.available, true);
    assert.equal(report.body.data.totals.calls, 6);
    assert.equal(report.body.data.totals.calls_with_cost, 2);
    assert.equal(report.body.data.totals.coverage_percent, 33.33);
    assert.equal(report.body.data.totals.cost_micros, 600_000);
    assert.match(report.body.data.note, /Only 33.33% of the calls/);
    assert.match(report.body.data.note, /Do not quote it without this figure beside it/);

    const a = report.body.data.rows.find((r) => r.label === 'Margin Company A');
    assert.ok(a);
    assert.equal(a.calls, 4);
    assert.equal(a.calls_with_cost, 2);
    assert.equal(a.coverage_percent, 50);
    // 1.1340 + 0.5670 + 1.1340 + 0.5670 = 3.4020
    assert.equal(a.revenue_micros, 3_402_000);
    assert.equal(a.cost_micros, 600_000);
    assert.equal(a.margin_micros, a.revenue_micros - 600_000);

    const b = report.body.data.rows.find((r) => r.label === 'Margin Company B');
    assert.ok(b);
    assert.equal(b.calls_with_cost, 0);
    assert.equal(b.available, false);
    assert.match(b.reason ?? '', /no call in this group has a cost row/);
  });

  it('does not count revenue twice when a call has two cost rows', async () => {
    const startStamp = new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    const usageId = await seedUsage({
      companyUuid: companyB,
      planUuid,
      callHistoryId: 21,
      startStamp,
      wouldCharge: '2.0000',
      costMicros: 500_000,
      vendorUuid: carrierUuid,
    });
    // A second cost type on the same call, which is what usage_cost is keyed for.
    await main().query(
      `INSERT INTO usage_cost (usage_meter_id, cost_type, vendor, cost_micros, currency, source)
       VALUES (?, 'infra', ?, 100000, 'USD', 'estimated')`,
      [usageId, carrierUuid],
    );

    const report = await call<MarginBody>(server, 'GET', '/margin/summary?by=company', {
      token: owner.token,
    });
    const b = report.body.data.rows.find((r) => r.label === 'Margin Company B');
    assert.ok(b);
    assert.equal(b.calls, 3, 'three calls, not four: the second cost row is not another call');
    assert.equal(b.revenue_micros, 20_000 + 20_000 + 2_000_000, 'the 2.0000 call is counted once');
    assert.equal(b.cost_micros, 600_000, 'both cost rows are added up');
  });

  it('groups by plan, destination country, carrier and day', async () => {
    for (const dimension of ['plan', 'country', 'carrier', 'day'] as const) {
      const report = await call<MarginBody>(server, 'GET', `/margin/summary?by=${dimension}`, {
        token: owner.token,
      });
      assert.equal(report.status, 200, `by=${dimension} failed`);
      assert.equal(report.body.data.available, true, `by=${dimension} should be available`);
      assert.equal(report.body.data.dimension, dimension);
      assert.ok(report.body.data.rows.length > 0, `by=${dimension} returned no rows`);
    }

    const byCarrier = await call<MarginBody>(server, 'GET', '/margin/summary?by=carrier', {
      token: owner.token,
    });
    const named = byCarrier.body.data.rows.find((r) => r.label === 'Margin Carrier');
    assert.ok(named, 'the carrier that carried the leg should be named');
    const unattributed = byCarrier.body.data.rows.find((r) => r.label === 'unattributed');
    assert.ok(unattributed, 'a call with no attribution is shown as unattributed, not hidden');

    const byPlan = await call<MarginBody>(server, 'GET', '/margin/summary?by=plan', { token: owner.token });
    assert.ok(byPlan.body.data.rows.some((r) => r.label === 'Margin Plan'));
  });

  it('every list carries data_as_of and a row count (contract 3.8)', async () => {
    const prices = await call<{ data: unknown[]; row_count: number; data_as_of: string }>(
      server,
      'GET',
      '/pricebook/entries',
      { token: owner.token },
    );
    assert.equal(prices.status, 200);
    assert.equal(typeof prices.body.data_as_of, 'string');
    assert.equal(prices.body.row_count, prices.body.data.length);
  });

  it('margin is refused to a staff member who does not hold margin.view', async () => {
    const support = await makeAdminAndSignIn(server, {
      email: 'pa6-margin-l1@example.test',
      roleKey: 'support_l1',
    });
    const refused = await call<{ error: { code: string } }>(server, 'GET', '/margin/summary?by=company', {
      token: support.token,
    });
    assert.equal(refused.status, 403);
    assert.equal(refused.headers.get('x-platform-gate'), 'refuse');
    // Control: the same person is allowed something they do hold.
    const allowed = await call(server, 'GET', '/companies', { token: support.token });
    assert.equal(allowed.status, 200);
  });

  it('a grant limited to named customers can never carry cost or margin', async () => {
    const scoped = await makeAdminAndSignIn(server, {
      email: 'pa6-scoped@example.test',
      roleKey: 'finance',
      scopeKind: 'company',
      companyUuids: [companyA],
    });
    const refused = await call<{ error: { code: string } }>(server, 'GET', '/margin/summary?by=company', {
      token: scoped.token,
    });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.code, 'SCOPED_GRANT_CANNOT_HOLD_KEY');

    const alsoRefused = await call<{ error: { code: string } }>(server, 'GET', '/pricebook/entries', {
      token: scoped.token,
    });
    assert.equal(alsoRefused.status, 403);
    assert.equal(alsoRefused.body.error.code, 'SCOPED_GRANT_CANNOT_HOLD_KEY');
  });
});
