// PA-6's integration harness, on top of PA-1's.
//
// HOST: 134.119.214.215 ("215"), against the throwaway container pa-test-int on
// 127.0.0.1:33620. Never 104.194.8.181, never ucaas-mysql, never c12-rehearsal.
//
//   PW=$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 20)
//   docker run -d --name pa-test-int -e MYSQL_ROOT_PASSWORD="$PW" \
//     -p 127.0.0.1:33620:3306 mysql:8.0
//   printf '%s' "$PW" > tests/.mysql-password && chmod 600 tests/.mysql-password
//   PA_TEST_DB_PORT=33620 npm run test:integration
//   docker rm -f pa-test-int

import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { TEST_DB, exec, main, one, resetDatabases, rootConnection } from './harness';
import { createMainFixtures } from '../fixtures/pa6-main-schema';
import { createPa4Fixtures, type Pa4SchemaSource } from '../fixtures/pa6-pa4-schema';

/** `one` with a plain shape, so a test does not have to spell out RowDataPacket. */
export async function row1<T>(
  pool: Pool,
  sql: string,
  params: readonly unknown[] = [],
): Promise<(T & RowDataPacket) | null> {
  return one<T & RowDataPacket>(pool, sql, params);
}

export const EVIDENCE_HOST = '134.119.214.215 (215), container pa-test-int on 127.0.0.1:33620';

export interface FixtureState {
  pa4: Pa4SchemaSource;
}

/** Resets both schemas, then adds the existing tables this lane reads. */
export async function resetWithPa6Fixtures(): Promise<FixtureState> {
  await resetDatabases();
  const conn = await rootConnection();
  try {
    await createMainFixtures(conn, TEST_DB.mainDb);
    const pa4 = await createPa4Fixtures(conn, TEST_DB.mainDb);
    return { pa4 };
  } finally {
    await conn.end();
  }
}

export interface SeedRate {
  dialprefix: string;
  rate: string;
  destination?: string;
  alpha2code?: string;
  type?: 'Landline' | 'Mobile';
  status?: 'A' | 'D';
  billingblock?: number;
  progressiveblock?: number;
}

export interface SeedCardInput {
  name: string;
  service?: 'CALL' | 'SMS' | 'MMS' | 'FAX' | 'DID';
  type?: 'Buy' | 'Sell';
  rates?: readonly SeedRate[];
  uuid?: string;
}

