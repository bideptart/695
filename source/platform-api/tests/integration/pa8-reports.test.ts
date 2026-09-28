// Reports: the executive dashboard on facts, saved views, CSV export, the PII
// gate, and the schedule tick that renders into an outbox and sends nothing.
//
// Measured on 134.119.214.215 ("215"), container pa-test-int. Never 181.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  addMeterRows,
  addTenantCalls,
  control,
  dropTenants,
  makeTenant,
  resetPa8,
  shutdownPa8,
  type SyntheticTenant,
} from './pa8-harness';
import { auditFor, call, makeAdminAndSignIn, startServer, type TestAdmin, type TestServer } from './harness';
import { one, rows } from '../../src/db/query';
import { collect } from '../../src/modules/rollups/collector';
import { runScheduleTick } from '../../src/modules/reports/schedules';

const DAY = '2026-09-15';
const names = ['pa8t_rep_a', 'pa8t_rep_b'];

let server: TestServer;
let owner: TestAdmin;
let readOnly: TestAdmin;
let compliance: TestAdmin;
let alpha: SyntheticTenant;
let bravo: SyntheticTenant;
/** Read back from the schedule the service itself computed, not guessed. */
let dueAt: Date;

describe('reports', () => {
  before(async () => {
    await resetPa8();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa8-rep-owner@example.com', roleKey: 'platform_owner' });
    readOnly = await makeAdminAndSignIn(server, { email: 'pa8-rep-ro@example.com', roleKey: 'read_only' });
    compliance = await makeAdminAndSignIn(server, { email: 'pa8-rep-comp@example.com', roleKey: 'compliance' });

    alpha = await makeTenant({ name: 'pa8t_rep_a' });
    bravo = await makeTenant({ name: 'pa8t_rep_b' });
    for (const tenant of [alpha, bravo]) {
      const ids = await addTenantCalls(
        tenant.dbName,
        Array.from({ length: 4 }, (_unused, i) => ({
          startStamp: new Date(`${DAY}T09:0${i}:00.000Z`),
          billsec: 60,
        })),
      );
      await addMeterRows(
        ids.map((id, i) => ({
          dbName: tenant.dbName,
          companyUuid: tenant.companyUuid,
          callHistoryId: id,
          startStamp: new Date(`${DAY}T09:0${i}:00.000Z`),
          billsec: 60,
          minutes: 1,
          klass: i % 2 === 0 ? 'DOMESTIC' : 'INTERNATIONAL',
          wouldCharge: 0.05,
        })),
      );
    }
    await collect({ dayFrom: DAY, dayTo: DAY, rebuild: true });
  });

  after(async () => {
    await server.stop();
    await dropTenants(names);
    await shutdownPa8();
  });

  it('the catalogue says which reports carry personal data and which key exports them', async () => {
    const res = await call<{ data: Record<string, unknown>[] }>(server, 'GET', '/reports/catalogue', {
      token: readOnly.token,
    });
    assert.equal(res.status, 200);
    const contacts = res.body.data.find((r) => r['key'] === 'company_contacts');
    assert.equal(contacts?.['personal_data'], true);
    assert.equal(contacts?.['export_permission'], 'report.export.pii');
    const usage = res.body.data.find((r) => r['key'] === 'company_usage');
    assert.equal(usage?.['personal_data'], false);
  });

  it('the executive dashboard is built entirely on facts and names every source', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'GET',
      `/reports/dashboard?from=${DAY}&to=${DAY}&top=5`,
      { token: owner.token },
    );
    assert.equal(res.status, 200);
    const data = res.body.data;

    const companies = data['companies'] as Record<string, unknown>;
    assert.equal(companies['total'], 2);
    assert.equal(companies['source'], 'mycountrymobile_db.companies');

    const totals = data['totals'] as Record<string, number>;
    assert.equal(totals['calls'], 8);
    assert.equal(totals['minutes'], 8);
    assert.equal(totals['would_charge_micros'], 8 * 50_000);

    const top = data['top_companies'] as Record<string, unknown>[];
    assert.equal(top.length, 2);
    assert.ok(top.every((t) => typeof t['company_name'] === 'string'));

    const money = data['money'] as Record<string, Record<string, unknown>>;
    assert.equal(money['revenue']?.['available'], false);
    assert.equal(money['cost']?.['available'], false);

    const asOf = data['data_as_of'] as Record<string, string | null>;
    assert.ok(asOf['usage'] !== null, 'the dashboard does not say when it was computed');
    assert.ok((data['sources'] as string[]).includes('fact_daily_company_usage'));
  });

  it('every list says how many rows and when the figures were computed (pack G6)', async () => {
    const res = await call<Record<string, unknown>>(
      server,
      'GET',
      `/rollups/usage?from=${DAY}&to=${DAY}`,
      { token: readOnly.token },
    );
    assert.equal(res.status, 200);
    assert.equal(typeof res.body['row_count'], 'number');
    assert.ok(res.body['data_as_of'] !== undefined);
    assert.equal(res.body['source'], 'fact_daily_company_usage');
  });

  it('a report can be run and returns its rows with their provenance', async () => {
    const res = await call<Record<string, unknown>>(server, 'POST', '/reports/run', {
      token: readOnly.token,
      body: { report_key: 'company_usage', params: { from: DAY, to: DAY } },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body['source'], 'fact_daily_company_usage');
    assert.equal(res.body['available'], true);
    assert.ok((res.body['data'] as unknown[]).length > 0);
  });

  it('payment health is reported as UNAVAILABLE rather than as no money owed', async () => {
    const res = await call<Record<string, unknown>>(server, 'POST', '/reports/run', {
      token: readOnly.token,
      body: { report_key: 'payment_health', params: { from: DAY, to: DAY } },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body['available'], false);
    assert.equal(res.body['row_count'], 0);
    assert.match(String(res.body['reason']), /Lane PA-7 owns them/);
    assert.match(String(res.body['reason']), /nobody owes anything/);
  });

  it('a report that does not exist is a 404, with the name in the message', async () => {
    const res = await call<{ error: { code: string; message: string } }>(server, 'POST', '/reports/run', {
      token: readOnly.token,
      body: { report_key: 'invented_report' },
    });
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NO_SUCH_REPORT');
    assert.match(res.body.error.message, /invented_report/);
  });

  it('CSV export streams a file whose first lines say where the figures came from', async () => {
    const res = await fetch(
      `${server.base}/reports/export?report_key=company_usage&from=${DAY}&to=${DAY}`,
      { headers: { authorization: `Bearer ${readOnly.token}` } },
    );
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="company_usage-/);
    const body = await res.text();
    const lines = body.split('\r\n');
    assert.equal(lines[0], '# report: company_usage');
    assert.equal(lines[1], '# source: fact_daily_company_usage');
    assert.equal(lines[4], '# personal_data: no');
    assert.match(lines[5] ?? '', /^day,company_uuid,/);
    assert.ok(body.includes(alpha.companyUuid));
  });

  it('a personal-data report is REFUSED on the ordinary export, and says which key it needs', async () => {
    const res = await call<{ error: { code: string; message: string } }>(
      server,
      'GET',
      `/reports/export?report_key=company_contacts&from=${DAY}&to=${DAY}`,
      { token: readOnly.token },
    );
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'PII_REPORT');
    assert.match(res.body.error.message, /report\.export\.pii/);
  });

  it('CONTROL: read_only cannot reach the personal-data export at all', async () => {
    const res = await call(
      server,
      'GET',
      `/reports/export-pii?report_key=company_contacts&from=${DAY}&to=${DAY}`,
      { token: readOnly.token },
    );
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('x-platform-gate'), 'refuse');
  });

  it('with report.export.pii and a fresh re-authentication, the export runs and is audited AS A READ', async () => {
    const reauth = await call(server, 'POST', '/auth/reauth', {
      token: compliance.token,
      body: { password: compliance.password },
    });
    assert.equal(reauth.status, 200);

    const res = await fetch(
      `${server.base}/reports/export-pii?report_key=company_contacts&from=${DAY}&to=${DAY}`,
      { headers: { authorization: `Bearer ${compliance.token}` } },
    );
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.match(body, /# personal_data: yes/);
    assert.match(body, /# audited_as: read/);

    const requestId = res.headers.get('x-request-id');
    const audit = await auditFor(requestId as string);
    assert.equal(audit?.['permission_key'], 'report.export.pii');
    assert.equal(Number(audit?.['is_read']), 1, 'a personal-data export was not recorded as a read');
    assert.equal(audit?.['outcome'], 'allowed');
  });

  it('a value a spreadsheet would execute is defused in the exported file', async () => {
    const { renderCsv } = await import('../../src/modules/reports/csv');
    assert.match(renderCsv(['a'], [{ a: '=cmd|calc' }]), /'=cmd\|calc/);
  });

  it('a view can be saved, listed and deleted by its owner only', async () => {
    const created = await call<{ data: Record<string, unknown> }>(server, 'POST', '/reports/views', {
      token: readOnly.token,
      body: { name: 'My daily usage', report_key: 'company_usage', params: { from: DAY, to: DAY } },
    });
    assert.equal(created.status, 201);
    const uuid = String(created.body.data['uuid']);

    const mine = await call<{ data: Record<string, unknown>[] }>(server, 'GET', '/reports/views', {
      token: readOnly.token,
    });
    assert.equal(mine.body.data.length, 1);
    assert.equal(typeof mine.body.data[0]?.['params'], 'object');

    const theirs = await call<{ data: unknown[] }>(server, 'GET', '/reports/views', { token: owner.token });
    assert.deepEqual(theirs.body.data, [], 'a private view was visible to another administrator');

    const notOwner = await call(server, 'DELETE', `/reports/views/${uuid}`, { token: owner.token });
    assert.equal(notOwner.status, 404, 'somebody else deleted a private saved view');

    const deleted = await call(server, 'DELETE', `/reports/views/${uuid}`, { token: readOnly.token });
    assert.equal(deleted.status, 200);
  });

  it('a shared view is visible to every administrator who may read reports', async () => {
    await call(server, 'POST', '/reports/views', {
      token: readOnly.token,
      body: { name: 'Shared usage', report_key: 'company_usage', params: {}, shared: true },
    });
    const theirs = await call<{ data: Record<string, unknown>[] }>(server, 'GET', '/reports/views', {
      token: owner.token,
    });
    assert.equal(theirs.body.data.length, 1);
    assert.equal(theirs.body.data[0]?.['name'], 'Shared usage');
  });

  it('a saved view naming a report that does not exist is refused', async () => {
    const res = await call<{ error: { code: string } }>(server, 'POST', '/reports/views', {
      token: readOnly.token,
      body: { name: 'Nonsense', report_key: 'no_such_report' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'NO_SUCH_REPORT');
  });

  it('a schedule can be created, and it says plainly that nothing is delivered', async () => {
    const res = await call<{ data: Record<string, unknown> }>(server, 'POST', '/reports/schedules', {
      token: owner.token,
      body: {
        name: 'Daily usage to finance',
        report_key: 'company_usage',
        params: { from: DAY, to: DAY },
        cadence: 'daily',
        hour_utc: 6,
        recipients: ['finance@example.com'],
        format: 'csv',
      },
    });
    assert.equal(res.status, 201);
    assert.match(String(res.body.data['delivery']), /Renders into report_outbox/);
    assert.match(String(res.body.data['delivery']), /sends mail/);

    const stored = await one<RowDataPacket>(control(), 'SELECT * FROM report_schedule WHERE name = ?', [
      'Daily usage to finance',
    ]);
    assert.ok(stored?.['next_run_at'] !== null, 'a schedule with no next run will never fire');
    dueAt = new Date(stored?.['next_run_at'] as Date);
    assert.ok(dueAt.getUTCHours() === 6, 'the schedule is not due at the hour it asked for');
  });

  it('the tick renders a due schedule into the outbox, and delivers nothing', async () => {
    const result = await runScheduleTick(new Date(dueAt.getTime() + 60_000));
    assert.equal(result.examined, 1);
    assert.equal(result.rendered, 1);
    assert.equal(result.failed, 0);
    assert.equal(result.delivered, 0);
    assert.match(result.note, /sends nothing|delivers a report to anybody/);

    const outbox = await one<RowDataPacket>(control(), 'SELECT * FROM report_outbox ORDER BY rendered_at DESC LIMIT 1');
    assert.equal(outbox?.['status'], 'rendered');
    assert.equal(outbox?.['delivered_at'], null, 'something was marked delivered');
    assert.ok(Number(outbox?.['row_count']) > 0);
    assert.match(String(outbox?.['body']), /# report: company_usage/);
    assert.match(String(outbox?.['body']), /# source: fact_daily_company_usage/);
  });

  it('a schedule that is not due yet is left alone', async () => {
    const result = await runScheduleTick(new Date(dueAt.getTime() + 120_000));
    assert.equal(result.examined, 0);
    assert.equal(result.rendered, 0);
  });

  it('CONTROL: the next day it is due again, and renders again', async () => {
    const result = await runScheduleTick(new Date(dueAt.getTime() + 86_400_000 + 60_000));
    assert.equal(result.examined, 1);
    assert.equal(result.rendered, 1);
    const outbox = await rows(control(), 'SELECT uuid FROM report_outbox');
    assert.equal(outbox.length, 2);
  });

  it('a schedule naming a report that vanished is recorded as failed, not silently dropped', async () => {
    await control().query(
      "INSERT INTO report_schedule (uuid, name, report_key, cadence, hour_utc, format, enabled) VALUES (UUID(), 'Broken', 'gone_away', 'daily', 6, 'csv', 1)",
    );
    const result = await runScheduleTick(new Date(dueAt.getTime() + 2 * 86_400_000 + 60_000));
    assert.ok(result.failed >= 1);
    const failedRow = await one<RowDataPacket>(
      control(),
      "SELECT * FROM report_outbox WHERE status = 'failed' ORDER BY rendered_at DESC LIMIT 1",
    );
    assert.equal(failedRow?.['report_key'], 'gone_away');
    assert.match(String(failedRow?.['error']), /no such report/);
  });

  it('the outbox says, for every row, that it was not delivered', async () => {
    const res = await call<{ data: Record<string, unknown>[] }>(server, 'GET', '/reports/outbox', {
      token: owner.token,
    });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.length >= 3);
    for (const row of res.body.data) assert.equal(row['delivered_at'], null);
  });
});
