// Integration harness. Talks to the throwaway MySQL 8 container on 215:
//   docker run -d --name pa-test-int -e MYSQL_ROOT_PASSWORD=... -p 127.0.0.1:33620:3306 mysql:8.0
// Never ucaas-mysql, never c12-rehearsal, never 104.194.8.181.

import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import mysql from 'mysql2/promise';

const PASSWORD_FILE = join(__dirname, '..', '.mysql-password');

export const TEST_DB = {
  host: process.env['PA_TEST_DB_HOST'] ?? '127.0.0.1',
  port: Number(process.env['PA_TEST_DB_PORT'] ?? 33620),
  user: process.env['PA_TEST_DB_USER'] ?? 'root',
  password:
    process.env['PA_TEST_DB_PASSWORD'] ??
    (existsSync(PASSWORD_FILE) ? readFileSync(PASSWORD_FILE, 'utf8').trim() : ''),
  control: process.env['PA_TEST_CONTROL_DB'] ?? 'mcm_control_test',
  mainDb: process.env['PA_TEST_MAIN_DB'] ?? 'mycountrymobile_db_test',
};

export const TEST_CAPTCHA_TOKEN = 'test-captcha-ok';

/** Must run before anything imports the config. */
export function applyTestEnv(): void {
  process.env['NODE_ENV'] = 'test';
  process.env['DB_HOST'] = TEST_DB.host;
  process.env['DB_PORT'] = String(TEST_DB.port);
  process.env['DB_USER'] = TEST_DB.user;
  process.env['DB_PASSWORD'] = TEST_DB.password;
  process.env['DB_CONTROL_NAME'] = TEST_DB.control;
  process.env['DB_MAIN_NAME'] = TEST_DB.mainDb;
  process.env['ADMIN_JWT_SECRET'] = 'test-admin-secret-'.padEnd(64, 'A');
  process.env['JWT_SECRET'] = 'test-customer-secret-'.padEnd(64, 'B');
  process.env['MFA_ENC_KEY'] = 'a'.repeat(64);
  process.env['IMPERSONATION_TICKET_TTL_SECONDS'] = '60';
  process.env['CAPTCHA_PROVIDER'] = 'test';
  process.env['LOGIN_MAX_FAILURES'] = '5';
  process.env['APPROVAL_TTL_MINUTES'] = '60';
  // Generous, not off: the limiter still runs on every limited route, so a test
  // that breaks it breaks here too. The rate-limit test tightens these itself.
  process.env['RATE_LIMIT_AUTH_MAX'] = process.env['RATE_LIMIT_AUTH_MAX'] ?? '100000';
  process.env['RATE_LIMIT_REPORT_MAX'] = process.env['RATE_LIMIT_REPORT_MAX'] ?? '100000';
}

applyTestEnv();

import { API_PREFIX, createApp } from '../../src/app';
import { closePools, control, main } from '../../src/db/pool';
import { migrateUp } from '../../src/db/migrator';
import { seedCatalogue } from '../../src/db/seed';
import { exec, one } from '../../src/db/query';
import { hashPassword } from '../../src/services/admins';

export async function rootConnection(): Promise<mysql.Connection> {
  return mysql.createConnection({
    host: TEST_DB.host,
    port: TEST_DB.port,
    user: TEST_DB.user,
    password: TEST_DB.password,
    multipleStatements: true,
  });
}

/** Drops and recreates both schemas, then migrates and seeds. */
export async function resetDatabases(): Promise<void> {
  const conn = await rootConnection();
  await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB.control}\``);
  await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB.mainDb}\``);
  await conn.query(`CREATE DATABASE \`${TEST_DB.control}\` CHARACTER SET utf8mb4`);
  await conn.query(`CREATE DATABASE \`${TEST_DB.mainDb}\` CHARACTER SET utf8mb4`);

  // A stand-in for the two existing tables this lane touches, so the real
  // migrations-main ALTER runs against a table of the right shape.
  await conn.query(`
    CREATE TABLE \`${TEST_DB.mainDb}\`.companies (
      id INT NOT NULL AUTO_INCREMENT,
      uuid CHAR(36) NOT NULL,
      name VARCHAR(190) NOT NULL,
      db_name VARCHAR(190) NULL,
      website_uuid CHAR(36) NULL,
      credits DECIMAL(12,4) NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME NULL,
      PRIMARY KEY (id), UNIQUE KEY uq_companies_uuid (uuid)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await conn.query(`
    CREATE TABLE \`${TEST_DB.mainDb}\`.admins (
      id INT NOT NULL AUTO_INCREMENT,
      uuid CHAR(36) NOT NULL,
      email VARCHAR(190) NOT NULL,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await conn.end();

  await migrateUp('control');
  await migrateUp('main');
  await seedCatalogue();
}

export interface TestServer {
  base: string;
  server: Server;
  stop: () => Promise<void>;
}

export async function startServer(): Promise<TestServer> {
  const { app } = createApp();
  return new Promise<TestServer>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      resolve({
        base: `http://127.0.0.1:${address.port}${API_PREFIX}`,
        server,
        stop: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

export async function shutdown(): Promise<void> {
  await closePools();
}

export interface ApiResponse<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
}

