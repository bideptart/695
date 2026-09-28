// PA-7 test support. Adds the main-database tables this lane reads to the
// schema that PA-1's harness creates, without touching that harness, which
// sibling lanes also use.
//
// Container: pa-test-int on 127.0.0.1:33620, on host 215. Never 181, never
// ucaas-mysql, never c12-rehearsal.

process.env['PA_TEST_DB_PORT'] = process.env['PA_TEST_DB_PORT'] ?? '33620';

import { randomUUID } from 'node:crypto';
import {
  createAdmin,
  createCompany,
  exec,
  main,
  resetDatabases,
  rootConnection,
  TEST_DB,
} from './harness';
import { resetColumnCacheForTests } from '../../src/modules/invoices/service';
import { setNotifier, OutboxNotifier } from '../../src/modules/dunning/notifier';
import { FakePaymentProvider, setProviderForTests } from '../../src/modules/payments/provider';
import { registerPriceSource } from '../../src/modules/invoices/price-source';
import { registerExternalTaxCalculator } from '../../src/modules/invoices/tax';
import { setFaultHookForTests } from '../../src/modules/invoices/run';

export const PA7_PORT = 33620;
export const PA7_HOST_NOTE = 'throwaway mysql:8.0 container pa-test-int on 127.0.0.1:33620, host 215';

/**
 * The shapes below are taken from what runs on 181: the Sequelize models in
 * default-api (billings, did_numbers, company_addons), the mysqldump --no-data
 * fixture the metering lane took (companies, plans, usage_meter), and lane
 * PA-4's schema/004 (company_billing_mode, wallet_transaction). DDL only.
 */
