// PA-10 seeding. Creates the administrators, grants and companies the harness
// needs, on top of the stack platform-api's own scripts/proof-setup.ts builds.
//
// HOST: 134.119.214.215 (215), throwaway container on 127.0.0.1 only. It
// refuses any other host and refuses port 3306, the same way proof-setup.ts
// does, so a mistyped port cannot reach a real database.
//
// It writes nothing to 104.194.8.181 and imports nothing from the lane repos:
// it speaks SQL and signs its own tokens, so it cannot be accused of proving
// the gate with the gate's own helpers.
//
// Output: one JSON object on stdout.

import { randomUUID, createHash } from 'node:crypto';
import mysql from 'mysql2/promise';
import jwt from 'jsonwebtoken';

const HOST = process.env.DB_HOST ?? '127.0.0.1';
const PORT = Number(process.env.DB_PORT ?? 33621);
const USER = process.env.DB_USER ?? 'root';
const PASSWORD = process.env.DB_PASSWORD ?? '';
const CONTROL = process.env.DB_CONTROL_NAME ?? 'mcm_control_pa10';
const MAIN = process.env.DB_MAIN_NAME ?? 'mycountrymobile_db_pa10';
const ADMIN_SECRET = process.env.ADMIN_JWT_SECRET ?? '';
const CUSTOMER_SECRET = process.env.JWT_SECRET ?? '';

if (!['127.0.0.1', 'localhost'].includes(HOST) || PORT === 3306) {
  throw new Error(`refusing to seed ${HOST}:${PORT}. Throwaway container on 127.0.0.1 only.`);
}

const db = await mysql.createConnection({
  host: HOST, port: PORT, user: USER, password: PASSWORD, multipleStatements: false,
});

const q = (sql, args = []) => db.execute(sql, args);
const roleUuid = async (key) => {
  const [rows] = await db.execute(`SELECT uuid FROM \`${CONTROL}\`.admin_role WHERE role_key = ?`, [key]);
  if (rows.length === 0) throw new Error(`role ${key} is not seeded - run proof-setup.ts first`);
  return rows[0].uuid;
};

// A password hash the service will never check: nothing here logs in with a
// password. Recorded so a reader does not mistake it for a real credential.
const UNUSED_HASH = '$argon2id$v=19$m=65536,t=3,p=4$' + createHash('sha256').update('pa10-never-used').digest('base64');

async function admin(email, roleKey, scopeKind, companyUuids, opts = {}) {
  const uuid = randomUUID();
  await q(
    `INSERT INTO \`${CONTROL}\`.admin_user (uuid, email, full_name, password_hash, status)
     VALUES (?,?,?,?,?)`,
    [uuid, email, email, UNUSED_HASH, opts.status ?? 'active'],
  );
  await q(
    `INSERT INTO \`${CONTROL}\`.admin_grant
       (uuid, admin_user_uuid, role_uuid, scope_kind, scope_organisations, scope_companies,
        includes_future, granted_by, granted_at)
     VALUES (?,?,?,?,?,?,?,?,NOW())`,
    [randomUUID(), uuid, await roleUuid(roleKey), scopeKind, '[]',
     JSON.stringify(companyUuids ?? []), scopeKind === 'all' ? 1 : 0, uuid],
  );
  const sid = randomUUID();
  const now = new Date();
  const expires = new Date(now.getTime() + 8 * 3600 * 1000);
  await q(
    `INSERT INTO \`${CONTROL}\`.admin_session
       (uuid, admin_user_uuid, issued_at, expires_at, last_reauth_at, mfa_passed, ip, user_agent)
     VALUES (?,?,?,?,?,1,'127.0.0.1','pa10-harness')`,
    [sid, uuid, now, expires, now],
  );
  const token = jwt.sign(
    { sid, email, mfa: true }, ADMIN_SECRET,
    { algorithm: 'HS256', subject: uuid, audience: 'mcm-platform', issuer: 'platform-api', expiresIn: '8h' },
  );
  return { uuid, email, sid, token };
}

// ------------------------------------------------------------ company B
// Company A, its plan and its invoice come from proof-setup.ts. B is this
// file's job: the "other tenant" every S1 attempt is aimed at.
const companyB = randomUUID();
const organisationB = randomUUID();
await q(
  `INSERT INTO \`${MAIN}\`.companies (uuid, name, website_uuid) VALUES (?, 'PA10 Other Tenant', ?)`,
  [companyB, organisationB],
);

