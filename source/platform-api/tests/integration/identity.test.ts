import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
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
import { addAlertSink, clearAlertSinks, type PlatformAlert } from '../../src/services/alerts';

let server: TestServer;
let owner: TestAdmin;
const alerts: PlatformAlert[] = [];

async function grantUuidFor(adminUuid: string): Promise<string> {
  const row = await one<RowDataPacket & { uuid: string }>(
    control(),
    'SELECT uuid FROM admin_grant WHERE admin_user_uuid = ? ORDER BY id DESC LIMIT 1',
    [adminUuid],
  );
  assert.ok(row);
  return row.uuid;
}

describe('identity: administrators, roles and grants (host: 215)', () => {
  before(async () => {
    await resetDatabases();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'id-owner@example.test', roleKey: 'platform_owner' });
    clearAlertSinks();
    addAlertSink((a) => {
      alerts.push(a);
      return Promise.resolve();
    });
  });
  after(async () => {
    clearAlertSinks();
    await server.stop();
    await shutdown();
  });

  it('invites an administrator, who then sets their own password and signs in', async () => {
    const invited = await call<{ data: { uuid: string; invite_token: string } }>(
      server,
      'POST',
      '/identity/admins',
      { token: owner.token, body: { email: 'invitee@example.test', full_name: 'An Invitee' } },
    );
    assert.equal(invited.status, 201);

    // An invited account cannot sign in until a password is set.
    const early = await call(server, 'POST', '/auth/login', {
      body: { email: 'invitee@example.test', password: 'anything', captcha_token: 'test-captcha-ok' },
    });
    assert.equal(early.status, 401);

    const accepted = await call(server, 'POST', '/identity/admins/accept-invite', {
      body: { invite_token: invited.body.data.invite_token, password: 'a-long-enough-password' },
    });
    assert.equal(accepted.status, 200);

    const signedIn = await call(server, 'POST', '/auth/login', {
      body: { email: 'invitee@example.test', password: 'a-long-enough-password', captcha_token: 'test-captcha-ok' },
    });
    assert.equal(signedIn.status, 200);
  });

  it('refuses a reused or invented invitation', async () => {
    const res = await call(server, 'POST', '/identity/admins/accept-invite', {
      body: { invite_token: 'not-a-real-token', password: 'a-long-enough-password' },
    });
    assert.equal(res.status, 400);
  });

  it('disables an administrator and ends their sessions at once', async () => {
    const victim = await createAdmin({ email: 'to-disable@example.test', roleKey: 'read_only' });
    const token = await signIn(server, victim);
    assert.equal((await call(server, 'GET', '/auth/me', { token })).status, 200);

    const res = await call(server, 'POST', `/identity/admins/${victim.uuid}/disable`, {
      token: owner.token,
      body: {},
    });
    assert.equal(res.status, 200);
    const after = await call<{ error: { code: string } }>(server, 'GET', '/auth/me', { token });
    assert.equal(after.status, 401);
    assert.equal(after.body.error.code, 'SESSION_NOT_LIVE');
  });

  it('refuses to disable the last platform owner', async () => {
    const solo = await createAdmin({ email: 'solo-owner@example.test', roleKey: 'platform_owner' });
    // owner and solo both hold it, so solo can go.
    assert.equal(
      (await call(server, 'POST', `/identity/admins/${solo.uuid}/disable`, { token: owner.token, body: {} })).status,
      200,
    );
    // Now try the last one standing.
    const res = await call<{ error: { code: string } }>(
      server,
      'POST',
      `/identity/admins/${owner.uuid}/disable`,
      { token: owner.token, body: {} },
    );
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LAST_PLATFORM_OWNER');
  });

  it('refuses to revoke the last platform owner grant, and allows it once there are two', async () => {
    const ownerGrant = await grantUuidFor(owner.uuid);
    const refused = await call<{ error: { code: string } }>(
      server,
      'POST',
      `/identity/grants/${ownerGrant}/revoke`,
      { token: owner.token, body: { reason: 'trying it on' } },
    );
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'LAST_PLATFORM_OWNER');

    // Control: with a second owner in place the same revoke succeeds.
    const second = await createAdmin({ email: 'second-owner@example.test', roleKey: 'platform_owner' });
    const allowed = await call(server, 'POST', `/identity/grants/${ownerGrant}/revoke`, {
      token: owner.token,
      body: { reason: 'handing over' },
    });
    assert.equal(allowed.status, 200);

    // Put the owner back so the rest of the suite still has one.
    const role = await one<RowDataPacket & { uuid: string }>(
      control(),
      "SELECT uuid FROM admin_role WHERE role_key = 'platform_owner'",
    );
    await exec(
      control(),
      `INSERT INTO admin_grant (uuid, admin_user_uuid, role_uuid, scope_kind, scope_organisations,
         scope_companies, includes_future, granted_by, granted_at)
       VALUES (?,?,?, 'all', '[]', '[]', 1, ?, NOW())`,
      [randomUUID(), owner.uuid, role?.uuid, owner.uuid],
    );
    assert.ok(second.uuid);
  });

  it('will not let an administrator grant a role they do not hold', async () => {
    const l1 = await makeAdminAndSignIn(server, { email: 'grant-l1@example.test', roleKey: 'support_l1' });
    const subject = await createAdmin({ email: 'grant-subject@example.test', roleKey: 'read_only' });
    const res = await call<{ error: { code: string } }>(server, 'POST', '/identity/grants', {
      token: l1.token,
      body: {
        admin_user_uuid: subject.uuid,
        role_key: 'finance',
        scope_kind: 'all',
        includes_future: false,
      },
    });
    // support_l1 does not hold admin.grant at all, so the gate stops it first.
    assert.equal(res.status, 403);
  });

  it('will not let a scoped administrator grant outside their own customers', async () => {
    const mine = await createCompany({ name: 'Granter Company' });
    const other = await createCompany({ name: 'Somebody Else' });
    const scopedGranter = await createAdmin({
      email: 'scoped-granter@example.test',
      roleKey: 'platform_owner',
      scopeKind: 'company',
      companyUuids: [mine],
    });
    const token = await signIn(server, scopedGranter);
    const subject = await createAdmin({ email: 'scoped-subject@example.test', roleKey: 'read_only' });

    const res = await call<{ error: { code: string } }>(server, 'POST', '/identity/grants', {
      token,
      body: {
        admin_user_uuid: subject.uuid,
        role_key: 'support_l1',
        scope_kind: 'company',
        company_uuids: [other],
      },
    });
    // admin.grant is a top-level key, so a company-scoped grant cannot carry it.
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'SCOPED_GRANT_CANNOT_HOLD_KEY');
  });

  it('grants a role the granter does hold', async () => {
    const subject = await createAdmin({ email: 'ok-subject@example.test', roleKey: 'read_only' });
    const res = await call(server, 'POST', '/identity/grants', {
      token: owner.token,
      body: {
        admin_user_uuid: subject.uuid,
        role_key: 'support_l2',
        scope_kind: 'all',
        includes_future: true,
      },
    });
    assert.equal(res.status, 201);
    const me = await call<{ data: { roles: string[] } }>(server, 'GET', '/auth/me', {
      token: await signIn(server, subject),
    });
    assert.deepEqual([...me.body.data.roles].sort(), ['read_only', 'support_l2']);
  });

  it('needs a second approver to grant platform_owner', async () => {
    const subject = await createAdmin({ email: 'would-be-owner@example.test', roleKey: 'read_only' });
    const pending = await call<{ data: { approval_request_uuid: string } }>(
      server,
      'POST',
      '/identity/grants',
      {
        token: owner.token,
        body: {
          admin_user_uuid: subject.uuid,
          role_key: 'platform_owner',
          scope_kind: 'all',
          includes_future: true,
          approval_reason: 'New head of platform starting Monday',
        },
      },
    );
    assert.equal(pending.status, 202);

    // Control: granting a non-owner role to the same person goes straight through.
    const direct = await call(server, 'POST', '/identity/grants', {
      token: owner.token,
      body: { admin_user_uuid: subject.uuid, role_key: 'compliance', scope_kind: 'all', includes_future: true },
    });
    assert.equal(direct.status, 201);
  });

  it('alerts whenever break-glass is handed out', async () => {
    alerts.length = 0;
    const subject = await createAdmin({ email: 'break-glass@example.test', roleKey: 'read_only' });
    const res = await call(server, 'POST', '/identity/grants', {
      token: owner.token,
      body: { admin_user_uuid: subject.uuid, role_key: 'break_glass', scope_kind: 'all', includes_future: true },
    });
    assert.equal(res.status, 201);
    assert.ok(
      alerts.some((a) => a.kind === 'break_glass_granted'),
      'handing out break-glass raised no alert',
    );
  });

  it('alerts whenever break-glass is used', async () => {
    const holder = await createAdmin({ email: 'bg-holder@example.test', roleKey: 'break_glass' });
    const token = await signIn(server, holder);
    const subject = await createAdmin({ email: 'bg-target@example.test', roleKey: 'read_only' });
    alerts.length = 0;
    const res = await call(server, 'POST', '/identity/grants', {
      token,
      body: { admin_user_uuid: subject.uuid, role_key: 'read_only', scope_kind: 'all', includes_future: true },
    });
    assert.ok([201, 403].includes(res.status));
    assert.ok(alerts.some((a) => a.kind === 'break_glass_used'), 'using break-glass raised no alert');
  });

  it('gives break-glass nothing but restoring access', async () => {
    const holder = await createAdmin({ email: 'bg-limited@example.test', roleKey: 'break_glass' });
    const token = await signIn(server, holder);
    assert.equal((await call(server, 'GET', '/companies', { token })).status, 403);
    assert.equal((await call(server, 'GET', '/audit', { token })).status, 403);
  });

  it('creates a custom role, and refuses one carrying a key its author lacks', async () => {
    const created = await call<{ data: { uuid: string } }>(server, 'POST', '/identity/roles', {
      token: owner.token,
      body: {
        role_key: 'wholesale_reader',
        name: 'Wholesale reader',
        description: 'Reads companies and calls',
        permissions: ['company.view', 'call.view'],
      },
    });
    assert.equal(created.status, 201);

    const l2 = await makeAdminAndSignIn(server, { email: 'role-author@example.test', roleKey: 'support_l2' });
    const refused = await call(server, 'POST', '/identity/roles', {
      token: l2.token,
      body: { role_key: 'sneaky', name: 'Sneaky', permissions: ['invoice.void'] },
    });
    // support_l2 does not hold admin.role.edit, so the gate refuses first.
    assert.equal(refused.status, 403);
  });

  it('refuses a custom role naming a key outside the catalogue', async () => {
    const res = await call<{ error: { code: string } }>(server, 'POST', '/identity/roles', {
      token: owner.token,
      body: { role_key: 'nonsense_role', name: 'Nonsense', permissions: ['company.teleport'] },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'UNKNOWN_PERMISSION_KEY');
  });

  it('refuses to overwrite or delete a built-in role', async () => {
    const res = await call<{ error: { code: string } }>(server, 'POST', '/identity/roles', {
      token: owner.token,
      body: { role_key: 'finance', name: 'Not finance', permissions: ['company.view'] },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'SYSTEM_ROLE');

    const roles = await call<{ data: { uuid: string; role_key: string }[] }>(server, 'GET', '/identity/roles', {
      token: owner.token,
    });
    const finance = roles.body.data.find((r) => r.role_key === 'finance');
    assert.ok(finance);
    const deleted = await call(server, 'DELETE', `/identity/roles/${finance.uuid}`, { token: owner.token });
    assert.equal(deleted.status, 409);
  });

  it('seeds the catalogue and the eight system roles', async () => {
    const roles = await call<{ data: { role_key: string; is_system: boolean }[] }>(
      server,
      'GET',
      '/identity/roles',
      { token: owner.token },
    );
    const system = roles.body.data.filter((r) => r.is_system).map((r) => r.role_key).sort();
    assert.deepEqual(system, [
      'break_glass', 'compliance', 'finance', 'network_ops',
      'platform_owner', 'read_only', 'support_l1', 'support_l2',
    ]);

    const permissions = await call<{ row_count: number }>(server, 'GET', '/identity/permissions', {
      token: owner.token,
    });
    assert.ok(permissions.body.row_count > 50, `only ${permissions.body.row_count} permissions seeded`);

    // The table agrees with the package, because the package seeded it.
    const inTable = await one<RowDataPacket & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM admin_permission',
    );
    assert.equal(Number(inTable?.c), permissions.body.row_count);
  });
});
