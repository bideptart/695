// L4's fixture: 100 synthetic companies, each with a month of usage, so the
// invoice run has every company on the platform to bill at once.
//
// HOST: throwaway container on 127.0.0.1 only. Refuses anything else.
// Nothing here is a real company, a real number or a real call.

import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';

const HOST = process.env.DB_HOST ?? '127.0.0.1';
const PORT = Number(process.env.DB_PORT ?? 33621);
const MAIN = process.env.DB_MAIN_NAME ?? 'mycountrymobile_db_pa10';
const COMPANIES = Number(process.env.PA10_L4_COMPANIES ?? 100);
const CALLS_EACH = Number(process.env.PA10_L4_CALLS ?? 120);
const MONTH = process.env.PA10_L4_MONTH ?? '2026-08';

if (!['127.0.0.1', 'localhost'].includes(HOST) || PORT === 3306) {
  throw new Error(`refusing to seed ${HOST}:${PORT}`);
}

const db = await mysql.createConnection({
  host: HOST, port: PORT, user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
});

// The companies table scripts/proof-setup.ts builds is narrower than the one
// platform-api's own invoice tests build: the legacy price source reads
// c.licenses, c.plan_duration and c.plan_status, and the proof fixture has
// none of them. Without these three lines the invoice run fails 102 times out
// of 102 with "Unknown column 'c.licenses' in 'field list'". Reported as
// PA10-F8 - two fixtures of the same table disagree - and worked around here
// so L4 measures the run rather than the fixture.
const cols = await db.query(`SHOW COLUMNS FROM \`${MAIN}\`.companies`)
  .then(([r]) => new Set(r.map((c) => c.Field)));
// One ALTER per column: plan_status is already there and licenses is not, so
// a single combined ALTER fails on the duplicate and adds none of them.
for (const [name, ddl] of [
  ['licenses', 'INT NOT NULL DEFAULT 1'],
  ['plan_duration', 'INT NULL DEFAULT 1'],
  ['plan_status', "VARCHAR(2) NULL DEFAULT 'A'"],
]) {
  if (!cols.has(name)) {
    await db.query(`ALTER TABLE \`${MAIN}\`.companies ADD COLUMN \`${name}\` ${ddl}`);
    process.stderr.write(`added companies.${name} to the fixture\n`);
  }
}

// The invoice run also reads three tables the proof fixture does not create.
// Shapes copied from the repo's own pa7 harness (tests/integration/pa7-support.ts,
// which states they came from the Sequelize models running on 181). Left empty:
// the point of L4 is the run's timing and its idempotency, not addon pricing.
const EXTRA = {
  company_addons: `(
    id INT NOT NULL AUTO_INCREMENT, uuid VARCHAR(36) NOT NULL,
    company_uuid VARCHAR(36) NOT NULL, addon_id VARCHAR(36) NOT NULL,
    name VARCHAR(120) NOT NULL, qty INT NOT NULL DEFAULT 1,
    unit_price DECIMAL(15,2) NOT NULL DEFAULT 0, setup_fee DECIMAL(15,2) NOT NULL DEFAULT 0,
    per VARCHAR(20) NULL, status ENUM('ACTIVE','CANCELLED','ENDED') NOT NULL DEFAULT 'ACTIVE',
    starts_at DATE NULL, ends_at DATE NULL, PRIMARY KEY (id))`,
  did_numbers: `(
    id INT UNSIGNED NOT NULL AUTO_INCREMENT, uuid VARCHAR(36) NOT NULL,
    company_uuid VARCHAR(36) NULL, did_number VARCHAR(30) NULL, did_country VARCHAR(10) NULL,
    monthly_cost DECIMAL(10,2) NOT NULL DEFAULT 0, buy_date DATE NULL,
    status ENUM('A','D') NOT NULL DEFAULT 'A', deleted_at DATETIME NULL, PRIMARY KEY (id))`,
  billings: `(
    id INT NOT NULL AUTO_INCREMENT, uuid VARCHAR(36) NOT NULL, bill_no VARCHAR(16) NULL,
    company_uuid VARCHAR(36) NULL, plan_uuid VARCHAR(36) NOT NULL DEFAULT '0',
    type VARCHAR(30) NULL, mode VARCHAR(30) NULL, amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    status ENUM('Completed','Pending','Processing','Failed','Cancel','Refunded') NOT NULL DEFAULT 'Pending',
    tax_calculation_id VARCHAR(255) NULL, tax_amount DECIMAL(10,2) NULL DEFAULT 0,
    tax_percentage DECIMAL(5,2) NULL DEFAULT 0, tax_detail JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id), KEY k_company (company_uuid, created_at))`,
  payment_webhooks: `(
    id INT NOT NULL AUTO_INCREMENT, event_id VARCHAR(190) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id))`,
};
for (const [table, ddl] of Object.entries(EXTRA)) {
  await db.query(`CREATE TABLE IF NOT EXISTS \`${MAIN}\`.\`${table}\` ${ddl}
                  ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

const [[{ plan_uuid: planUuid } = {}]] = await db.query(
  `SELECT uuid AS plan_uuid FROM \`${MAIN}\`.plans LIMIT 1`).catch(() => [[{}]]);

const started = Date.now();
let calls = 0;
for (let i = 0; i < COMPANIES; i += 1) {
  const uuid = randomUUID();
  await db.execute(
    `INSERT INTO \`${MAIN}\`.companies (uuid, name, website_uuid, plan_uuid, credits)
     VALUES (?,?,?,?,?)`,
    [uuid, `PA10 L4 Company ${String(i + 1).padStart(3, '0')}`, randomUUID(),
     planUuid ?? null, 100],
  );
  // One month of calls, spread across the days, in batches so this stays quick.
  const rows = [];
  for (let c = 0; c < CALLS_EACH; c += 1) {
    const day = String((c % 28) + 1).padStart(2, '0');
    const hh = String(c % 24).padStart(2, '0');
    rows.push([
      `mcm_l4_${i}`, i * 100000 + c, randomUUID(), uuid, planUuid ?? null,
      `${MONTH}-${day} ${hh}:00:00`, 'outbound', '4479000000' + (c % 100),
      'GB', 'mobile', 'chargeable', 60 + (c % 90), 60 + (c % 90),
      ((60 + (c % 90)) / 60).toFixed(2), '0.0120', '0.00',
      (((60 + (c % 90)) / 60) * 0.012).toFixed(4), 'report',
    ]);
    calls += 1;
  }
  await db.query(
    `INSERT INTO \`${MAIN}\`.usage_meter
       (db_name, call_history_id, xml_cdr_uuid, company_uuid, plan_uuid, start_stamp,
        direction, destination, iso2, dest_type, klass, billsec, billed_sec, minutes,
        rate, covered_min, would_charge, mode)
     VALUES ?`, [rows]);
}

const [[{ n: companies }]] = await db.query(
  `SELECT COUNT(*) n FROM \`${MAIN}\`.companies WHERE deleted_at IS NULL`);
const [[{ n: usage }]] = await db.query(
  `SELECT COUNT(*) n FROM \`${MAIN}\`.usage_meter`);

process.stdout.write(
  `seeded ${COMPANIES} companies and ${calls} usage rows in ` +
  `${((Date.now() - started) / 1000).toFixed(1)}s; ` +
  `companies now ${companies}, usage_meter rows ${usage}; month=${MONTH}\n`);
await db.end();
