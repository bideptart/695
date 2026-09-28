// The test the rehearsal proved was missing (2026-09-23): every other suite
// connects as root, so `SELECT ... FOR UPDATE` against admin_action_audit
// never met the append-only grant that actually ships. This file creates the
// databases, migrates AS ROOT, applies scripts/mysql-audit-grants.sql
// UNMODIFIED, then connects and runs the whole server as 'platform_api' — the
// same user a real deploy creates — and proves two things: the audit chain
// now writes under that grant, and the service fails closed (not silently)
// when it genuinely cannot.
//
// Evidence host: 134.119.214.215 ("215"), throwaway container pa-test-audit on
// 127.0.0.1:33627, removed afterward. Never 104.194.8.181, never ucaas-mysql,
// never c12-rehearsal.

import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import mysql from 'mysql2/promise';
import { buildGrants } from '../../scripts/gen-grants';

const REPO = join(__dirname, '..', '..');
const PASSWORD_FILE = join(__dirname, '..', '.mysql-grants-password');

const DB_HOST = process.env['PA_GRANTS_DB_HOST'] ?? '127.0.0.1';
const DB_PORT = Number(process.env['PA_GRANTS_DB_PORT'] ?? 33627);
const ROOT_PASSWORD =
  process.env['PA_GRANTS_DB_ROOT_PASSWORD'] ??
  (existsSync(PASSWORD_FILE) ? readFileSync(PASSWORD_FILE, 'utf8').trim() : '');

// scripts/mysql-audit-grants.sql names these literally — not driven by
// DB_CONTROL_NAME/DB_MAIN_NAME — because that matches production (rehearsal
// note, section B). So the throwaway container carries the real names; the
// container is what isolates this from anything live.
const CONTROL_DB = 'mcm_control';
const MAIN_DB = 'mycountrymobile_db';
const SVC_USER = 'platform_api';
const SVC_PASSWORD = randomBytes(18).toString('base64url');

function rootConn(database?: string): Promise<mysql.Connection> {
  return mysql.createConnection({
    host: DB_HOST,
    port: DB_PORT,
    user: 'root',
    password: ROOT_PASSWORD,
    database,
    multipleStatements: true,
  });
}

/** Every env var loadConfig() reads, pointed at the container as the SERVICE user. */
function applyServiceEnv(): void {
  process.env['NODE_ENV'] = 'test';
  process.env['DB_HOST'] = DB_HOST;
  process.env['DB_PORT'] = String(DB_PORT);
  process.env['DB_USER'] = SVC_USER;
  process.env['DB_PASSWORD'] = SVC_PASSWORD;
  process.env['DB_CONTROL_NAME'] = CONTROL_DB;
  process.env['DB_MAIN_NAME'] = MAIN_DB;
  process.env['ADMIN_JWT_SECRET'] = 'test-admin-secret-'.padEnd(64, 'A');
  process.env['JWT_SECRET'] = 'test-customer-secret-'.padEnd(64, 'B');
  process.env['MFA_ENC_KEY'] = 'a'.repeat(64);
  process.env['IMPERSONATION_TICKET_TTL_SECONDS'] = '60';
  process.env['CAPTCHA_PROVIDER'] = 'test';
  process.env['LOGIN_MAX_FAILURES'] = '5';
  process.env['APPROVAL_TTL_MINUTES'] = '60';
  process.env['RATE_LIMIT_AUTH_MAX'] = process.env['RATE_LIMIT_AUTH_MAX'] ?? '100000';
  process.env['RATE_LIMIT_REPORT_MAX'] = process.env['RATE_LIMIT_REPORT_MAX'] ?? '100000';
}

// Start life as root; the before() hook below switches to the service user
// once the grants exist. Must run before any src/ module is imported.
process.env['NODE_ENV'] = 'test';
process.env['DB_HOST'] = DB_HOST;
process.env['DB_PORT'] = String(DB_PORT);
process.env['DB_USER'] = 'root';
process.env['DB_PASSWORD'] = ROOT_PASSWORD;
process.env['DB_CONTROL_NAME'] = CONTROL_DB;
process.env['DB_MAIN_NAME'] = MAIN_DB;
process.env['ADMIN_JWT_SECRET'] = 'test-admin-secret-'.padEnd(64, 'A');
process.env['JWT_SECRET'] = 'test-customer-secret-'.padEnd(64, 'B');
process.env['MFA_ENC_KEY'] = 'a'.repeat(64);
process.env['CAPTCHA_PROVIDER'] = 'test';