/** A rate card and its in-place rates, exactly as they live in mycountrymobile_db. */
export async function seedRateCard(input: SeedCardInput): Promise<string> {
  const uuid = input.uuid ?? randomUUID();
  const service = input.service ?? 'CALL';
  const rates = input.rates ?? [];
  await exec(
    main(),
    'INSERT INTO ratecards (uuid, name, service, type, total_rates) VALUES (?,?,?,?,?)',
    [uuid, input.name.slice(0, 40), service, input.type ?? 'Sell', rates.length],
  );
  const table = service === 'CALL' ? 'call_rates' : 'sms_rates';
  for (const rate of rates) {
    await exec(
      main(),
      `INSERT INTO \`${table}\`
         (uuid, ratecard_uuid, destination, dialprefix, country_prefix, rate, billingblock,
          progressiveblock, status, type, alpha2code, service)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        randomUUID(),
        uuid,
        rate.destination ?? null,
        rate.dialprefix,
        rate.dialprefix.slice(0, 3),
        rate.rate,
        rate.billingblock ?? 60,
        rate.progressiveblock ?? 60,
        rate.status ?? 'A',
        rate.type ?? 'Landline',
        rate.alpha2code ?? null,
        service === 'CALL' ? 'CALL' : service,
      ],
    );
  }
  return uuid;
}

export interface SeedPlanInput {
  name: string;
  uuid?: string;
  monthlyPrice?: number;
  freeCalls?: number;
  licenses?: number;
  billingModel?: 'PER_SEAT' | 'POOL' | 'QUOTE';
  outboundCardUuid?: string | null;
  inboundCardUuid?: string | null;
  features?: Record<string, unknown> | null;
  credits?: string;
}

export async function seedPlan(input: SeedPlanInput): Promise<string> {
  const uuid = input.uuid ?? randomUUID();
  const monthly = input.monthlyPrice ?? 18;
  const terms = [
    { type: 'MONTHLY', discount: 0, discount_price: 0, original_price: monthly, discount_enabled: false },
    { type: 'YEARLY', discount: 25, discount_price: monthly * 9, original_price: monthly * 12, discount_enabled: true },
  ];
  await exec(
    main(),
    `INSERT INTO plans
       (uuid, plan_name, cost, credits, free_calls, licenses, number_of_agents, billing_model,
        min_seats, trial_period, is_trial, outbound_ratecard_uuid, inbound_ratecard_uuid, features,
        status, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'A', NOW())`,
    [
      uuid,
      input.name.slice(0, 50),
      JSON.stringify(terms),
      input.credits ?? '0.0000',
      input.freeCalls ?? 0,
      input.licenses ?? 5,
      0,
      input.billingModel ?? 'PER_SEAT',
      1,
      14,
      1,
      input.outboundCardUuid ?? null,
      input.inboundCardUuid ?? null,
      input.features === null || input.features === undefined ? null : JSON.stringify(input.features),
    ],
  );
  return uuid;
}

export async function seedProvider(input: {
  name: string;
  ratecardUuid: string | null;
  uuid?: string;
  status?: 'A' | 'D';
}): Promise<string> {
  const uuid = input.uuid ?? randomUUID();
  await exec(
    main(),
    `INSERT INTO providers (uuid, name, ratecard_uuid, type, status) VALUES (?,?,?, 'CALL', ?)`,
    [uuid, input.name.slice(0, 50), input.ratecardUuid, input.status ?? 'A'],
  );
  return uuid;
}

export async function setCompanyPlan(companyUuid: string, planUuid: string | null): Promise<void> {
  await exec(main(), 'UPDATE companies SET plan_uuid = ?, plan_status = ? WHERE uuid = ?', [
    planUuid,
    'ACTIVE',
    companyUuid,
  ]);
}

export interface SeedUsageInput {
  companyUuid: string;
  planUuid?: string | null;
  dbName?: string;
  callHistoryId: number;
  startStamp: string;
  destination?: string;
  iso2?: string;
  billsec?: number;
  minutes?: string;
  rate?: string;
  wouldCharge: string;
  /** Integer micros. Omitted means no cost row at all, which is the truth today. */
  costMicros?: number | null;
  costType?: string;
  vendorUuid?: string | null;
  carrierProviderUuid?: string | null;
  carrierHost?: string | null;
}

/** One metered call, optionally with the cost row PA-4's meter would write. */
export async function seedUsage(input: SeedUsageInput): Promise<number> {
  const dbName = input.dbName ?? 'tenant_test';
  const result = await exec(
    main(),
    `INSERT INTO usage_meter
       (db_name, call_history_id, company_uuid, plan_uuid, start_stamp, direction, destination, iso2,
        dest_type, klass, billsec, billed_sec, minutes, rate, covered_min, would_charge, mode)
     VALUES (?,?,?,?,?, 'Outbound', ?,?, 'Landline', 'intl_metered', ?,?,?,?, 0, ?, 'report')`,
    [
      dbName,
      input.callHistoryId,
      input.companyUuid,
      input.planUuid ?? null,
      input.startStamp,
      input.destination ?? '441234567890',
      input.iso2 ?? 'GB',
      input.billsec ?? 62,
      input.billsec ?? 62,
      input.minutes ?? '2.00',
      input.rate ?? '0.5670',
      input.wouldCharge,
    ],
  );
  const usageId = result.insertId;

  if (input.costMicros !== null && input.costMicros !== undefined) {
    await exec(
      main(),
      `INSERT INTO usage_cost (usage_meter_id, cost_type, vendor, cost_micros, currency, source)
       VALUES (?,?,?,?, 'USD', 'estimated')`,
      [usageId, input.costType ?? 'carrier_call', input.vendorUuid ?? null, input.costMicros],
    );
  }
  if (input.carrierProviderUuid !== undefined) {
    await exec(
      main(),
      `INSERT INTO call_carrier_attribution
         (db_name, call_history_id, provider_uuid, carrier_host, carrier_label, resolution, direction)
       VALUES (?,?,?,?,?,?, 'Outbound')`,
      [
        dbName,
        input.callHistoryId,
        input.carrierProviderUuid,
        input.carrierHost ?? 'sip.carrier.test',
        null,
        input.carrierProviderUuid === null ? 'unmapped' : 'provider',
      ],
    );
  }
  return usageId;
}

export async function seedDidPackageCost(input: {
  iso2: string;
  name: string;
  dialCode: string;
  local: number;
  mobile: number;
  tollfree: number;
}): Promise<void> {
  await exec(
    main(),
    `INSERT INTO did_countries_package_cost
       (uuid, country_code_iso2, country_code_iso3, country_name, dial_code, packages_cost, \`local\`, toll_free, status)
     VALUES (?,?,?,?,?,?,?,?, 1)`,
    [
      randomUUID(),
      input.iso2,
      `${input.iso2}X`,
      input.name.slice(0, 30),
      input.dialCode,
      JSON.stringify([
        { cost: input.local, type: 'LOCAL_DID' },
        { cost: input.mobile, type: 'MOBILE_DID' },
        { cost: input.tollfree, type: 'TOLLFREE_DID' },
      ]),
      JSON.stringify({ cost: input.local, setupFee: input.local, isAvailable: true }),
      JSON.stringify({ cost: input.tollfree, setupFee: 0, isAvailable: false }),
    ],
  );
}

export {
  TEST_DB,
  auditFor,
  call,
  control,
  createAdmin,
  createCompany,
  exec,
  main,
  makeAdminAndSignIn,
  one,
  shutdown,
  signIn,
  startServer,
  type ApiResponse,
  type TestAdmin,
  type TestServer,
} from './harness';
