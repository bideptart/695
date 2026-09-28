// The security pass over the merged service.
//
// Every claim in HANDOVER.md's security section has an assertion here, and the
// ones that assert an absence carry a control that can make them fail.
//
// Evidence host: 134.119.214.215 ("215"), throwaway container pa-test-int on
// 127.0.0.1:33620. Never 104.194.8.181, never ucaas-mysql, never c12-rehearsal.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  call,
  control,
  makeAdminAndSignIn,
  one,
  resetDatabases,
  shutdown,
  startServer,
  TEST_CAPTCHA_TOKEN,
  type TestAdmin,
  type TestServer,
} from './harness';
import { createApp } from '../../src/app';
import { MODULES } from '../../src/modules';
import { RATE_LIMITED_ROUTES, resetRateLimitsForTests } from '../../src/middleware/rate-limit';
import { changesText, isRedactedKey, redact, REDACTED } from '../../src/services/audit';
import { csvCell } from '../../src/modules/reports/csv';
import { inboundRequestId } from '../../src/middleware/context';

let server: TestServer;
let owner: TestAdmin;

const { routes } = createApp(MODULES);

/**
 * The public routes, and why each one is public. A route may only be public
 * because no token can exist yet at the point it is called.
 */
const PUBLIC_ROUTES: Readonly<Record<string, string>> = Object.freeze({
  'GET /health': 'Liveness. Returns no customer data and no configuration.',
  'POST /auth/login': 'Signing in. There is no token until this succeeds. Captcha is mandatory.',
  'POST /auth/mfa/verify': 'The passcode step. The caller holds only a half-finished sign-in.',
  'POST /identity/admins/accept-invite':
    'Accepting an invitation. The caller has an invitation token and no account yet.',
  'POST /impersonation/redeem':
    'default-api exchanging a one-time impersonation ticket. It has the ticket, not a platform token.',
});