import { API_PREFIX, createApp } from '../../src/app';
import { resetConfigForTests } from '../../src/config/env';
import { closePools, control } from '../../src/db/pool';
import { migrateUp } from '../../src/db/migrator';
import { seedCatalogue } from '../../src/db/seed';
import { exec, one } from '../../src/db/query';
import { hashPassword } from '../../src/services/admins';
import { verifyChain } from '../../src/services/audit';

interface TestServer {
  base: string;
  server: Server;
  stop: () => Promise<void>;
}

async function startServer(): Promise<TestServer> {
  const { app } = createApp();
  return new Promise<TestServer>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      resolve({
        base: `http://127.0.0.1:${address.port}${API_PREFIX}`,
        server,
        stop: () => new Promise<void>((done) => { server.close(() => { done(); }); }),
      });
    });
  });
}

interface ApiResponse<T = unknown> {
  status: number;
  body: T;
}

async function call<T = Record<string, unknown>>(
  base: string,
  method: string,
  path: string,
  options: { token?: string | null; body?: unknown } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: res.status, body: body as T };
}

async function makeAdmin(email: string, roleKey: string): Promise<{ uuid: string; password: string }> {
  const uuid = randomUUID();
  const password = `Pa55word-${randomUUID().slice(0, 8)}!`;
  await exec(
    control(),
    `INSERT INTO admin_user (uuid, email, full_name, password_hash, status) VALUES (?,?,?,?, 'active')`,
    [uuid, email, email, await hashPassword(password)],
  );
  const role = await one<{ uuid: string } & mysql.RowDataPacket>(
    control(),
    'SELECT uuid FROM admin_role WHERE role_key = ?',
    [roleKey],
  );
  if (role === null) throw new Error(`role ${roleKey} is not seeded`);
  await exec(
    control(),
    `INSERT INTO admin_grant (uuid, admin_user_uuid, role_uuid, scope_kind, scope_organisations,
       scope_companies, includes_future, granted_by, granted_at)
     VALUES (?,?,?, 'all', '[]', '[]', 1, ?, NOW())`,
    [randomUUID(), uuid, role.uuid, uuid],
  );
  return { uuid, password };
}

async function signIn(base: string, email: string, password: string): Promise<string> {
  const res = await call<{ data: { token: string } }>(base, 'POST', '/auth/login', {
    body: { email, password, captcha_token: 'test-captcha-ok' },
  });
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.token;
}

function runCli(scriptRelPath: string, env: Record<string, string>): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [join(REPO, 'node_modules', 'tsx', 'dist', 'cli.mjs'), join(REPO, scriptRelPath)],
      { cwd: REPO, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    child.stdout.on('data', (c: Buffer) => { stdout += c.toString('utf8'); });
    child.on('error', reject);
    child.on('exit', (code) => { resolve({ code: code ?? -1, stdout }); });
  });
}