export async function resetForPa7(): Promise<void> {
  await resetDatabases();
  resetColumnCacheForTests();
  setNotifier(new OutboxNotifier());
  setProviderForTests(new FakePaymentProvider());
  registerPriceSource(null);
  registerExternalTaxCalculator(null);
  setFaultHookForTests(null);

  const conn = await rootConnection();
  const db = TEST_DB.mainDb;

  await conn.query(`ALTER TABLE \`${db}\`.companies
    ADD COLUMN plan_uuid VARCHAR(36) NULL,
    ADD COLUMN plan_duration INT NOT NULL DEFAULT 1,
    ADD COLUMN licenses INT NOT NULL DEFAULT 1,
    ADD COLUMN plan_status ENUM('ACTIVE','EXPIRED','INACTIVE') NULL DEFAULT 'ACTIVE'`);

  await conn.query(`CREATE TABLE \`${db}\`.plans (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    uuid VARCHAR(36) NULL,
    plan_name VARCHAR(50) NULL,
    cost JSON NULL,
    status ENUM('A','D') NOT NULL DEFAULT 'A',
    deleted_at DATETIME NULL,
    PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await conn.query(`CREATE TABLE \`${db}\`.company_addons (
    id INT NOT NULL AUTO_INCREMENT,
    uuid VARCHAR(36) NOT NULL,
    company_uuid VARCHAR(36) NOT NULL,
    addon_id VARCHAR(36) NOT NULL,
    name VARCHAR(120) NOT NULL,
    qty INT NOT NULL DEFAULT 1,
    unit_price DECIMAL(15,2) NOT NULL DEFAULT 0,
    setup_fee DECIMAL(15,2) NOT NULL DEFAULT 0,
    per VARCHAR(20) NULL,
    status ENUM('ACTIVE','CANCELLED','ENDED') NOT NULL DEFAULT 'ACTIVE',
    starts_at DATE NULL,
    ends_at DATE NULL,
    PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await conn.query(`CREATE TABLE \`${db}\`.did_numbers (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    uuid VARCHAR(36) NOT NULL,
    company_uuid VARCHAR(36) NULL,
    did_number VARCHAR(30) NULL,
    did_country VARCHAR(10) NULL,
    monthly_cost DECIMAL(10,2) NOT NULL DEFAULT 0,
    buy_date DATE NULL,
    status ENUM('A','D') NOT NULL DEFAULT 'A',
    deleted_at DATETIME NULL,
    PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await conn.query(`CREATE TABLE \`${db}\`.usage_meter (
    id BIGINT NOT NULL AUTO_INCREMENT,
    db_name VARCHAR(64) NOT NULL,
    service VARCHAR(8) NULL DEFAULT 'CALL',
    call_history_id BIGINT NULL,
    source_id VARCHAR(64) NULL,
    company_uuid VARCHAR(36) NULL,
    plan_uuid VARCHAR(36) NULL,
    start_stamp DATETIME NULL,
    direction VARCHAR(10) NULL,
    destination VARCHAR(32) NULL,
    klass VARCHAR(14) NOT NULL,
    minutes DECIMAL(10,2) NOT NULL DEFAULT 0,
    units DECIMAL(12,2) NOT NULL DEFAULT 0,
    unit_kind VARCHAR(8) NULL DEFAULT 'MINUTE',
    rate DECIMAL(10,4) NULL,
    covered_min DECIMAL(10,2) NOT NULL DEFAULT 0,
    covered_units DECIMAL(12,2) NOT NULL DEFAULT 0,
    would_charge DECIMAL(10,4) NULL,
    mode VARCHAR(8) NOT NULL DEFAULT 'report',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);

  await conn.query(`CREATE TABLE \`${db}\`.billings (
    id INT NOT NULL AUTO_INCREMENT,
    uuid VARCHAR(36) NOT NULL,
    bill_no VARCHAR(16) NULL,
    company_uuid VARCHAR(36) NULL,
    plan_uuid VARCHAR(36) NOT NULL DEFAULT '0',
    type VARCHAR(30) NULL,
    mode VARCHAR(30) NULL,
    amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    status ENUM('Completed','Pending','Processing','Failed','Cancel','Refunded') NOT NULL DEFAULT 'Pending',
    tax_calculation_id VARCHAR(255) NULL,
    tax_amount DECIMAL(10,2) NULL DEFAULT 0,
    tax_percentage DECIMAL(5,2) NULL DEFAULT 0,
    tax_detail JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id), KEY k_company (company_uuid, created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await conn.query(`CREATE TABLE \`${db}\`.payment_webhooks (
    id INT NOT NULL AUTO_INCREMENT,
    event_id VARCHAR(190) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Lane PA-4's tables, reproduced byte-for-byte from metering/schema/004.
  await conn.query(`CREATE TABLE \`${db}\`.company_billing_mode (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    company_uuid VARCHAR(36) NOT NULL,
    mode VARCHAR(8) NOT NULL DEFAULT 'report',
    enabled_by VARCHAR(36) NULL,
    approved_by VARCHAR(36) NULL,
    enabled_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_company_billing_mode (company_uuid)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await conn.query(`CREATE TABLE \`${db}\`.wallet_transaction (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    company_uuid VARCHAR(36) NOT NULL,
    kind VARCHAR(16) NOT NULL,
    amount_micros BIGINT NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    idempotency_key VARCHAR(64) NOT NULL,
    ref VARCHAR(64) NULL,
    reason VARCHAR(255) NULL,
    created_by VARCHAR(36) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_idempotency (idempotency_key),
    KEY k_company (company_uuid, created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await conn.end();
}

export interface SeededCompany {
  companyUuid: string;
  planUuid: string;
  organisationUuid: string;
}

/** A company on a monthly plan, priced the way default-api prices one. */
export async function seedCompanyOnPlan(input: {
  name: string;
  organisationUuid?: string;
  monthlyPrice?: number;
  licenses?: number;
  planDurationMonths?: number;
  discountPrice?: number | null;
  credits?: number;
}): Promise<SeededCompany> {
  const organisationUuid = input.organisationUuid ?? randomUUID();
  const companyUuid = await createCompany({ name: input.name, organisationUuid });
  const planUuid = randomUUID();
  const label =
    input.planDurationMonths === 12
      ? 'YEARLY'
      : input.planDurationMonths === 6
        ? 'HALF-YEARLY'
        : input.planDurationMonths === 3
          ? 'QUARTERLY'
          : 'MONTHLY';

  await exec(
    main(),
    'INSERT INTO plans (uuid, plan_name, cost) VALUES (?,?,?)',
    [
      planUuid,
      `${input.name} plan`,
      JSON.stringify([
        {
          type: label,
          original_price: input.monthlyPrice ?? 25,
          discount_price: input.discountPrice ?? null,
          discount_enabled: input.discountPrice != null,
        },
      ]),
    ],
  );

  await exec(
    main(),
    'UPDATE companies SET plan_uuid = ?, plan_duration = ?, licenses = ?, credits = ? WHERE uuid = ?',
    [
      planUuid,
      input.planDurationMonths ?? 1,
      input.licenses ?? 1,
      input.credits ?? 0,
      companyUuid,
    ],
  );

  return { companyUuid, planUuid, organisationUuid };
}

export async function seedAddon(input: {
  companyUuid: string;
  name: string;
  qty: number;
  unitPrice: number;
}): Promise<string> {
  const uuid = randomUUID();
  await exec(
    main(),
    `INSERT INTO company_addons (uuid, company_uuid, addon_id, name, qty, unit_price, per, status)
     VALUES (?,?,?,?,?,?, 'month', 'ACTIVE')`,
    [uuid, input.companyUuid, randomUUID(), input.name, input.qty, input.unitPrice],
  );
  return uuid;
}

export async function seedDid(input: {
  companyUuid: string;
  number: string;
  monthlyCost: number;
}): Promise<string> {
  const uuid = randomUUID();
  await exec(
    main(),
    `INSERT INTO did_numbers (uuid, company_uuid, did_number, did_country, monthly_cost, buy_date, status)
     VALUES (?,?,?, 'US', ?, '2020-01-01', 'A')`,
    [uuid, input.companyUuid, input.number, input.monthlyCost],
  );
  return uuid;
}

export async function seedUsage(input: {
  companyUuid: string;
  startStamp: string;
  klass: string;
  minutes: number;
  wouldCharge: number;
  mode?: 'report' | 'charged';
  service?: string;
}): Promise<void> {
  await exec(
    main(),
    `INSERT INTO usage_meter
       (db_name, service, call_history_id, source_id, company_uuid, start_stamp, direction,
        destination, klass, minutes, units, rate, would_charge, mode)
     VALUES ('tenant_test', ?, ?, ?, ?, ?, 'Outbound', '441234', ?, ?, ?, 0.02, ?, ?)`,
    [
      input.service ?? 'CALL',
      Math.floor(Math.random() * 1_000_000),
      randomUUID(),
      input.companyUuid,
      input.startStamp,
      input.klass,
      input.minutes,
      input.minutes,
      input.wouldCharge,
      input.mode ?? 'report',
    ],
  );
}

export async function seedBilling(input: {
  companyUuid: string;
  status: 'Completed' | 'Failed' | 'Pending' | 'Refunded';
  totalAmount: number;
  type?: string;
  taxPercentage?: number | null;
  createdAt?: string;
}): Promise<string> {
  const uuid = randomUUID();
  await exec(
    main(),
    `INSERT INTO billings
       (uuid, company_uuid, plan_uuid, type, mode, amount, total_amount, status,
        tax_calculation_id, tax_percentage, created_at)
     VALUES (?,?, '0', ?, 'Credit Card', ?, ?, ?, ?, ?, ?)`,
    [
      uuid,
      input.companyUuid,
      input.type ?? 'Plan Payment',
      input.totalAmount,
      input.totalAmount,
      input.status,
      input.taxPercentage == null ? null : `taxcalc_${uuid.slice(0, 8)}`,
      input.taxPercentage ?? null,
      input.createdAt ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
    ],
  );
  return uuid;
}

export { createAdmin, createCompany };
export * from './harness';
