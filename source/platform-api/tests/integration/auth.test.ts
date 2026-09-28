import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  TEST_CAPTCHA_TOKEN,
  call,
  control,
  createAdmin,
  exec,
  makeAdminAndSignIn,
  one,
  resetDatabases,
  shutdown,
  signIn,
  startServer,
  type TestServer,
} from './harness';
import { sealSecret } from '../../src/services/secret-box';
import { generateSecret, totpCode } from '../../src/services/totp';

let server: TestServer;

describe('sign-in and session (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetDatabases();
    server = await startServer();
  });
  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('signs a platform owner in and hands back a token', async () => {
    const owner = await createAdmin({ email: 'owner-a@example.test', roleKey: 'platform_owner' });
    const res = await call<{ data: { token: string; mfa_required: boolean } }>(
      server,
      'POST',
      '/auth/login',
      { body: { email: owner.email, password: owner.password, captcha_token: TEST_CAPTCHA_TOKEN } },
    );
    assert.equal(res.status, 200);
    assert.ok(res.body.data.token.length > 20);
    assert.equal(res.body.data.mfa_required, false);
  });

  it('refuses the wrong password without saying whether the account exists', async () => {
    const res = await call<{ error: { code: string } }>(server, 'POST', '/auth/login', {
      body: { email: 'owner-a@example.test', password: 'wrong', captcha_token: TEST_CAPTCHA_TOKEN },
    });
    const missing = await call<{ error: { code: string } }>(server, 'POST', '/auth/login', {
      body: { email: 'nobody@example.test', password: 'wrong', captcha_token: TEST_CAPTCHA_TOKEN },
    });
    assert.equal(res.status, 401);
    assert.equal(missing.status, 401);
    assert.equal(res.body.error.code, missing.body.error.code);
  });

  it('refuses a missing or wrong captcha', async () => {
    const owner = await createAdmin({ email: 'owner-captcha@example.test', roleKey: 'platform_owner' });
    const res = await call<{ error: { code: string } }>(server, 'POST', '/auth/login', {
      body: { email: owner.email, password: owner.password, captcha_token: 'not-the-token' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'CAPTCHA_REJECTED');
    // Control: the same credentials with the right captcha succeed.
    const ok = await call(server, 'POST', '/auth/login', {
      body: { email: owner.email, password: owner.password, captcha_token: TEST_CAPTCHA_TOKEN },
    });
    assert.equal(ok.status, 200);
  });

  it('locks an account out after repeated failures, and records every attempt', async () => {
    const victim = await createAdmin({ email: 'velocity@example.test', roleKey: 'read_only' });
    for (let i = 0; i < 5; i += 1) {
      const res = await call(server, 'POST', '/auth/login', {
        body: { email: victim.email, password: 'wrong', captcha_token: TEST_CAPTCHA_TOKEN },
      });
      assert.equal(res.status, 401, `attempt ${i + 1} should still be a plain refusal`);
    }
    const locked = await call<{ error: { code: string } }>(server, 'POST', '/auth/login', {
      body: { email: victim.email, password: victim.password, captcha_token: TEST_CAPTCHA_TOKEN },
    });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error.code, 'TOO_MANY_ATTEMPTS');

    const attempts = await one<RowDataPacket & { c: number }>(
      control(),
      'SELECT COUNT(*) AS c FROM admin_login_attempt WHERE email = ?',
      [victim.email],
    );
    assert.ok(Number(attempts?.c) >= 6);
  });

  it('asks for a one-time passcode when the account is enrolled, and refuses a wrong one', async () => {
    const admin = await createAdmin({ email: 'mfa@example.test', roleKey: 'platform_owner' });
    const secret = generateSecret();
    await exec(
      control(),
      'UPDATE admin_user SET mfa_secret_encrypted = ?, mfa_enrolled_at = NOW() WHERE uuid = ?',
      [sealSecret(secret), admin.uuid],
    );

    const first = await call<{ data: { token: string; mfa_required: boolean } }>(
      server,
      'POST',
      '/auth/login',
      { body: { email: admin.email, password: admin.password, captcha_token: TEST_CAPTCHA_TOKEN } },
    );
    assert.equal(first.body.data.mfa_required, true);
    const partial = first.body.data.token;

    // The partial token does not open a gated route.
    const blocked = await call<{ error: { code: string } }>(server, 'GET', '/identity/admins', { token: partial });
    assert.equal(blocked.status, 401);
    assert.equal(blocked.body.error.code, 'MFA_NOT_COMPLETED');

    const wrong = await call(server, 'POST', '/auth/mfa/verify', { token: partial, body: { code: '000000' } });
    assert.equal(wrong.status, 401);

    const right = await call<{ data: { token: string } }>(server, 'POST', '/auth/mfa/verify', {
      token: partial,
      body: { code: totpCode(secret) },
    });
    assert.equal(right.status, 200);
    // Control: the finished token does open the same route.
    const opened = await call(server, 'GET', '/identity/admins', { token: right.body.data.token });
    assert.equal(opened.status, 200);
  });

  it('lets an administrator enrol a passcode app for their own account', async () => {
    const admin = await makeAdminAndSignIn(server, { email: 'enrol@example.test', roleKey: 'read_only' });
    const started = await call<{ data: { secret: string; otpauth_uri: string } }>(
      server,
      'POST',
      '/auth/mfa/enrol',
      { token: admin.token },
    );
    assert.equal(started.status, 200);
    assert.match(started.body.data.otpauth_uri, /^otpauth:\/\/totp\//);

    const wrong = await call(server, 'POST', '/auth/mfa/activate', {
      token: admin.token,
      body: { code: '000000' },
    });
    assert.equal(wrong.status, 400);

    const done = await call(server, 'POST', '/auth/mfa/activate', {
      token: admin.token,
      body: { code: totpCode(started.body.data.secret) },
    });
    assert.equal(done.status, 200);
  });

  it('refuses a customer token on a signature failure, not a table lookup (pack S4)', async () => {
    const customerToken = jwt.sign(
      { sub: 'customer-1', company_uuid: 'c1' },
      process.env['JWT_SECRET'] as string,
      { algorithm: 'HS256', expiresIn: '1h' },
    );
    const res = await call<{ error: { code: string } }>(server, 'GET', '/identity/admins', {
      token: customerToken,
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'TOKEN_SIGNATURE_INVALID');
  });

  it('refuses a platform-shaped token signed with the customer key', async () => {
    const forged = jwt.sign(
      { sid: 'x', email: 'a@b', mfa: true },
      process.env['JWT_SECRET'] as string,
      { algorithm: 'HS256', subject: 'admin-1', audience: 'mcm-platform', issuer: 'platform-api', expiresIn: '1h' },
    );
    const res = await call<{ error: { code: string } }>(server, 'GET', '/identity/admins', { token: forged });
    assert.equal(res.body.error.code, 'TOKEN_SIGNATURE_INVALID');
  });

  it('ends a session on logout, and the token stops working', async () => {
    const admin = await makeAdminAndSignIn(server, { email: 'logout@example.test', roleKey: 'read_only' });
    assert.equal((await call(server, 'GET', '/auth/me', { token: admin.token })).status, 200);
    assert.equal((await call(server, 'POST', '/auth/logout', { token: admin.token })).status, 200);
    const after = await call<{ error: { code: string } }>(server, 'GET', '/auth/me', { token: admin.token });
    assert.equal(after.status, 401);
    assert.equal(after.body.error.code, 'SESSION_NOT_LIVE');
  });

  it('refreshes the re-auth clock only for the right password', async () => {
    const admin = await createAdmin({ email: 'reauth@example.test', roleKey: 'platform_owner' });
    const token = await signIn(server, admin);
    const wrong = await call(server, 'POST', '/auth/reauth', { token, body: { password: 'nope' } });
    assert.equal(wrong.status, 401);
    const right = await call(server, 'POST', '/auth/reauth', { token, body: { password: admin.password } });
    assert.equal(right.status, 200);
    const session = await one<RowDataPacket & { last_reauth_at: Date | null }>(
      control(),
      'SELECT last_reauth_at FROM admin_session WHERE admin_user_uuid = ? ORDER BY id DESC LIMIT 1',
      [admin.uuid],
    );
    assert.ok(session?.last_reauth_at instanceof Date);
  });

  it('tells an administrator what they may do', async () => {
    const admin = await makeAdminAndSignIn(server, { email: 'whoami@example.test', roleKey: 'support_l1' });
    const res = await call<{ data: { roles: string[]; permissions: string[] } }>(server, 'GET', '/auth/me', {
      token: admin.token,
    });
    assert.deepEqual(res.body.data.roles, ['support_l1']);
    assert.ok(res.body.data.permissions.includes('company.view'));
    assert.ok(!res.body.data.permissions.includes('invoice.void'));
  });

  it('answers the health probe without a token', async () => {
    const res = await call<{ data: { status: string } }>(server, 'GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, 'ok');
  });
});