describe('platform-api under the GENERATED service grants (host: 215, container pa-test-audit)', () => {
  let server: TestServer;
  let owner: { uuid: string; token: string };

  before(async () => {
    if (!ROOT_PASSWORD) {
      throw new Error(
        'PA_GRANTS_DB_ROOT_PASSWORD (or tests/.mysql-grants-password) is not set. Start the ' +
          `throwaway container first: docker run -d --name pa-test-audit -e MYSQL_ROOT_PASSWORD=<random> ` +
          `-p 127.0.0.1:${String(DB_PORT)}:3306 mysql:8.0`,
      );
    }

    // --- ROOT: build the schema and the two databases exactly like a real deploy ---
    const root = await rootConn();
    await root.query(`DROP DATABASE IF EXISTS \`${CONTROL_DB}\``);
    await root.query(`DROP DATABASE IF EXISTS \`${MAIN_DB}\``);
    await root.query(`CREATE DATABASE \`${CONTROL_DB}\` CHARACTER SET utf8mb4`);
    await root.query(`CREATE DATABASE \`${MAIN_DB}\` CHARACTER SET utf8mb4`);
    // A stand-in for the two existing tables migrations-main's ALTER touches.
    await root.query(`
      CREATE TABLE \`${MAIN_DB}\`.companies (
        id INT NOT NULL AUTO_INCREMENT, uuid CHAR(36) NOT NULL, name VARCHAR(190) NOT NULL,
        db_name VARCHAR(190) NULL, website_uuid CHAR(36) NULL, credits DECIMAL(12,4) NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at DATETIME NULL,
        PRIMARY KEY (id), UNIQUE KEY uq_companies_uuid (uuid)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await root.query(`
      CREATE TABLE \`${MAIN_DB}\`.admins (
        id INT NOT NULL AUTO_INCREMENT, uuid CHAR(36) NOT NULL, email VARCHAR(190) NOT NULL,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await root.end();

    // Migrations run as root, per DEPLOY-COMMANDS.md and the rehearsal's B3/B4.
    resetConfigForTests();
    await migrateUp('control');
    await migrateUp('main');
    await seedCatalogue();
    await closePools();

    // A run against a container left over from an earlier run would otherwise
    // hit `CREATE USER IF NOT EXISTS` doing nothing and inherit the OLD run's
    // password — this test generates a fresh one every time, so drop first.
    // (The grants script itself is right to use IF NOT EXISTS: a DBA re-running
    // it against a LIVE user must never silently rotate its password.)
    const rootForGrants = await rootConn();
    await rootForGrants.query(`DROP USER IF EXISTS '${SVC_USER}'@'%'`);

    // The grants script itself, UNMODIFIED — this is the file a DBA actually
    // runs, not a paraphrase of it.
    const sql = buildGrants().replace('REPLACE_ME', SVC_PASSWORD);
    await rootForGrants.query(sql);
    await rootForGrants.end();

    // --- SWITCH: everything from here runs as 'platform_api' would ---
    applyServiceEnv();
    resetConfigForTests();

    server = await startServer();
    const created = await makeAdmin('grants-owner@example.test', 'platform_owner');
    owner = { uuid: created.uuid, token: await signIn(server.base, 'grants-owner@example.test', created.password) };
  });

  after(async () => {
    await server.stop();
    await closePools();
  });

  // THE DEFECT ITSELF: before the fix, every one of these calls answered its
  // normal status while AUDIT WRITE FAILED went to stderr and the table stayed
  // empty (rehearsal C4d/C4e/C6c, reproduced here under the real grants).
  it('login and a gated read both succeed, and the audit chain actually wrote rows', async () => {
    const res = await call<{ data: { uuid: string; roles: string[] } }>(server.base, 'GET', '/auth/me', {
      token: owner.token,
    });
    assert.equal(res.status, 200, 'a gated read failed under the generated grants');
    assert.equal(res.body.data.uuid, owner.uuid);

    const verdict = await verifyChain(control());
    assert.ok(verdict.rowsChecked >= 2, `expected the login and the read to be audited, got ${String(verdict.rowsChecked)}`);
    assert.equal(verdict.intact, true, 'the chain the service itself wrote does not verify');
  });

  it('CONTROL: verify-chain sees a non-trivial, verifiably intact chain', async () => {
    const { code, stdout } = await runCli('src/cli/verify-chain.ts', {
      DB_HOST, DB_PORT: String(DB_PORT), DB_USER: SVC_USER, DB_PASSWORD: SVC_PASSWORD,
      DB_CONTROL_NAME: CONTROL_DB, DB_MAIN_NAME: MAIN_DB,
      ADMIN_JWT_SECRET: 'test-admin-secret-'.padEnd(64, 'A'),
      JWT_SECRET: 'test-customer-secret-'.padEnd(64, 'B'),
      MFA_ENC_KEY: 'a'.repeat(64),
    });
    assert.equal(code, 0, stdout);
    assert.match(stdout, /CHAIN INTACT/);
    assert.match(stdout, /rows checked: [1-9]/);
  });

  describe('fail closed when the audit table genuinely cannot be written', () => {
    it('a GATED request is refused 500 AUDIT_UNAVAILABLE while INSERT is revoked, and succeeds once restored', async () => {
      const root = await rootConn();
      await root.query(`REVOKE INSERT ON \`${CONTROL_DB}\`.admin_action_audit FROM '${SVC_USER}'@'%'`);
      try {
        const res = await call<{ error?: { code: string } }>(server.base, 'GET', '/auth/me', { token: owner.token });
        assert.equal(res.status, 500, 'a request the audit table cannot record must be refused, not answered');
        assert.equal(res.body.error?.code, 'AUDIT_UNAVAILABLE');
        assert.equal((res.body as Record<string, unknown>)['data'], undefined, 'the read leaked out alongside a 500');
      } finally {
        await root.query(`GRANT INSERT ON \`${CONTROL_DB}\`.admin_action_audit TO '${SVC_USER}'@'%'`);
        await root.end();
      }

      // CONTROL: restored, the identical request succeeds — the 500 above was
      // the grant, not the request itself, going bad.
      const res2 = await call(server.base, 'GET', '/auth/me', { token: owner.token });
      assert.equal(res2.status, 200, 'restoring the grant did not restore the route');
    });

    it('login also fails closed, refused before a token is ever issued', async () => {
      const email = 'grants-login-fail@example.test';
      const password = `Pa55word-${randomUUID().slice(0, 8)}!`;
      await exec(
        control(),
        `INSERT INTO admin_user (uuid, email, full_name, password_hash, status) VALUES (?,?,?,?, 'active')`,
        [randomUUID(), email, email, await hashPassword(password)],
      );

      const root = await rootConn();
      await root.query(`REVOKE INSERT ON \`${CONTROL_DB}\`.admin_action_audit FROM '${SVC_USER}'@'%'`);
      try {
        const res = await call<{ error?: { code: string } }>(server.base, 'POST', '/auth/login', {
          body: { email, password, captcha_token: 'test-captcha-ok' },
        });
        assert.equal(res.status, 500, 'a public route that writes its own audit row must still fail closed');
        assert.equal(res.body.error?.code, 'AUDIT_UNAVAILABLE');
        assert.equal((res.body as Record<string, unknown>)['data'], undefined, 'a token was issued despite the 500');
      } finally {
        await root.query(`GRANT INSERT ON \`${CONTROL_DB}\`.admin_action_audit TO '${SVC_USER}'@'%'`);
        await root.end();
      }

      // CONTROL: restored, the same credentials sign in.
      const res2 = await call<{ data: { token: string } }>(server.base, 'POST', '/auth/login', {
        body: { email, password, captcha_token: 'test-captcha-ok' },
      });
      assert.equal(res2.status, 200);
    });

    // CONTROL: health is the one route that must NEVER depend on the audit
    // table (it is a liveness probe), so this is the one place a broken audit
    // table must NOT turn into a 500.
    it('CONTROL: health keeps answering 200 while the audit table cannot be written at all', async () => {
      const root = await rootConn();
      await root.query(`REVOKE INSERT ON \`${CONTROL_DB}\`.admin_action_audit FROM '${SVC_USER}'@'%'`);
      try {
        const res = await call(server.base, 'GET', '/health');
        assert.equal(res.status, 200, 'health must not depend on the audit table being writable');
      } finally {
        await root.query(`GRANT INSERT ON \`${CONTROL_DB}\`.admin_action_audit TO '${SVC_USER}'@'%'`);
        await root.end();
      }
    });
  });
});