describe('the security pass (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetDatabases();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, {
      email: 'security-owner@example.test',
      roleKey: 'platform_owner',
    });
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  // ------------------------------------------------------------- the gate

  it('every route has exactly one permission key, or is one of the five public ones', () => {
    const publicLabels = routes
      .filter((r) => r.isPublic)
      .map((r) => `${r.method.toUpperCase()} ${r.fullPath}`)
      .sort();
    assert.deepEqual(
      publicLabels,
      Object.keys(PUBLIC_ROUTES).sort(),
      'the set of public routes changed; each one needs a written justification',
    );
    for (const route of routes) {
      const declarations = [route.permission !== null, route.isPublic, route.isSelfService].filter(
        Boolean,
      ).length;
      assert.equal(
        declarations,
        1,
        `${route.method.toUpperCase()} ${route.fullPath} declares ${String(declarations)} of permission, public and selfService`,
      );
    }
  });

  it('a self-service route acts only on the caller and needs a finished sign-in', async () => {
    for (const route of routes.filter((r) => r.isSelfService)) {
      assert.ok(
        route.fullPath.startsWith('/auth/'),
        `${route.fullPath} is selfService but is not one of the caller's own account routes`,
      );
    }
    const res = await call(server, 'GET', '/auth/me', { token: null });
    assert.equal(res.status, 401, 'a self-service route let an unauthenticated caller through');
  });

  // ------------------------------------------------------------ validation

  it('every route that takes a body validates it, and every :param route validates that', () => {
    const bodyMethods = new Set(['post', 'put', 'patch']);
    const missingBody = routes
      .filter((r) => bodyMethods.has(r.method) && !r.validates.body)
      .map((r) => `${r.method.toUpperCase()} ${r.fullPath}`);
    // The one exception, and it is one on purpose: the rate import reads a raw
    // text/csv stream, so there is no JSON body to describe. Its query string is
    // validated and its length is bounded by RATE_IMPORT_MAX_BYTES.
    assert.deepEqual(missingBody, ['POST /rates/imports']);

    const missingParams = routes
      .filter((r) => r.hasPathParams && !r.validates.params)
      .map((r) => `${r.method.toUpperCase()} ${r.fullPath}`);
    assert.deepEqual(missingParams, [], 'a path parameter reached a handler unvalidated');
  });

  it('every list endpoint caps how much it will return', () => {
    // A cap that can be raised by the caller is not a cap. The schemas are Joi,
    // so this reads them rather than trusting the source.
    const uncapped: string[] = [];
    for (const mod of MODULES) {
      for (const route of mod.routes) {
        const query = route.validate?.query;
        if (query === undefined) continue;
        const described = query.describe() as { keys?: Record<string, { rules?: { name: string }[] }> };
        const limit = described.keys?.['limit'];
        if (limit === undefined) continue;
        const hasMax = (limit.rules ?? []).some((rule) => rule.name === 'max');
        if (!hasMax) uncapped.push(`${route.method.toUpperCase()} ${mod.basePath}${route.path}`);
      }
    }
    assert.deepEqual(uncapped, [], 'these endpoints accept any limit the caller asks for');
  });

  it('refuses a body larger than the limit rather than reading it', async () => {
    const big = 'x'.repeat(2 * 1024 * 1024);
    const res = await call(server, 'POST', '/companies/not-a-uuid/suspend', {
      token: owner.token,
      body: { reason: big },
    });
    assert.ok(res.status === 413 || res.status === 400, `a 2MB body was answered ${String(res.status)}`);
  });

  // ----------------------------------------------------------- the headers

  it('sends the helmet headers and no server banner', async () => {
    const res = await call(server, 'GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null, 'it still announces express');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok(res.headers.get('content-security-policy') !== null, 'no content security policy');
    assert.ok(res.headers.get('strict-transport-security') !== null, 'no strict transport security');
  });

  // -------------------------------------------------------- the request id

  it('propagates a caller’s request id, and refuses a made-up one', async () => {
    const mine = 'a1b2c3d4-0000-4000-8000-00000000abcd';
    const res = await call(server, 'GET', '/health', { headers: { 'x-request-id': mine } });
    assert.equal(res.headers.get('x-request-id'), mine, 'the caller’s id was not propagated');

    // CONTROL: anything that is not a plain safe token is ignored, because this
    // value reaches a log line and an audit row.
    assert.equal(inboundRequestId({ headers: { 'x-request-id': 'a b; DROP' } } as never), null);
    assert.equal(inboundRequestId({ headers: { 'x-request-id': 'short' } } as never), null);
    assert.equal(inboundRequestId({ headers: {} } as never), null);
    assert.equal(inboundRequestId({ headers: { 'x-request-id': mine } } as never), mine);
  });

  // ------------------------------------------------------- no stack traces

  it('never puts a stack trace or a file path in a response', async () => {
    const res = await call<{ error: { code: string; message: string } }>(
      server,
      'GET',
      '/companies/not-a-uuid',
      { token: owner.token },
    );
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('at '), 'a stack frame reached the response');
    assert.ok(!body.includes('/home/'), 'a file path reached the response');
    assert.ok(!body.includes('node_modules'), 'a module path reached the response');
    assert.ok(!/\.ts:\d+/.test(body), 'a source location reached the response');
  });

  // ---------------------------------------------------------- rate limits

  it('rate limits sign-in, and says when to try again', async () => {
    resetRateLimitsForTests();
    const previous = process.env['RATE_LIMIT_AUTH_MAX'];
    process.env['RATE_LIMIT_AUTH_MAX'] = '3';
    try {
      const attempt = async (): Promise<number> =>
        (
          await call(server, 'POST', '/auth/login', {
            body: {
              email: 'nobody@example.test',
              password: 'wrong',
              captcha_token: TEST_CAPTCHA_TOKEN,
            },
          })
        ).status;

      const codes = [await attempt(), await attempt(), await attempt(), await attempt()];
      assert.ok(codes.slice(0, 3).every((c) => c !== 429), `throttled too early: ${codes.join(',')}`);
      assert.equal(codes[3], 429, 'a fourth guess was allowed through a limit of three');

      const limited = await call<{ error: { code: string; message: string } }>(
        server,
        'POST',
        '/auth/login',
        { body: { email: 'nobody@example.test', password: 'wrong', captcha_token: TEST_CAPTCHA_TOKEN } },
      );
      assert.equal(limited.body.error.code, 'RATE_LIMITED');
      assert.ok(Number(limited.headers.get('retry-after')) > 0, 'no Retry-After was sent');
      assert.match(limited.body.error.message, /guessed quickly/);
    } finally {
      if (previous === undefined) delete process.env['RATE_LIMIT_AUTH_MAX'];
      else process.env['RATE_LIMIT_AUTH_MAX'] = previous;
      resetRateLimitsForTests();
    }
  });

  it('CONTROL: an unlimited route is not throttled by the same run of requests', async () => {
    resetRateLimitsForTests();
    const previous = process.env['RATE_LIMIT_AUTH_MAX'];
    process.env['RATE_LIMIT_AUTH_MAX'] = '1';
    try {
      for (let i = 0; i < 5; i += 1) {
        const res = await call(server, 'GET', '/companies', { token: owner.token });
        assert.notEqual(res.status, 429, 'an unlimited route was throttled');
      }
    } finally {
      if (previous === undefined) delete process.env['RATE_LIMIT_AUTH_MAX'];
      else process.env['RATE_LIMIT_AUTH_MAX'] = previous;
      resetRateLimitsForTests();
    }
  });

  it('every route an unauthenticated caller can reach is rate limited', () => {
    const unlimited = routes
      .filter((r) => r.isPublic && r.fullPath !== '/health')
      .map((r) => `${r.method.toUpperCase()} ${r.fullPath}`)
      .filter((label) => RATE_LIMITED_ROUTES[label] === undefined);
    assert.deepEqual(unlimited, [], 'a public route has no rate limit');
  });

  it('every export and every import is rate limited', () => {
    const expensive = routes
      .map((r) => `${r.method.toUpperCase()} ${r.fullPath}`)
      .filter((label) => /export|\/imports$|\/import$|\/collect$|\/runs$/.test(label))
      .filter((label) => RATE_LIMITED_ROUTES[label] === undefined && !label.startsWith('GET '));
    assert.deepEqual(expensive, [], 'an expensive endpoint has no rate limit');
  });

  // ---------------------------------------------------------- the CSV guard

  it('a CSV cell that a spreadsheet would execute is quoted first', () => {
    assert.equal(csvCell('=1+1'), "'=1+1");
    assert.equal(csvCell('+44 20 7946 0000'), "'+44 20 7946 0000");
    assert.equal(csvCell('-2'), "'-2");
    assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(csvCell('=cmd|"/c calc"!A1'), `"'=cmd|""/c calc""!A1"`);
    // CONTROL: an ordinary value is left exactly as it is.
    assert.equal(csvCell('Acme Telecom'), 'Acme Telecom');
    assert.equal(csvCell(42), '42');
  });

  // ----------------------------------------------------------- redaction

  it('a secret never reaches the audit row, whatever a handler passes', () => {
    const text = changesText({
      email: 'someone@example.test',
      password: 'hunter2',
      new_password: 'hunter3',
      totp_secret: 'JBSWY3DPEHPK3PXP',
      one_time_ticket: 'tkt_abcdef',
      nested: { api_key: 'sk-live-123', note: 'kept' },
      list: [{ token: 'abc' }, { safe: 'yes' }],
    });
    assert.ok(text !== null);
    assert.ok(!text.includes('hunter2'), 'a password reached the audit row');
    assert.ok(!text.includes('hunter3'), 'a new password reached the audit row');
    assert.ok(!text.includes('JBSWY3DPEHPK3PXP'), 'a passcode secret reached the audit row');
    assert.ok(!text.includes('tkt_abcdef'), 'an impersonation ticket reached the audit row');
    assert.ok(!text.includes('sk-live-123'), 'an api key reached the audit row');
    assert.ok(!text.includes('abc"'), 'a token inside an array reached the audit row');
    // CONTROL: everything that is not a secret is still there, so this is
    // redaction and not the whole object being thrown away.
    assert.ok(text.includes('someone@example.test'));
    assert.ok(text.includes('kept'));
    assert.ok(text.includes('"safe":"yes"'));
    // The KEY stays: "a password was sent here" is worth knowing.
    assert.ok(text.includes(`"password":"${REDACTED}"`));
  });

  it('the redaction rule catches a suffix as well as a whole key', () => {
    for (const key of ['password', 'new_password', 'body.password', 'TOTP', 'client_secret', 'apiKey']) {
      assert.equal(isRedactedKey(key), true, `${key} should be redacted`);
    }
    for (const key of ['email', 'company_uuid', 'reason', 'tokens_used', 'passwords_changed']) {
      assert.equal(isRedactedKey(key), false, `${key} should NOT be redacted`);
    }
    assert.equal((redact({ a: 1 }) as { a: number }).a, 1);
  });

  it('a real sign-in writes no password into the audit log', async () => {
    const admin = await makeAdminAndSignIn(server, {
      email: 'security-audit@example.test',
      roleKey: 'read_only',
    });
    const row = await one<RowDataPacket>(
      control(),
      `SELECT changes FROM admin_action_audit WHERE route LIKE '%/auth/login' ORDER BY id DESC LIMIT 1`,
    );
    const changes = String(row?.['changes'] ?? '');
    assert.ok(!changes.includes(admin.password), 'the password is in the audit log');
    // CONTROL: the row really is the sign-in, so the absence means something.
    const count = await one<RowDataPacket>(
      control(),
      `SELECT COUNT(*) AS c FROM admin_action_audit WHERE route LIKE '%/auth/login'`,
    );
    assert.ok(Number(count?.['c'] ?? 0) > 0, 'no sign-in was audited at all, so this proves nothing');
  });

  // ------------------------------------------------------ boot, fail closed

  // loadConfig, not config(): it reads the environment without touching the
  // cached configuration the running pools were built from.
  it('refuses to start when a secret is missing, shared or too short', async () => {
    const { loadConfig, BootRefusal } = await import('../../src/config/env');
    const admin = process.env['ADMIN_JWT_SECRET'];
    const customer = process.env['JWT_SECRET'];
    try {
      delete process.env['ADMIN_JWT_SECRET'];
      assert.throws(() => loadConfig(), BootRefusal, 'it started with no admin secret');

      process.env['ADMIN_JWT_SECRET'] = customer as string;
      assert.throws(
        () => loadConfig(),
        /equal to JWT_SECRET/,
        'it started with the two secrets equal',
      );

      process.env['ADMIN_JWT_SECRET'] = 'too-short';
      assert.throws(() => loadConfig(), /at least 32/, 'it started with a short admin secret');

      process.env['ADMIN_JWT_SECRET'] = admin as string;
      const previousKey = process.env['MFA_ENC_KEY'];
      process.env['MFA_ENC_KEY'] = 'not-32-bytes';
      assert.throws(() => loadConfig(), /32 bytes/, 'it started with an unusable passcode key');
      process.env['MFA_ENC_KEY'] = previousKey as string;
    } finally {
      process.env['ADMIN_JWT_SECRET'] = admin as string;
      process.env['JWT_SECRET'] = customer as string;
    }
    // CONTROL: with the real values it loads, so the refusals above are the
    // check working and not a broken configuration.
    const { loadConfig: reload } = await import('../../src/config/env');
    assert.ok(reload().db.controlDatabase.length > 0);
  });
});
