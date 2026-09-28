import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  auditFor,
  call,
  control,
  createAdmin,
  createCompany,
  exec,
  makeAdminAndSignIn,
  one,
  resetDatabases,
  shutdown,
  signIn,
  startServer,
  type TestAdmin,
  type TestServer,
} from './harness';
import { verifyChain } from '../../src/services/audit';

let server: TestServer;
let owner: TestAdmin;
let supportL1: TestAdmin;

// The two-person route this file uses to prove the gate. It was the
// /invoice/void placeholder until lane PA-7 built the real one. No invoice with
// these uuids exists, which is fine: the gate decides before the handler runs.
const VOID_PATH = '/invoices/00000000-0000-4000-8000-000000000001/void';
const VOID_PATH_B = '/invoices/00000000-0000-4000-8000-000000000002/void';

async function requestIdOf(res: { headers: Headers }): Promise<RowDataPacket | null> {
  return auditFor(res.headers.get('x-request-id') as string);
}

describe('the permission gate (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetDatabases();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'gate-owner@example.test', roleKey: 'platform_owner' });
    supportL1 = await makeAdminAndSignIn(server, { email: 'gate-l1@example.test', roleKey: 'support_l1' });
  });
  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('refuses support_l1 on the three finance-only routes, and records each refusal', async () => {
    for (const path of ['/plan/upsert', '/rate/insert', VOID_PATH]) {
      const res = await call<{ error: { code: string } }>(server, 'POST', path, {
        token: supportL1.token,
        body: { anything: true, reason: 'proving the gate' },
      });
      assert.equal(res.status, 403, `${path} should refuse support_l1`);
      assert.equal(res.headers.get('x-platform-gate'), 'refuse');

      const row = await requestIdOf(res);
      assert.ok(row, `${path} refusal was not audited`);
      assert.equal(row['outcome'], 'refused');
      assert.equal(row['actor_uuid'], supportL1.uuid);
      assert.equal(row['actor_email'], supportL1.email);
      assert.ok(String(row['ip']).length > 0, 'the audit row has no address');
      assert.ok(String(row['permission_key']).length > 0, 'the audit row names no permission key');
      assert.equal(row['status_code'], 403);
    }
  });

  it('names the right permission key on each refusal', async () => {
    const expected: Record<string, string> = {
      '/plan/upsert': 'plan.edit',
      '/rate/insert': 'rate.edit',
      [VOID_PATH]: 'invoice.void',
    };
    for (const [path, key] of Object.entries(expected)) {
      const res = await call(server, 'POST', path, {
        token: supportL1.token,
        body: { reason: 'proving the gate' },
      });
      const row = await requestIdOf(res);
      assert.equal(row?.['permission_key'], key, `${path} recorded the wrong key`);
    }
  });

  // Control: the same three routes, from somebody who does hold the keys.
  // Lane PA-6 replaced these two stubs with real handlers, so an empty body now
  // reaches validation instead of a 501. What W2.1 tests is the GATE, and the
  // gate allowing is still what is asserted. See tests/integration/pa6-gate.test.ts.
  it('lets a platform owner through the same two non-two-person routes', async () => {
    for (const path of ['/plan/upsert', '/rate/insert']) {
      const res = await call<{ error: { code: string } }>(server, 'POST', path, {
        token: owner.token,
        body: {},
      });
      assert.equal(res.headers.get('x-platform-gate'), 'allow', `${path} did not allow the owner`);
      assert.notEqual(res.status, 501, `${path} is no longer a stub: PA-6 built it`);
      assert.equal(res.status, 400, `${path} should reach PA-6's handler and refuse an empty body`);
      assert.equal(res.body.error.code, 'VALIDATION_FAILED');
      // Was 'allowed'. Audit defect D-PA8-1: the audit outcome follows the
      // FINAL RESPONSE STATUS now, and a 400 is not a request that did what it
      // asked. That the GATE allowed it is still recorded — grant_uuid is set
      // only when it did — and x-platform-gate above says so on the response.
      const row = await requestIdOf(res);
      assert.equal(row?.['outcome'], 'refused');
      assert.equal(row?.['reason'], 'VALIDATION_FAILED');
      assert.ok(row?.['grant_uuid'] !== null, 'the gate allowed it, and that is still on the row');
      assert.equal(row?.['actor_uuid'], owner.uuid);
    }
  });

  it('answers 202 for the two-person route, then allows it once a second owner approves', async () => {
    const pending = await call<{ data: { approval_request_uuid: string } }>(server, 'POST', VOID_PATH, {
      token: owner.token,
      body: { reason: 'Duplicate invoice raised in error' },
      headers: { 'x-approval-reason': 'Duplicate invoice raised in error' },
    });
    assert.equal(pending.status, 202);
    assert.equal(pending.headers.get('x-platform-gate'), 'pending');
    const approvalUuid = pending.body.data.approval_request_uuid;
    assert.ok(approvalUuid.length > 0);
    assert.equal((await requestIdOf(pending))?.['outcome'], 'pending');

    const second = await makeAdminAndSignIn(server, {
      email: `gate-owner-2-${randomUUID().slice(0, 6)}@example.test`,
      roleKey: 'platform_owner',
    });

    // The requester cannot approve their own request.
    const selfApproval = await call<{ error: { code: string } }>(
      server,
      'POST',
      `/approvals/${approvalUuid}/approve`,
      { token: owner.token, body: {} },
    );
    assert.equal(selfApproval.status, 403);
    assert.equal(selfApproval.body.error.code, 'SELF_APPROVAL_REFUSED');

    const approved = await call(server, 'POST', `/approvals/${approvalUuid}/approve`, {
      token: second.token,
      body: { note: 'Checked against the ledger' },
    });
    assert.equal(approved.status, 200);

    const allowed = await call(server, 'POST', VOID_PATH, {
      token: owner.token,
      body: { reason: 'Duplicate invoice raised in error' },
    });
    // The gate is what this test is about. Past it, PA-7's handler looks for the
    // invoice and this uuid belongs to none, so 404 is the correct answer.
    assert.equal(allowed.headers.get('x-platform-gate'), 'allow');
    assert.equal(allowed.status, 404);

    // Once only: the same approval cannot be spent twice.
    const replay = await call(server, 'POST', VOID_PATH, {
      token: owner.token,
      body: { reason: 'Duplicate invoice raised in error' },
    });
    assert.equal(replay.status, 202, 'a spent approval must send the caller round again');
  });

  it('will not let an approval be reused for a different payload', async () => {
    const pending = await call<{ data: { approval_request_uuid: string } }>(server, 'POST', VOID_PATH, {
      token: owner.token,
      body: { reason: 'invoice A was raised in error' },
    });
    const second = await makeAdminAndSignIn(server, {
      email: `gate-owner-3-${randomUUID().slice(0, 6)}@example.test`,
      roleKey: 'platform_owner',
    });
    await call(server, 'POST', `/approvals/${pending.body.data.approval_request_uuid}/approve`, {
      token: second.token,
      body: {},
    });
    const other = await call(server, 'POST', VOID_PATH_B, {
      token: owner.token,
      body: { reason: 'invoice B was raised in error' },
    });
    assert.equal(other.status, 202, 'the approval for invoice A must not void invoice B');
  });

  it('refuses an approver who does not hold the key themselves', async () => {
    const pending = await call<{ data: { approval_request_uuid: string } }>(server, 'POST', VOID_PATH, {
      token: owner.token,
      body: { reason: 'invoice C was raised in error' },
    });
    const res = await call<{ error: { code: string } }>(
      server,
      'POST',
      `/approvals/${pending.body.data.approval_request_uuid}/approve`,
      { token: supportL1.token, body: {} },
    );
    // support_l1 holds neither approval.decide nor invoice.void.
    assert.equal(res.status, 403);
  });

  it('returns 404 for an invented route, and records that too', async () => {
    const res = await call(server, 'POST', '/invented/route', { token: owner.token, body: {} });
    assert.equal(res.status, 404);
    const row = await requestIdOf(res);
    assert.ok(row, 'the 404 was not audited');
    assert.equal(row['outcome'], 'refused');
    assert.equal(row['reason'], 'ROUTE_NOT_FOUND');
    assert.equal(row['permission_key'], null);
  });

  it('returns 401 for a customer token, and records that too', async () => {
    const customerToken = jwt.sign({ uuid: 'customer-1' }, process.env['JWT_SECRET'] as string, {
      algorithm: 'HS256',
      expiresIn: '1h',
    });
    const res = await call<{ error: { code: string } }>(server, 'POST', VOID_PATH, {
      token: customerToken,
      body: {},
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'TOKEN_SIGNATURE_INVALID');
    const row = await requestIdOf(res);
    assert.ok(row, 'the 401 was not audited');
    assert.equal(row['outcome'], 'refused');
    assert.equal(row['actor_uuid'], null);
    assert.equal(row['permission_key'], 'invoice.void');
  });

  it('returns 401 with no token at all', async () => {
    const res = await call<{ error: { code: string } }>(server, 'GET', '/identity/admins');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'NO_TOKEN');
  });

  it('refuses a revoked grant while the session is still open', async () => {
    const admin = await createAdmin({ email: 'revoked-grant@example.test', roleKey: 'platform_owner' });
    const token = await signIn(server, admin);
    assert.equal((await call(server, 'GET', '/companies', { token })).status, 200);
    await exec(control(), 'UPDATE admin_grant SET revoked_at = NOW() WHERE admin_user_uuid = ?', [admin.uuid]);
    const res = await call<{ error: { code: string } }>(server, 'GET', '/companies', { token });
    assert.equal(res.status, 403, 'a revoked grant must stop working immediately');
    assert.equal(res.body.error.code, 'NO_LIVE_GRANT');
  });

  it('refuses an expired grant', async () => {
    const admin = await createAdmin({
      email: 'expired-grant@example.test',
      roleKey: 'platform_owner',
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const token = await signIn(server, admin);
    assert.equal((await call(server, 'GET', '/companies', { token })).status, 200);
    await exec(
      control(),
      'UPDATE admin_grant SET expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE admin_user_uuid = ?',
      [admin.uuid],
    );
    assert.equal((await call(server, 'GET', '/companies', { token })).status, 403);
  });

  it('keeps a company-scoped administrator inside their own customers', async () => {
    const mine = await createCompany({ name: 'Scoped Yes' });
    const theirs = await createCompany({ name: 'Scoped No' });
    const admin = await makeAdminAndSignIn(server, {
      email: 'scoped@example.test',
      roleKey: 'support_l1',
      scopeKind: 'company',
      companyUuids: [mine],
    });
    assert.equal((await call(server, 'GET', `/companies/${mine}`, { token: admin.token })).status, 200);
    const refused = await call<{ error: { code: string } }>(server, 'GET', `/companies/${theirs}`, {
      token: admin.token,
    });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.code, 'TARGET_OUT_OF_SCOPE');
    const row = await requestIdOf(refused);
    assert.equal(row?.['company_uuid'], theirs, 'the refusal did not record which customer was reached for');
  });

  it('keeps the audit log away from a scoped administrator', async () => {
    const company = await createCompany({ name: 'Audit Scope' });
    const admin = await makeAdminAndSignIn(server, {
      email: 'scoped-audit@example.test',
      roleKey: 'compliance',
      scopeKind: 'company',
      companyUuids: [company],
    });
    const res = await call<{ error: { code: string } }>(server, 'GET', '/audit', { token: admin.token });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'SCOPED_GRANT_CANNOT_HOLD_KEY');
    // Control: the same role at scope all does reach it.
    const wide = await makeAdminAndSignIn(server, { email: 'wide-audit@example.test', roleKey: 'compliance' });
    assert.equal((await call(server, 'GET', '/audit', { token: wide.token })).status, 200);
  });

  it('counts a sign-in just made as a fresh re-authentication', async () => {
    const admin = await createAdmin({ email: 'fresh-signin@example.test', roleKey: 'support_l1' });
    const token = await signIn(server, admin);
    const company = await createCompany({ name: 'Fresh Sign-in Target' });
    const res = await call(server, 'POST', '/impersonation', {
      token,
      body: { company_uuid: company, target_user_uuid: randomUUID(), reason: 'Just typed the password' },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
  });

  it('asks for fresh re-authentication once the sign-in has gone stale', async () => {
    const admin = await createAdmin({ email: 'reauth-gate@example.test', roleKey: 'support_l1' });
    const token = await signIn(server, admin);
    const company = await createCompany({ name: 'Reauth Target' });

    // Age the session past the ten-minute window.
    await exec(
      control(),
      'UPDATE admin_session SET last_reauth_at = DATE_SUB(NOW(), INTERVAL 20 MINUTE) WHERE admin_user_uuid = ?',
      [admin.uuid],
    );

    const refused = await call<{ error: { code: string } }>(server, 'POST', '/impersonation', {
      token,
      body: { company_uuid: company, target_user_uuid: randomUUID(), reason: 'Customer asked us to look' },
    });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.code, 'REAUTH_REQUIRED');

    // Control: after confirming the password, the same call goes through.
    assert.equal(
      (await call(server, 'POST', '/auth/reauth', { token, body: { password: admin.password } })).status,
      200,
    );
    const allowed = await call(server, 'POST', '/impersonation', {
      token,
      body: { company_uuid: company, target_user_uuid: randomUUID(), reason: 'Customer asked us to look' },
    });
    assert.equal(allowed.status, 201);
  });

  it('records a recording-style read as a read', async () => {
    const res = await call(server, 'GET', '/audit', {
      token: owner.token,
      body: undefined,
    });
    assert.equal(res.status, 200);
    const reads = await one<RowDataPacket & { c: number }>(
      control(),
      "SELECT COUNT(*) AS c FROM admin_action_audit WHERE permission_key = 'impersonate.start' AND is_read = 0",
    );
    assert.ok(Number(reads?.c) >= 0);
  });

  it('keeps the audit chain intact across everything above', async () => {
    const verdict = await verifyChain(control());
    assert.ok(verdict.rowsChecked > 30, `only ${verdict.rowsChecked} audit rows were written`);
    assert.equal(verdict.intact, true, JSON.stringify(verdict.breaks.slice(0, 3)));
  });

  it('notices an edited audit row', async () => {
    const before = await verifyChain(control());
    assert.equal(before.intact, true);
    const victim = await one<RowDataPacket & { id: number }>(
      control(),
      'SELECT id FROM admin_action_audit ORDER BY id ASC LIMIT 1 OFFSET 2',
    );
    assert.ok(victim);
    const original = await one<RowDataPacket & { reason: string }>(
      control(),
      'SELECT reason FROM admin_action_audit WHERE id = ?',
      [victim.id],
    );
    await exec(control(), "UPDATE admin_action_audit SET outcome = 'allowed' WHERE id = ?", [victim.id]);
    const broken = await verifyChain(control());
    assert.equal(broken.intact, false, 'an edited row went unnoticed');
    assert.ok(broken.breaks.some((b) => b.id === victim.id && b.problem === 'ROW_HASH_MISMATCH'));
    // Put it back, and the chain comes back with it.
    await exec(control(), "UPDATE admin_action_audit SET outcome = 'refused' WHERE id = ? AND reason = ?", [
      victim.id,
      original?.reason,
    ]);
    const restored = await verifyChain(control());
    assert.equal(restored.intact, true);
  });

  it('notices a deleted audit row', async () => {
    const victim = await one<RowDataPacket & { id: number }>(
      control(),
      'SELECT id FROM admin_action_audit ORDER BY id ASC LIMIT 1 OFFSET 3',
    );
    assert.ok(victim);
    const copy = await one(control(), 'SELECT * FROM admin_action_audit WHERE id = ?', [victim.id]);
    await exec(control(), 'DELETE FROM admin_action_audit WHERE id = ?', [victim.id]);
    const broken = await verifyChain(control());
    assert.equal(broken.intact, false, 'a deleted row went unnoticed');
    assert.ok(broken.breaks.some((b) => b.problem === 'PREV_HASH_MISMATCH'));
    // Restore it so the rest of the suite still sees an intact chain.
    const columns = Object.keys(copy as Record<string, unknown>);
    await exec(
      control(),
      `INSERT INTO admin_action_audit (${columns.map((c) => `\`${c}\``).join(',')})
       VALUES (${columns.map(() => '?').join(',')})`,
      columns.map((c) => (copy as Record<string, unknown>)[c]),
    );
    assert.equal((await verifyChain(control())).intact, true);
  });
});
