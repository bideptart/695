#!/usr/bin/env node
// Prepares the proof stack and prints the tokens the proof script uses.
// Writes to the throwaway container only; it refuses any other host.

import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { closePools, control, main } from '../src/db/pool';
import { config } from '../src/config/env';
import { exec, one } from '../src/db/query';
import { migrateUp } from '../src/db/migrator';
import { seedCatalogue } from '../src/db/seed';
import { hashPassword } from '../src/services/admins';
import { createMainFixtures } from '../tests/fixtures/pa6-main-schema';
import { createSession } from '../src/services/sessions';
import { mintPlatformToken } from '../src/services/tokens';

const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost']);

async function makeAdmin(email: string, roleKey: string): Promise<{ uuid: string; token: string }> {
  const uuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO admin_user (uuid, email, full_name, password_hash, status) VALUES (?,?,?,?, 'active')`,
    [uuid, email, email, await hashPassword(`proof-${randomUUID()}`)],
  );
  const role = await one<{ uuid: string } & import('mysql2/promise').RowDataPacket>(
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
  const session = await createSession({
    adminUuid: uuid,
    ip: '127.0.0.1',
    userAgent: 'proof-w2.1',
    mfaPassed: true,
  });
  const { token } = mintPlatformToken({
    adminUuid: uuid,
    sessionUuid: session.uuid,
    email,
    mfaPassed: true,
  });
  return { uuid, token };
}

async function run(): Promise<void> {
  const db = config().db;
  if (!ALLOWED_HOSTS.has(db.host) || db.port === 3306) {
    throw new Error(
      `refusing to prepare a proof stack on ${db.host}:${db.port}. ` +
        'This script only writes to the throwaway container on 127.0.0.1.',
    );
  }

  // Start from nothing, so the audit chain begins at its genesis. This runs on a
  // connection with no database selected, because neither exists yet.
  const root = await mysql.createConnection({
    host: db.host,
    port: db.port,
    user: db.user,
    password: db.password,
  });
  await root.query(`DROP DATABASE IF EXISTS \`${db.controlDatabase}\``);
  await root.query(`DROP DATABASE IF EXISTS \`${db.mainDatabase}\``);
  await root.query(`CREATE DATABASE \`${db.mainDatabase}\` CHARACTER SET utf8mb4`);
  await root.end();

  await exec(
    main(),
    `CREATE TABLE \`${db.mainDatabase}\`.companies (
       id INT NOT NULL AUTO_INCREMENT, uuid CHAR(36) NOT NULL, name VARCHAR(190) NOT NULL,
       db_name VARCHAR(190) NULL, website_uuid CHAR(36) NULL, credits DECIMAL(12,4) NULL DEFAULT 0,
       created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at DATETIME NULL,
       PRIMARY KEY (id), UNIQUE KEY uq_companies_uuid (uuid)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  );
  await exec(
    main(),
    `CREATE TABLE \`${db.mainDatabase}\`.admins (
       id INT NOT NULL AUTO_INCREMENT, uuid CHAR(36) NOT NULL, email VARCHAR(190) NOT NULL,
       PRIMARY KEY (id)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  );
  const legacyAdmin = randomUUID();
  await exec(main(), `INSERT INTO \`${db.mainDatabase}\`.admins (uuid, email) VALUES (?,?)`, [
    legacyAdmin,
    'legacy-admin@proof.local',
  ]);

  // The existing tables lanes PA-6 and PA-7 read, in the shapes measured on 181.
  const fixtures = await mysql.createConnection({
    host: db.host,
    port: db.port,
    user: db.user,
    password: db.password,
    multipleStatements: false,
  });
  await createMainFixtures(fixtures, db.mainDatabase);
  await fixtures.end();

  await migrateUp('control');
  await migrateUp('main');
  await seedCatalogue();

  const owner = await makeAdmin('proof-owner@example.test', 'platform_owner');
  const l1 = await makeAdmin('proof-l1@example.test', 'support_l1');

  // W2.1 asks for a genuine 200 from a platform_owner on /plan/upsert,
  // /rate/insert and the invoice void. Each of those needs something real to
  // act on, so the proof stack carries one of each: a rate card with a DRAFT
  // version (a published one is immutable, which is the point of it), a plan,
  // and an issued invoice.
  const cardUuid = randomUUID();
  const cardVersionUuid = randomUUID();
  await exec(
    main(),
    `INSERT INTO ratecards (uuid, name, service, type, total_rates) VALUES (?, 'Proof Sell', 'CALL', 'Sell', 0)`,
    [cardUuid],
  );
  await exec(
    control(),
    `INSERT INTO rate_card_version
       (uuid, card_uuid, card_type, service, version_no, status, first_block_sec, next_block_sec, rounding, currency)
     VALUES (?,?, 'Sell', 'CALL', 1, 'draft', 60, 60, 'up', 'USD')`,
    [cardVersionUuid, cardUuid],
  );

  const planUuid = randomUUID();
  await exec(
    main(),
    `INSERT INTO plans (uuid, plan_name, cost, status) VALUES (?, 'Proof Plan', ?, 'A')`,
    [planUuid, JSON.stringify([{ type: 'MONTHLY', original_price: 20, discount_enabled: false }])],
  );

  const companyUuid = randomUUID();
  const organisationUuid = randomUUID();
  await exec(
    main(),
    `INSERT INTO companies (uuid, name, website_uuid, plan_uuid) VALUES (?, 'Proof Company', ?, ?)`,
    [companyUuid, organisationUuid, planUuid],
  );

  // Draft, then its line, then issue it. Migration 206's guards refuse a line
  // added to an issued invoice and refuse to change one — which is the rule
  // working, and is why the order here matters.
  const invoiceUuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO invoice
       (uuid, company_uuid, organisation_uuid, period_start, period_end, status,
        currency, subtotal_micros, tax_micros, total_micros, amount_due_micros)
     VALUES (?,?,?, '2026-08-01', '2026-08-31', 'draft', 'USD', 20000000, 0, 20000000, 20000000)`,
    [invoiceUuid, companyUuid, organisationUuid],
  );
  await exec(
    control(),
    `INSERT INTO invoice_line
       (uuid, invoice_uuid, line_no, kind, description, quantity, unit, unit_price_micros,
        amount_micros, source_kind, source_ref)
     VALUES (?,?, 1, 'subscription', 'Proof Plan (monthly), 1 licence', 1, 'licence', 20000000,
             20000000, 'plan', ?)`,
    [randomUUID(), invoiceUuid, planUuid],
  );
  await exec(
    control(),
    `UPDATE invoice
        SET status = 'issued', invoice_number = 'INV-PROOF-2026-000001',
            issued_at = NOW(), due_at = DATE_ADD(NOW(), INTERVAL 14 DAY)
      WHERE uuid = ?`,
    [invoiceUuid],
  );

  process.stdout.write(
    JSON.stringify({
      owner_token: owner.token,
      owner_uuid: owner.uuid,
      l1_token: l1.token,
      l1_uuid: l1.uuid,
      legacy_admin_uuid: legacyAdmin,
      plan_uuid: planUuid,
      card_uuid: cardUuid,
      rate_card_version_uuid: cardVersionUuid,
      company_uuid: companyUuid,
      invoice_uuid: invoiceUuid,
    }) + '\n',
  );
}

run()
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => {
    void closePools();
  });