describe('verify-chain: an empty table is a WARNING, never CHAIN INTACT (host: 215, container pa-test-audit)', () => {
  const EMPTY_DB = 'pa_verify_chain_empty_test';

  before(async () => {
    const root = await rootConn();
    await root.query(`DROP DATABASE IF EXISTS \`${EMPTY_DB}\``);
    await root.query(`CREATE DATABASE \`${EMPTY_DB}\` CHARACTER SET utf8mb4`);
    await root.end();

    process.env['DB_USER'] = 'root';
    process.env['DB_PASSWORD'] = ROOT_PASSWORD;
    process.env['DB_CONTROL_NAME'] = EMPTY_DB;
    resetConfigForTests();
    await migrateUp('control');
    await closePools();
    applyServiceEnv();
    resetConfigForTests();
  });

  after(async () => {
    const root = await rootConn();
    await root.query(`DROP DATABASE IF EXISTS \`${EMPTY_DB}\``);
    await root.end();
  });

  it('exits 2 and prints NO ROWS, never CHAIN INTACT, on a freshly migrated empty table', async () => {
    const { code, stdout } = await runCli('src/cli/verify-chain.ts', {
      DB_HOST, DB_PORT: String(DB_PORT), DB_USER: 'root', DB_PASSWORD: ROOT_PASSWORD,
      DB_CONTROL_NAME: EMPTY_DB, DB_MAIN_NAME: MAIN_DB,
      ADMIN_JWT_SECRET: 'test-admin-secret-'.padEnd(64, 'A'),
      JWT_SECRET: 'test-customer-secret-'.padEnd(64, 'B'),
      MFA_ENC_KEY: 'a'.repeat(64),
    });
    assert.equal(code, 2, stdout);
    assert.match(stdout, /NO ROWS/);
    assert.doesNotMatch(stdout, /CHAIN INTACT/);
  });
});
