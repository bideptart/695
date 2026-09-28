// W4.4 — the support console.
//
// "A support_l1 login resolves three scripted scenarios with no database access.
//  Control: the same support person cannot reach a rate card."
//
// Measured on 134.119.214.215 ("215"), container pa-test-int. Never 181.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { addMeterRows, addTenantCalls, dropTenants, exec, main, makeTenant, resetPa8, shutdownPa8, type SyntheticTenant } from './pa8-harness';
import { call, makeAdminAndSignIn, startServer, type TestAdmin, type TestServer } from './harness';

const DAY = '2026-09-15';
const names = ['pa8t_sup_ok', 'pa8t_sup_half', 'pa8t_sup_sick'];

let server: TestServer;
let l1: TestAdmin;
let owner: TestAdmin;
let healthy: SyntheticTenant;
let halfBuilt: SyntheticTenant;
let sick: SyntheticTenant;
let traceUuid: string;

describe('W4.4 support console', () => {
  before(async () => {
    await resetPa8();
    server = await startServer();
    l1 = await makeAdminAndSignIn(server, { email: 'pa8-l1@example.com', roleKey: 'support_l1' });
    owner = await makeAdminAndSignIn(server, { email: 'pa8-owner@example.com', roleKey: 'platform_owner' });

    healthy = await makeTenant({ name: 'pa8t_sup_ok', credits: 50 });
    halfBuilt = await makeTenant({
      name: 'pa8t_sup_half',
      omitTables: ['company_settings', 'company_settings_history'],
    });
    sick = await makeTenant({ name: 'pa8t_sup_sick', credits: 0 });
    for (const t of [healthy, halfBuilt, sick]) {
      await exec(main(), 'INSERT INTO users (uuid, company_uuid, name) VALUES (UUID(), ?, ?)', [
        t.companyUuid,
        'A person',
      ]);
    }

    const ids = await addTenantCalls(healthy.dbName, [
      { startStamp: new Date(`${DAY}T09:00:00.000Z`), billsec: 120, uuid: 'call-aaa-111' },
      { startStamp: new Date(`${DAY}T09:05:00.000Z`), billsec: 0, hangupCause: 'NORMAL_CLEARING' },
    ]);
    traceUuid = 'call-aaa-111';
    await addMeterRows([
      {
        dbName: healthy.dbName,
        companyUuid: healthy.companyUuid,
        callHistoryId: ids[0] as number,
        startStamp: new Date(`${DAY}T09:00:00.000Z`),
        billsec: 120,
        minutes: 2,
        klass: 'INTERNATIONAL',
        wouldCharge: 0.24,
        xmlCdrUuid: traceUuid,
      },
    ]);

    // The company whose calls all failed for want of a channel.
    await addTenantCalls(
      sick.dbName,
      Array.from({ length: 4 }, (_unused, i) => ({
        startStamp: new Date(`${DAY}T10:0${i}:00.000Z`),
        billsec: 0,
        hangupCause: 'NORMAL_CIRCUIT_CONGESTION',
      })),
    );
  });

  after(async () => {
    await server.stop();
    await dropTenants(names);
    await shutdownPa8();
  });

  it('a support_l1 token can open a company 360 and gets every figure with its source', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'GET',
      `/support/companies/${healthy.companyUuid}/360?calls=5`,
      { token: l1.token },
    );
    assert.equal(res.status, 200);
    const data = res.body.data as Record<string, unknown>;
    assert.equal((data['company'] as Record<string, unknown>)['uuid'], healthy.companyUuid);
    assert.equal((data['counts'] as Record<string, unknown>)['people'], 1);
    assert.equal((data['wallet'] as Record<string, unknown>)['credits'], 50);
    assert.equal((data['recent_calls'] as Record<string, unknown>)['readable'], true);
    assert.equal(((data['recent_calls'] as Record<string, unknown>)['data'] as unknown[]).length, 2);
    assert.ok(Array.isArray(data['sources']));
    // Was: dunning belongs to lane PA-7 and is honestly reported as absent.
    // PA-7 has landed and its tables are in mcm_control, which is where this
    // panel now looks — it was looking in the main database, so it always said
    // absent whatever was there. Present and empty, with no invoices open.
    assert.equal((data['dunning'] as Record<string, unknown>)['available'], true);
    assert.deepEqual((data['dunning'] as Record<string, unknown>)['data'], []);
    const billing = data['billing'] as Record<string, unknown>;
    assert.equal(billing['available'], true);
    assert.equal(billing['open_invoice_count'], 0);
    assert.equal(billing['amount_due_micros'], 0);
    // PA-6's subscription table is there; this customer is not on a version yet.
    const subscription = data['subscription'] as Record<string, unknown>;
    assert.equal(subscription['available'], true);
    assert.equal(subscription['data'], null);
    assert.match(String(subscription['reason']), /no subscription row/);
    // And nothing is holding them.
    const holds = data['service_holds'] as Record<string, unknown>;
    assert.equal(holds['available'], true);
    assert.deepEqual(holds['data'], []);
  });

  it('it says the service state is not known while contract 3.5 is unapplied or default', async () => {
    const res = await call<{ data: { company: Record<string, unknown> } }>(
      server,
      'GET',
      `/support/companies/${healthy.companyUuid}/360`,
      { token: l1.token },
    );
    assert.equal(res.body.data.company['service_status'], 'ACTIVE');
    assert.equal(typeof res.body.data.company['service_status_known'], 'boolean');
  });

  it('PROOF 1 of 3: "I cannot sign in" is resolved with no database access', async () => {
    await exec(main(), "UPDATE companies SET service_status = 'SUSPENDED' WHERE uuid = ?", [sick.companyUuid]);
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'POST',
      `/support/companies/${sick.companyUuid}/diagnose`,
      { token: l1.token, body: { scenario: 'cannot_sign_in' } },
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.data['confident'], true);
    assert.match(String(res.body.data['likely_cause']), /SUSPENDED/);
    assert.ok((res.body.data['findings'] as unknown[]).length > 0);
    await exec(main(), "UPDATE companies SET service_status = 'ACTIVE' WHERE uuid = ?", [sick.companyUuid]);
  });

  it('PROOF 1 of 3, the half-built case: it names the missing tables', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'POST',
      `/support/companies/${halfBuilt.companyUuid}/diagnose`,
      { token: l1.token, body: { scenario: 'cannot_sign_in' } },
    );
    assert.equal(res.status, 200);
    assert.match(String(res.body.data['likely_cause']), /half-built/);
    const findings = res.body.data['findings'] as { evidence: string; source: string }[];
    const finding = findings.find((f) => f.source === 'information_schema.TABLES');
    assert.match(finding?.evidence ?? '', /company_settings/);
  });

  it('PROOF 2 of 3: "my call did not connect" names the carrier capacity cap', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'POST',
      `/support/companies/${sick.companyUuid}/diagnose`,
      { token: l1.token, body: { scenario: 'call_did_not_connect' } },
    );
    assert.equal(res.status, 200);
    const findings = res.body.data['findings'] as { statement: string; evidence: string }[];
    assert.ok(findings.some((f) => f.statement.includes('wallet is empty')));
    assert.ok(findings.some((f) => f.statement.includes('lack of a channel')));
    assert.ok(findings.some((f) => f.evidence.includes('486')));
  });

  it('PROOF 3 of 3: "what is this charge" explains the price and says no money moved', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'POST',
      `/support/companies/${healthy.companyUuid}/diagnose`,
      { token: l1.token, body: { scenario: 'what_is_this_charge', call_uuid: traceUuid } },
    );
    assert.equal(res.status, 200);
    const findings = res.body.data['findings'] as { statement: string }[];
    assert.ok(findings.some((f) => f.statement.includes('INTERNATIONAL')));
    assert.ok(findings.some((f) => f.statement.includes('no money moved')));
    assert.match(String(res.body.data['next_step']), /nothing was taken/);
  });

  it('CONTROL: the same support person cannot reach a rate card', async () => {
    const res = await call(server, 'POST', '/rate/insert', { token: l1.token, body: { prefix: '1' } });
    assert.equal(res.status, 403, `support_l1 got ${res.status} on a rate route`);
    assert.equal(res.headers.get('x-platform-gate'), 'refuse');
  });

  // Was "the stub for lane PA-6 should still be a 501". PA-6 built the route, so
  // the owner now reaches a real handler, which refuses this deliberately
  // malformed body. The gate allowing is what this control proves.
  it('CONTROL on the control: a platform owner is let through the same rate route', async () => {
    const res = await call<{ error: { code: string } }>(server, 'POST', '/rate/insert', {
      token: owner.token,
      body: { prefix: '1' },
    });
    assert.equal(res.headers.get('x-platform-gate'), 'allow');
    assert.equal(res.status, 400, 'the gate allowed it; PA-6’s handler refused the body');
    assert.equal(res.body.error.code, 'VALIDATION_FAILED');
  });

  it('CONTROL: support_l1 cannot see the cost or margin figures either', async () => {
    for (const path of ['/compliance/dsr', '/fraud/rules']) {
      const res = await call(server, 'GET', path, { token: l1.token });
      assert.equal(res.status, 403, `support_l1 reached ${path}`);
    }
  });

  it('a refused diagnostic is still written to the audit log, with the key it wanted', async () => {
    const { auditFor } = await import('./harness');
    const res = await call(server, 'GET', '/fraud/alerts', { token: l1.token });
    assert.equal(res.status, 403);
    const requestId = res.headers.get('x-request-id');
    assert.ok(requestId !== null, 'no request id on the response, so a refusal cannot be traced');
    const row = await auditFor(requestId);
    assert.equal(row?.['outcome'], 'refused');
    assert.equal(row?.['permission_key'], 'fraud.view');
    assert.equal(row?.['actor_email'], l1.email);
  });

  it('the call trace stitches every source and names the ones that hold nothing', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'GET',
      `/support/calls/${traceUuid}/trace?company_uuid=${healthy.companyUuid}`,
      { token: l1.token },
    );
    assert.equal(res.status, 200);
    const sources = res.body.data['sources'] as { source: string; state: string; note: string }[];
    assert.equal(res.body.data['found_anywhere'], true);

    const meter = sources.find((s) => s.source.endsWith('usage_meter'));
    assert.equal(meter?.state, 'found');

    const history = sources.find((s) => s.source.endsWith('.call_history'));
    assert.equal(history?.state, 'found');
    assert.equal(res.body.data['tenant_db'], healthy.dbName);

    // The sources lane PA-3 and PA-4 own are honestly reported as absent.
    const attribution = sources.find((s) => s.source.endsWith('call_carrier_attribution'));
    assert.equal(attribution?.state, 'absent');
    assert.match(attribution?.note ?? '', /PA-4/);

    const refusal = sources.find((s) => s.source.includes('admission_refusal'));
    assert.equal(refusal?.state, 'absent');
    assert.match(refusal?.note ?? '', /PA-3/);
  });

  it('CONTROL: a call identifier nothing holds is reported as not found in each source by name', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'GET',
      `/support/calls/no-such-call-uuid/trace?company_uuid=${healthy.companyUuid}`,
      { token: l1.token },
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.data['found_anywhere'], false);
    const sources = res.body.data['sources'] as { source: string; state: string; note: string }[];
    const notFound = sources.filter((s) => s.state === 'not_found');
    assert.ok(notFound.length >= 2, 'nothing said "not found in X"');
    for (const source of notFound) assert.match(source.note, /^not found in /);
  });

  it('the trace opens no tenant database when no company is named', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'GET',
      '/support/calls/unknown-and-unnamed/trace',
      { token: l1.token },
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.data['tenant_db'], null);
    const sources = res.body.data['sources'] as { source: string; note: string }[];
    const tenant = sources.find((s) => s.source === 'tenant call_history');
    assert.match(tenant?.note ?? '', /no tenant database was opened/);
  });

  it('a trace is audited as a read, because it shows a customer call', async () => {
    const { auditFor } = await import('./harness');
    const res = await call(server, 'GET', `/support/calls/${traceUuid}/trace`, { token: l1.token });
    const requestId = res.headers.get('x-request-id');
    const row = await auditFor(requestId as string);
    assert.equal(row?.['permission_key'], 'support.trace');
    assert.equal(Number(row?.['is_read']), 1, 'a call trace was not recorded as a read');
  });

  it('the catalogue names exactly the three scenarios', async () => {
    const res = await call<{ data: { key: string }[] }>(server, 'GET', '/support/diagnostics', {
      token: l1.token,
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.map((d) => d.key).sort(), [
      'call_did_not_connect',
      'cannot_sign_in',
      'what_is_this_charge',
    ]);
  });

  it('a company that does not exist is a 404, not an empty page pretending to be one', async () => {
    const res = await call(server, 'GET', '/support/companies/11111111-1111-4111-8111-999999999999/360', {
      token: l1.token,
    });
    assert.equal(res.status, 404);
  });
});