export async function call<T = Record<string, unknown>>(
  server: TestServer,
  method: string,
  path: string,
  options: { token?: string | null; body?: unknown; headers?: Record<string, string> } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...options.headers };
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  const res = await fetch(`${server.base}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  let body: unknown = null;
  const text = await res.text();
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: res.status, headers: res.headers, body: body as T };
}

export interface TestAdmin {
  uuid: string;
  email: string;
  password: string;
  token: string;
}

export async function createAdmin(input: {
  email: string;
  roleKey: string;
  scopeKind?: 'all' | 'organisation' | 'company';
  companyUuids?: string[];
  organisationUuids?: string[];
  includesFuture?: boolean;
  expiresAt?: Date | null;
}): Promise<{ uuid: string; email: string; password: string }> {
  const uuid = randomUUID();
  const password = `Pa55word-${randomUUID().slice(0, 8)}!`;
  await exec(
    control(),
    `INSERT INTO admin_user (uuid, email, full_name, password_hash, status) VALUES (?,?,?,?, 'active')`,
    [uuid, input.email.toLowerCase(), input.email, await hashPassword(password)],
  );
  const role = await one<{ uuid: string } & mysql.RowDataPacket>(
    control(),
    'SELECT uuid FROM admin_role WHERE role_key = ?',
    [input.roleKey],
  );
  if (role === null) throw new Error(`role ${input.roleKey} is not seeded`);
  await exec(
    control(),
    `INSERT INTO admin_grant (uuid, admin_user_uuid, role_uuid, scope_kind, scope_organisations,
       scope_companies, includes_future, granted_by, granted_at, expires_at)
     VALUES (?,?,?,?,?,?,?,?,NOW(),?)`,
    [
      randomUUID(),
      uuid,
      role.uuid,
      input.scopeKind ?? 'all',
      JSON.stringify(input.organisationUuids ?? []),
      JSON.stringify(input.companyUuids ?? []),
      input.includesFuture === false ? 0 : 1,
      uuid,
      input.expiresAt ?? null,
    ],
  );
  return { uuid, email: input.email.toLowerCase(), password };
}

export async function signIn(
  server: TestServer,
  who: { email: string; password: string },
): Promise<string> {
  const res = await call<{ data: { token: string } }>(server, 'POST', '/auth/login', {
    body: { email: who.email, password: who.password, captcha_token: TEST_CAPTCHA_TOKEN },
  });
  if (res.status !== 200) {
    throw new Error(`sign-in for ${who.email} failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data.token;
}

export async function makeAdminAndSignIn(
  server: TestServer,
  input: Parameters<typeof createAdmin>[0],
): Promise<TestAdmin> {
  const created = await createAdmin(input);
  const token = await signIn(server, created);
  return { ...created, token };
}

export async function createCompany(input: {
  name: string;
  organisationUuid?: string | null;
  dbName?: string | null;
}): Promise<string> {
  const uuid = randomUUID();
  await exec(
    main(),
    'INSERT INTO companies (uuid, name, db_name, website_uuid) VALUES (?,?,?,?)',
    [uuid, input.name, input.dbName ?? null, input.organisationUuid ?? null],
  );
  return uuid;
}

/** Waits for the audit row a request wrote; it is written on response finish. */
export async function auditFor(requestId: string, attempts = 40): Promise<mysql.RowDataPacket | null> {
  for (let i = 0; i < attempts; i += 1) {
    const row = await one(control(), 'SELECT * FROM admin_action_audit WHERE request_id = ?', [requestId]);
    if (row !== null) return row;
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
}

export async function auditCount(): Promise<number> {
  const row = await one<{ c: number } & mysql.RowDataPacket>(
    control(),
    'SELECT COUNT(*) AS c FROM admin_action_audit',
  );
  return Number(row?.c ?? 0);
}

export { control, main, exec, one };