const [aRows] = await db.execute(
  `SELECT uuid, website_uuid FROM \`${MAIN}\`.companies WHERE name = 'Proof Company' LIMIT 1`,
);
if (aRows.length === 0) throw new Error("company A is missing - run scripts/proof-setup.ts first");
const companyA = aRows[0].uuid;
const organisationA = aRows[0].website_uuid;

// An invoice for B, matching A's shape and staying under the two-person bound
// of 50,000,000 micros so credit.issue answers 200 rather than 202.
const invoiceB = randomUUID();
await q(
  `INSERT INTO \`${CONTROL}\`.invoice
     (uuid, company_uuid, organisation_uuid, period_start, period_end, status,
      currency, subtotal_micros, tax_micros, total_micros, amount_due_micros,
      invoice_number, issued_at, due_at)
   VALUES (?,?,?, '2026-08-01','2026-08-31','issued','USD',
           20000000, 0, 20000000, 20000000, 'INV-PA10-B-000001', NOW(), DATE_ADD(NOW(), INTERVAL 14 DAY))`,
  [invoiceB, companyB, organisationB],
);
const [invA] = await db.execute(
  `SELECT uuid FROM \`${CONTROL}\`.invoice WHERE company_uuid = ? ORDER BY id LIMIT 1`, [companyA],
);

// ------------------------------------------------- the attackers and controls
// Every "attack" identity is scoped to company A and aimed at company B.
// Every "control" identity is the same role over everything, so a 403 can be
// told apart from a broken endpoint.
const out = {
  company_a: companyA, organisation_a: organisationA,
  company_b: companyB, organisation_b: organisationB,
  invoice_a: invA.length ? invA[0].uuid : null,
  invoice_b: invoiceB,

  scoped_finance:    await admin('pa10-scoped-finance@example.test',    'finance',    'company', [companyA]),
  scoped_l1:         await admin('pa10-scoped-l1@example.test',         'support_l1', 'company', [companyA]),
  scoped_l2:         await admin('pa10-scoped-l2@example.test',         'support_l2', 'company', [companyA]),
  scoped_compliance: await admin('pa10-scoped-compliance@example.test', 'compliance', 'company', [companyA]),

  all_finance:    await admin('pa10-all-finance@example.test',    'finance',    'all', []),
  all_l1:         await admin('pa10-all-l1@example.test',         'support_l1', 'all', []),
  all_l2:         await admin('pa10-all-l2@example.test',         'support_l2', 'all', []),
  all_compliance: await admin('pa10-all-compliance@example.test', 'compliance', 'all', []),
  all_owner:      await admin('pa10-all-owner@example.test',      'platform_owner', 'all', []),
};

// ------------------------------------------------------- the forged tokens
// S2 and S4 need four kinds of token that must each be refused. They are built
// here, with the same claims a real one carries, so the only difference under
// test is the one named.
const anyAdmin = out.all_owner;
out.token_customer_secret = jwt.sign(
  { sid: anyAdmin.sid, email: anyAdmin.email, mfa: true }, CUSTOMER_SECRET,
  { algorithm: 'HS256', subject: anyAdmin.uuid, audience: 'mcm-platform', issuer: 'platform-api', expiresIn: '8h' },
);
out.token_expired = jwt.sign(
  { sid: anyAdmin.sid, email: anyAdmin.email, mfa: true }, ADMIN_SECRET,
  { algorithm: 'HS256', subject: anyAdmin.uuid, audience: 'mcm-platform', issuer: 'platform-api', expiresIn: '-1h' },
);
out.token_wrong_aud = jwt.sign(
  { sid: anyAdmin.sid, email: anyAdmin.email, mfa: true }, ADMIN_SECRET,
  { algorithm: 'HS256', subject: anyAdmin.uuid, audience: 'mcm-customer', issuer: 'platform-api', expiresIn: '8h' },
);
// A customer-shaped token: what default-api issues, signed with JWT_SECRET.
out.token_customer_shape = jwt.sign(
  { uuid: randomUUID(), company_uuid: companyB, email: 'customer@example.test' }, CUSTOMER_SECRET,
  { algorithm: 'HS256', expiresIn: '1h' },
);
// The none-algorithm forgery, the oldest JWT trick there is.
out.token_alg_none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  + '.' + Buffer.from(JSON.stringify({ sub: anyAdmin.uuid, sid: anyAdmin.sid, email: anyAdmin.email,
      mfa: true, aud: 'mcm-platform', iss: 'platform-api', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')
  + '.';

process.stdout.write(JSON.stringify(out) + '\n');
await db.end();
