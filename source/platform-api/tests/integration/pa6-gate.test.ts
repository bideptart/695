// The two PA-1 placeholders this lane replaced, and the gate still in front of them.
// HOST: 134.119.214.215 (215), container pa-test-int on 127.0.0.1:33620.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app';
import { MODULES } from '../../src/modules';
import {
  auditFor,
  call,
  makeAdminAndSignIn,
  resetWithPa6Fixtures,
  seedPlan,
  seedRateCard,
  shutdown,
  startServer,
  type ApiResponse,
  type TestAdmin,
  type TestServer,
} from './pa6-harness';

let server: TestServer;
let owner: TestAdmin;
let supportL1: TestAdmin;
let planUuid: string;
let cardUuid: string;

async function auditOf(res: ApiResponse<unknown>): Promise<Record<string, unknown> | null> {
  const requestId = res.headers.get('x-request-id');
  assert.ok(requestId, 'every response carries a request id');
  return (await auditFor(requestId)) as Record<string, unknown> | null;
}

describe('the replaced placeholders (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetWithPa6Fixtures();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa6-gate@example.test', roleKey: 'platform_owner' });
    supportL1 = await makeAdminAndSignIn(server, { email: 'pa6-gate-l1@example.test', roleKey: 'support_l1' });
    cardUuid = await seedRateCard({
      name: 'Call',
      service: 'CALL',
      rates: [{ dialprefix: '44', rate: '0.5670' }],
    });
    planUuid = await seedPlan({ name: 'Gate Plan', monthlyPrice: 10 });
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('no route in this lane returns 501 any more', () => {
    const { routes } = createApp(MODULES);
    const mine = routes.filter(
      (r) =>
        r.fullPath.startsWith('/rates') ||
        r.fullPath.startsWith('/pricebook') ||
        r.fullPath.startsWith('/cost') ||
        r.fullPath.startsWith('/margin') ||
        r.fullPath.startsWith('/plans') ||
        r.fullPath.startsWith('/subscriptions') ||
        r.fullPath === '/plan/upsert' ||
        r.fullPath === '/rate/insert',
    );
    assert.ok(mine.length >= 30, `expected this lane's routes, found ${String(mine.length)}`);
    for (const route of mine) {
      assert.ok(route.permission !== null, `${route.fullPath} declares no permission key`);
      assert.equal(route.isPublic, false);
      assert.equal(route.isSelfService, false);
    }
  });

  it('/rate/insert is real behaviour now, behind the same key', async () => {
    const refused = await call<{ error: { code: string } }>(server, 'POST', '/rate/insert', {
      token: supportL1.token,
      body: { version_uuid: '00000000-0000-4000-8000-000000000000', dialprefix: '1', rate: '0.01' },
    });
    assert.equal(refused.status, 403);
    assert.equal(refused.headers.get('x-platform-gate'), 'refuse');
    const row = await auditOf(refused);
    assert.equal(row?.['permission_key'], 'rate.edit');
    assert.equal(row?.['outcome'], 'refused');

    const draft = await call<{ data: { uuid: string } }>(server, 'POST', `/rates/cards/${cardUuid}/versions`, {
      token: owner.token,
      body: {},
    });
    assert.equal(draft.status, 201);

    const inserted = await call<{ data: { dialprefix: string; rate_micros: number; outcome: string } }>(
      server,
      'POST',
      '/rate/insert',
      {
        token: owner.token,
        body: { version_uuid: draft.body.data.uuid, dialprefix: '33', rate: '0.0450', destination: 'France' },
      },
    );
    assert.equal(inserted.status, 201, 'the stub used to answer 501 here');
    assert.equal(inserted.body.data.rate_micros, 45_000);
    assert.equal(inserted.body.data.outcome, 'inserted');
    assert.equal((await auditOf(inserted))?.['outcome'], 'allowed');

    // Sending it again amends rather than duplicating.
    const again = await call<{ data: { outcome: string } }>(server, 'POST', '/rate/insert', {
      token: owner.token,
      body: { version_uuid: draft.body.data.uuid, dialprefix: '33', rate: '0.0500' },
    });
    assert.equal(again.status, 200);
    assert.equal(again.body.data.outcome, 'updated');
  });

  it('/plan/upsert is real behaviour now, behind the same key', async () => {
    const refused = await call<{ error: { code: string } }>(server, 'POST', '/plan/upsert', {
      token: supportL1.token,
      body: { plan_uuid: planUuid },
    });
    assert.equal(refused.status, 403);
    assert.equal((await auditOf(refused))?.['permission_key'], 'plan.edit');

    const created = await call<{ data: { uuid: string; version_no: number; status: string; price: string } }>(
      server,
      'POST',
      '/plan/upsert',
      { token: owner.token, body: { plan_uuid: planUuid, name: 'From upsert', price: '11.00' } },
    );
    assert.equal(created.status, 201, 'the stub used to answer 501 here');
    assert.equal(created.body.data.version_no, 1);
    assert.equal(created.body.data.status, 'draft');
    assert.equal(created.body.data.price, '11.00');

    const amended = await call<{ data: { entitlements: { code: string; value_numeric: number | null }[] } }>(
      server,
      'POST',
      '/plan/upsert',
      {
        token: owner.token,
        body: {
          plan_uuid: planUuid,
          version_uuid: created.body.data.uuid,
          entitlements: [{ code: 'free_calls', kind: 'allowance', value_numeric: 500, unit: 'minute' }],
        },
      },
    );
    assert.equal(amended.status, 200);
    assert.equal(amended.body.data.entitlements[0]?.code, 'free_calls');
    assert.equal(amended.body.data.entitlements[0]?.value_numeric, 500);
  });

  it('an empty body reaches the real handler and is refused by validation, not by the gate', async () => {
    for (const path of ['/plan/upsert', '/rate/insert']) {
      const res = await call<{ error: { code: string } }>(server, 'POST', path, {
        token: owner.token,
        body: {},
      });
      assert.equal(res.headers.get('x-platform-gate'), 'allow', `${path} should let the owner through`);
      assert.equal(res.status, 400, `${path} should be a validation refusal, not a 501 stub`);
      assert.equal(res.body.error.code, 'VALIDATION_FAILED');
      // Was 'allowed'. Audit defect D-PA8-1: the outcome follows the response
      // status, and grant_uuid still records that the gate let them through.
      const audited = await auditOf(res);
      assert.equal(audited?.['outcome'], 'refused', 'a 400 is not a request that did what it asked');
      assert.equal(audited?.['reason'], 'VALIDATION_FAILED');
      assert.ok(audited?.['grant_uuid'] !== null, 'the gate allowed it; that is still recorded');
    }
  });

  // Was: "/invoice/void is still lane PA-7's stub". PA-7 built the real route,
  // so the stub path is gone and the two-person gate is proved on the real one.
  it('the /invoice/void stub is gone and the real void route carries the same two-person key', async () => {
    const gone = await call(server, 'POST', '/invoice/void', {
      token: owner.token,
      body: { invoice_uuid: 'pa6-check' },
    });
    assert.equal(gone.status, 404, 'the placeholder path no longer exists');

    const voidPath = '/invoices/00000000-0000-4000-8000-0000000006a1/void';
    const pending = await call<{ data: { approval_request_uuid: string } }>(server, 'POST', voidPath, {
      token: owner.token,
      body: { reason: 'Checking the two-person path on the real route' },
      headers: { 'x-approval-reason': 'Checking the two-person path on the real route' },
    });
    assert.equal(pending.status, 202, 'invoice.void is still two-person');
    assert.equal(pending.headers.get('x-platform-gate'), 'pending');
    assert.equal((await auditOf(pending))?.['permission_key'], 'invoice.void');

    const second = await makeAdminAndSignIn(server, {
      email: 'pa6-gate-3@example.test',
      roleKey: 'platform_owner',
    });
    await call(server, 'POST', `/approvals/${pending.body.data.approval_request_uuid}/approve`, {
      token: second.token,
      body: {},
    });
    const allowed = await call(server, 'POST', voidPath, {
      token: owner.token,
      body: { reason: 'Checking the two-person path on the real route' },
    });
    assert.equal(allowed.headers.get('x-platform-gate'), 'allow', 'the approval let it through');
    assert.equal(allowed.status, 404, 'the gate allowed it; no such invoice exists');
    // Was 'allowed'. The invoice does not exist, so nothing happened (D-PA8-1).
    const allowedRow = await auditOf(allowed);
    assert.equal(allowedRow?.['outcome'], 'refused');
    assert.ok(allowedRow?.['grant_uuid'] !== null, 'the gate allowed it; that is still recorded');
  });

  it('every mutating route in this lane writes what changed into the audit row', async () => {
    // Its own plan: the earlier /plan/upsert test left a draft open on the first one.
    const auditedPlan = await seedPlan({ name: 'Audited Plan', monthlyPrice: 9 });
    const draft = await call<{ data: { uuid: string } }>(server, 'POST', `/plans/${auditedPlan}/versions`, {
      token: owner.token,
      body: { name: 'Audited', price: '9.00' },
    });
    assert.equal(draft.status, 201);
    const row = await auditOf(draft);
    assert.ok(row);
    assert.equal(row['outcome'], 'allowed');
    const raw = row['changes'];
    const changes = JSON.parse(typeof raw === 'string' ? raw : '{}') as Record<string, unknown>;
    assert.equal(changes['created_plan_version'], draft.body.data.uuid);
    assert.equal(changes['version_no'], 1);
  });

  it('a read in this lane is audited too', async () => {
    const read = await call(server, 'GET', '/rates/cards', { token: owner.token });
    assert.equal(read.status, 200);
    const row = await auditOf(read);
    assert.equal(row?.['permission_key'], 'rate.view');
    assert.equal(row?.['outcome'], 'allowed');
  });
});
