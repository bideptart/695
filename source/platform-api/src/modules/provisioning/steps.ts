// The real step handlers.
//
// These are implemented against the throwaway test container ONLY, and they
// refuse to run in 'live' mode. Two reasons, both deliberate:
//
//   1. The pack forbids deploying a rewritten sign-up. default-api's sign-up
//      stays the live path and this lane does not change it.
//   2. Every one of these is DDL. Running it against a real MySQL server, from
//      a service nobody has audited yet, is exactly the mistake this whole
//      programme exists to stop.
//
// So they are here to prove the state machine resumes, retries and rolls back,
// and for nothing else.

import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { config } from '../../config/env';
import { main } from '../../db/pool';
import { exec, scalar } from '../../db/query';
import { assertSafeSchema } from '../rollups/tenant-pool';
import { registerStep, type StepContext, type StepHandler } from './executor';
import { EXPECTED_TABLES } from './manifest';

export class LiveModeRefused extends Error {
  constructor(step: string) {
    super(
      `Step "${step}" performs DDL and refuses to run in live mode. ` +
        'The live sign-up path in default-api is unchanged and is not replaced by this lane.',
    );
    this.name = 'LiveModeRefused';
  }
}

function assertTestMode(ctx: StepContext, step: string): void {
  if (ctx.mode !== 'test') throw new LiveModeRefused(step);
}

/** A connection with no database selected, for CREATE DATABASE. */
async function serverConnection(): Promise<mysql.Connection> {
  const c = config().db;
  return mysql.createConnection({
    host: c.host,
    port: c.port,
    user: c.user,
    password: c.password,
    multipleStatements: false,
  });
}

function tenantNameFor(ctx: StepContext): string {
  const requested = ctx.request['db_name'];
  const name =
    typeof requested === 'string' && requested.trim() !== ''
      ? requested
      : `pa8_tenant_${String(ctx.jobUuid).replace(/-/g, '').slice(0, 16)}`;
  return assertSafeSchema(name);
}

const companyRow: StepHandler = {
  key: 'company_row',
  title: 'Create the company row',
  touchesSchema: false,
  run: async (ctx) => {
    assertTestMode(ctx, 'company_row');
    const existing = await scalar<string>(
      main(),
      'SELECT uuid FROM companies WHERE name = ? LIMIT 1',
      [ctx.companyName],
    );
    if (existing !== null) return { company_uuid: String(existing), created: false };
    const uuid = randomUUID();
    await exec(main(), 'INSERT INTO companies (uuid, name, db_name) VALUES (?,?,?)', [
      uuid,
      ctx.companyName,
      tenantNameFor(ctx),
    ]);
    return { company_uuid: uuid, created: true };
  },
  compensate: async (ctx) => {
    assertTestMode(ctx, 'company_row');
    if (ctx.companyUuid === null) return { deleted: 0 };
    const result = await exec(main(), 'DELETE FROM companies WHERE uuid = ?', [ctx.companyUuid]);
    return { deleted: result.affectedRows };
  },
};

const databaseCreate: StepHandler = {
  key: 'database_create',
  title: 'Create the tenant database',
  touchesSchema: true,
  run: async (ctx) => {
    assertTestMode(ctx, 'database_create');
    const name = tenantNameFor(ctx);
    const conn = await serverConnection();
    try {
      await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4`);
    } finally {
      await conn.end();
    }
    return { db_name: name };
  },
  compensate: async (ctx) => {
    assertTestMode(ctx, 'database_create');
    const name = tenantNameFor(ctx);
    const conn = await serverConnection();
    try {
      await conn.query(`DROP DATABASE IF EXISTS \`${name}\``);
    } finally {
      await conn.end();
    }
    return { dropped: name };
  },
};

/** The minimum shape the observer's manifest expects, so a finished job is healthy. */
const TENANT_DDL: Record<string, string> = {
  call_history: `CREATE TABLE IF NOT EXISTS call_history (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      uuid VARCHAR(64) NULL,
      start_stamp DATETIME NULL,
      direction VARCHAR(10) NULL,
      caller_id_number VARCHAR(100) NULL,
      display_caller_number VARCHAR(100) NULL,
      destination_number VARCHAR(100) NULL,
      billsec INT NULL,
      duration INT NULL,
      hangup_cause VARCHAR(30) NULL,
      status VARCHAR(20) NULL,
      bridge_uuid VARCHAR(64) NULL,
      sentiment VARCHAR(15) NULL,
      ai_session_id VARCHAR(100) NULL,
      ai_agent_id VARCHAR(100) NULL,
      vm_target_extension VARCHAR(16) NULL,
      mos DECIMAL(3,2) NULL,
      quality_percentage DECIMAL(5,2) NULL,
      jitter_ms DECIMAL(8,2) NULL,
      packet_loss_pct DECIMAL(5,2) NULL,
      rtp_packets INT UNSIGNED NULL,
      KEY k_start (start_stamp)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
};

function genericTable(name: string): string {
  return `CREATE TABLE IF NOT EXISTS \`${name}\` (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      uuid VARCHAR(64) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
}

const tenantMigrations: StepHandler = {
  key: 'tenant_migrations',
  title: 'Apply the tenant migrations',
  touchesSchema: true,
  run: async (ctx) => {
    assertTestMode(ctx, 'tenant_migrations');
    const name = tenantNameFor(ctx);
    const c = config().db;
    const conn = await mysql.createConnection({
      host: c.host,
      port: c.port,
      user: c.user,
      password: c.password,
      database: name,
    });
    const applied: string[] = [];
    try {
      // Each statement is idempotent, so a retry from a failed step is safe.
      for (const spec of EXPECTED_TABLES) {
        const ddl = TENANT_DDL[spec.table] ?? genericTable(spec.table);
        await conn.query(ddl);
        applied.push(spec.migration);
      }
    } finally {
      await conn.end();
    }
    return { migrations_applied: [...new Set(applied)].length, db_name: name };
  },
};

function noop(key: string, title: string): StepHandler {
  return {
    key,
    title,
    touchesSchema: false,
    run: async (ctx) => {
      assertTestMode(ctx, key);
      return { done: true, note: `"${key}" is recorded as a step. Its real work lives in default-api.` };
    },
  };
}

/** Registers the test-only handlers. Nothing calls this in production. */
export function registerTestHandlers(): void {
  registerStep(companyRow);
  registerStep(databaseCreate);
  registerStep(tenantMigrations);
  registerStep(noop('seeders', 'Run the seeders'));
  registerStep(noop('default_site', 'Create the default site'));
  registerStep(noop('first_user', 'Create the first user'));
  registerStep(noop('licence', 'Attach the licence'));
  registerStep(noop('number', 'Assign the first number'));
  registerStep(noop('plan', 'Attach the plan'));
  registerStep(noop('wallet', 'Open the wallet'));
}

export const TEST_STEP_HANDLERS = {
  companyRow,
  databaseCreate,
  tenantMigrations,
} as const;
