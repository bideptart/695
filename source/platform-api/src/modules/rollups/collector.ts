// The collector. The ONLY thing in this service that opens a tenant database.
//
// Rules it obeys, all of them from pack scenario L1:
//   one shared pool, hard connection ceiling (default 2)
//   tenants visited one at a time, never in parallel
//   a per-tenant time budget, after which that tenant is abandoned, not the run
//   incremental by watermark, so a second run reads almost nothing
//   back-off when the server says Threads_connected is high
//   a kill switch that stops it before its next tenant
//
// It prefers the main database over a tenant read wherever the figure already
// exists there: usage_meter already holds one priced row per outbound call.

import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { control, main } from '../../db/pool';
import { exec, one, rows, scalar } from '../../db/query';
import {
  canonicalJson,
  collate,
  isoDay,
  pa8Settings,
  tableExists,
  toMicros,
} from './pa8-common';
import {
  assertSafeSchema,
  connectionCeiling,
  peakInFlight,
  readServerLoad,
  resetPeak,
  withTenantConnection,
} from './tenant-pool';

export type CollectorKind = 'daily' | 'backfill' | 'carrier_quality';

export interface CollectRequest {
  dayFrom: string;
  dayTo: string;
  kind?: CollectorKind;
  /** Replace the facts for this range instead of adding to them. */
  rebuild?: boolean;
  /** Visit tenant databases. Off means main-database ledgers only. */
  includeTenants?: boolean;
  /** Leave suspended and cancelled companies out of the figures entirely. */
  excludeSuspended?: boolean;
  requestedBy?: string | null;
  /** Injectable for tests, so a fake clock can drive a run. */
  now?: () => Date;
}

export interface CollectResult {
  runUuid: string;
  status: 'complete' | 'failed' | 'stopped';
  tenantsTotal: number;
  tenantsDone: number;
  tenantsFailed: number;
  tenantsSkipped: number;
  rowsWritten: number;
  peakTenantConnections: number;
  connectionCeiling: number;
  backoffEvents: number;
  durationMs: number;
  sources: string[];
  error: string | null;
}

interface ControlRow extends RowDataPacket {
  kill_switch: number;
  connection_ceiling: number;
  per_tenant_budget_ms: number;
  threads_connected_ceiling: number;
}

interface TenantRow extends RowDataPacket {
  db_name: string;
  company_uuid: string;
  deleted: number;
}

async function controlRow(): Promise<ControlRow> {
  const row = await one<ControlRow>(control(), 'SELECT * FROM rollup_control WHERE id = 1');
  const settings = pa8Settings();
  if (row !== null) return row;
  return {
    kill_switch: 0,
    connection_ceiling: settings.connectionCeiling,
    per_tenant_budget_ms: settings.perTenantBudgetMs,
    threads_connected_ceiling: settings.threadsConnectedCeiling,
  } as ControlRow;
}

export async function killSwitchOn(): Promise<boolean> {
  const row = await controlRow();
  return row.kill_switch === 1;
}

export async function setKillSwitch(on: boolean, byAdmin: string | null): Promise<void> {
  await exec(
    control(),
    `INSERT INTO rollup_control (id, kill_switch, updated_by) VALUES (1, ?, ?)
       ON DUPLICATE KEY UPDATE kill_switch = VALUES(kill_switch), updated_by = VALUES(updated_by)`,
    [on ? 1 : 0, byAdmin],
  );
}

async function watermark(scope: string, key: string): Promise<string> {
  const found = await scalar<string>(
    control(),
    'SELECT watermark_value FROM rollup_watermark WHERE scope = ? AND scope_key = ?',
    [scope, key],
  );
  return found === null ? '0' : String(found);
}

async function setWatermark(scope: string, key: string, value: string): Promise<void> {
  await exec(
    control(),
    `INSERT INTO rollup_watermark (scope, scope_key, watermark_value, watermark_at)
       VALUES (?,?,?,NOW())
       ON DUPLICATE KEY UPDATE watermark_value = VALUES(watermark_value), watermark_at = NOW()`,
    [scope, key, value],
  );
}

export async function resetWatermarks(scope?: string): Promise<void> {
  if (scope === undefined) {
    await exec(control(), 'DELETE FROM rollup_watermark');
    return;
  }
  await exec(control(), 'DELETE FROM rollup_watermark WHERE scope = ?', [scope]);
}

interface UsageAccumulator {
  day: string;
  companyUuid: string;
  dbName: string;
  service: string;
  direction: string;
  klass: string;
  calls: number;
  answered: number;
  failed: number;
  minutes: number;
  units: number;
  unitKind: string;
  aiSessions: number;
  aiTokens: number;
  chargeMicros: number;
}

async function writeUsageFacts(
  batch: UsageAccumulator[],
  source: string,
  replace: boolean,
): Promise<number> {
  if (batch.length === 0) return 0;
  const sql = replace
    ? `INSERT INTO fact_daily_company_usage
         (day, company_uuid, db_name, service, direction, klass, calls, answered, failed,
          minutes, units, unit_kind, ai_sessions, ai_tokens, would_charge_micros, source, computed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW())
       ON DUPLICATE KEY UPDATE
         db_name = VALUES(db_name), calls = VALUES(calls), answered = VALUES(answered),
         failed = VALUES(failed), minutes = VALUES(minutes), units = VALUES(units),
         unit_kind = VALUES(unit_kind), ai_sessions = VALUES(ai_sessions),
         ai_tokens = VALUES(ai_tokens), would_charge_micros = VALUES(would_charge_micros),
         computed_at = NOW()`
    : `INSERT INTO fact_daily_company_usage
         (day, company_uuid, db_name, service, direction, klass, calls, answered, failed,
          minutes, units, unit_kind, ai_sessions, ai_tokens, would_charge_micros, source, computed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW())
       ON DUPLICATE KEY UPDATE
         db_name = VALUES(db_name), calls = calls + VALUES(calls),
         answered = answered + VALUES(answered), failed = failed + VALUES(failed),
         minutes = minutes + VALUES(minutes), units = units + VALUES(units),
         unit_kind = VALUES(unit_kind), ai_sessions = ai_sessions + VALUES(ai_sessions),
         ai_tokens = ai_tokens + VALUES(ai_tokens),
         would_charge_micros = would_charge_micros + VALUES(would_charge_micros),
         computed_at = NOW()`;

  let written = 0;
  for (const a of batch) {
    await exec(control(), sql, [
      a.day,
      a.companyUuid,
      a.dbName,
      a.service,
      a.direction,
      a.klass,
      a.calls,
      a.answered,
      a.failed,
      a.minutes.toFixed(2),
      a.units.toFixed(2),
      a.unitKind,
      a.aiSessions,
      a.aiTokens,
      a.chargeMicros,
      source,
    ]);
    written += 1;
  }
  return written;
}

/**
 * Stage 1 — the main database. usage_meter already holds one priced row per
 * outbound call, so nothing here opens a tenant database.
 */
async function collectFromUsageMeter(req: CollectRequest): Promise<{ rows: number; read: number }> {
  const mainDb = config().db.mainDatabase;
  if (!(await tableExists(mainDb, 'usage_meter'))) return { rows: 0, read: 0 };

  const replace = req.rebuild === true;
  const mark = replace ? '0' : await watermark('usage_meter', 'main');

  if (replace) {
    await exec(
      control(),
      `DELETE FROM fact_daily_company_usage
        WHERE source = 'usage_meter' AND day BETWEEN ? AND ?`,
      [req.dayFrom, req.dayTo],
    );
  }

  interface MeterRow extends RowDataPacket {
    day: string;
    company_uuid: string | null;
    db_name: string;
    direction: string | null;
    klass: string;
    calls: number;
    minutes: string;
    billed: number;
    charge: string | null;
    max_id: number;
  }

  const found = await rows<MeterRow>(
    main(),
    `SELECT DATE(start_stamp) AS day, company_uuid, db_name,
            COALESCE(direction, '') AS direction, klass,
            COUNT(*) AS calls, SUM(minutes) AS minutes,
            SUM(CASE WHEN billsec > 0 THEN 1 ELSE 0 END) AS billed,
            SUM(COALESCE(would_charge, 0)) AS charge,
            MAX(id) AS max_id
       FROM usage_meter
      WHERE id > ? AND DATE(start_stamp) BETWEEN ? AND ?
      GROUP BY DATE(start_stamp), company_uuid, db_name, COALESCE(direction, ''), klass`,
    [Number(mark), req.dayFrom, req.dayTo],
  );

  const excluded = req.excludeSuspended === true ? await suspendedCompanies() : new Set<string>();
  const batch: UsageAccumulator[] = [];
  let highest = Number(mark);
  let read = 0;
  for (const r of found) {
    if (r.company_uuid === null || r.company_uuid === '') continue;
    if (excluded.has(r.company_uuid)) continue;
    read += Number(r.calls);
    if (Number(r.max_id) > highest) highest = Number(r.max_id);
    batch.push({
      day: isoDay(r.day),
      companyUuid: r.company_uuid,
      dbName: r.db_name,
      service: 'CALL',
      direction: r.direction ?? '',
      klass: r.klass,
      calls: Number(r.calls),
      answered: Number(r.billed),
      failed: Number(r.calls) - Number(r.billed),
      minutes: Number(r.minutes ?? 0),
      units: Number(r.minutes ?? 0),
      unitKind: 'MINUTE',
      aiSessions: 0,
      aiTokens: 0,
      chargeMicros: toMicros(r.charge),
    });
  }

  const written = await writeUsageFacts(batch, 'usage_meter', replace);
  if (!replace && highest > Number(mark)) {
    await setWatermark('usage_meter', 'main', String(highest));
  }
  return { rows: written, read };
}

/** Stage 2 — the money ledgers, if the lanes that own them have landed. */
async function collectLedgers(req: CollectRequest): Promise<{ rows: number; sources: string[] }> {
  const mainDb = config().db.mainDatabase;
  const sources: string[] = [];
  let written = 0;

  if (await tableExists(mainDb, 'wallet_transaction')) {
    sources.push('wallet_transaction');
    await exec(
      control(),
      `DELETE FROM fact_daily_company_revenue
        WHERE source = 'wallet_transaction' AND day BETWEEN ? AND ?`,
      [req.dayFrom, req.dayTo],
    );
    interface WalletRow extends RowDataPacket {
      day: string;
      company_uuid: string;
      currency: string;
      debits: string | null;
      credits: string | null;
    }
    const found = await rows<WalletRow>(
      main(),
      `SELECT DATE(created_at) AS day, company_uuid, currency,
              SUM(CASE WHEN kind = 'usage_debit' THEN -amount_micros ELSE 0 END) AS debits,
              SUM(CASE WHEN kind IN ('credit','topup') THEN amount_micros ELSE 0 END) AS credits
         FROM wallet_transaction
        WHERE DATE(created_at) BETWEEN ? AND ?
        GROUP BY DATE(created_at), company_uuid, currency`,
      [req.dayFrom, req.dayTo],
    );
    for (const r of found) {
      await exec(
        control(),
        `INSERT INTO fact_daily_company_revenue
           (day, company_uuid, revenue_micros, credited_micros, currency, source, computed_at)
         VALUES (?,?,?,?,?, 'wallet_transaction', NOW())
         ON DUPLICATE KEY UPDATE revenue_micros = VALUES(revenue_micros),
           credited_micros = VALUES(credited_micros), computed_at = NOW()`,
        [isoDay(r.day), r.company_uuid, Number(r.debits ?? 0), Number(r.credits ?? 0), r.currency],
      );
      written += 1;
    }
  }

  if (await tableExists(mainDb, 'usage_cost')) {
    sources.push('usage_cost');
    await exec(
      control(),
      `DELETE FROM fact_daily_company_cost WHERE source = 'usage_cost' AND day BETWEEN ? AND ?`,
      [req.dayFrom, req.dayTo],
    );
    interface CostRow extends RowDataPacket {
      day: string;
      company_uuid: string;
      cost_type: string;
      vendor: string | null;
      currency: string;
      cost: string | null;
    }
    const found = await rows<CostRow>(
      main(),
      `SELECT DATE(m.start_stamp) AS day, m.company_uuid, uc.cost_type, uc.vendor, uc.currency,
              SUM(uc.cost_micros) AS cost
         FROM usage_cost uc
         JOIN usage_meter m ON m.id = uc.usage_meter_id
        WHERE DATE(m.start_stamp) BETWEEN ? AND ?
        GROUP BY DATE(m.start_stamp), m.company_uuid, uc.cost_type, uc.vendor, uc.currency`,
      [req.dayFrom, req.dayTo],
    );
    for (const r of found) {
      if (r.company_uuid === null) continue;
      await exec(
        control(),
        `INSERT INTO fact_daily_company_cost
           (day, company_uuid, cost_micros, cost_type, vendor, currency, source, computed_at)
         VALUES (?,?,?,?,?,?, 'usage_cost', NOW())
         ON DUPLICATE KEY UPDATE cost_micros = VALUES(cost_micros), vendor = VALUES(vendor),
           computed_at = NOW()`,
        [isoDay(r.day), r.company_uuid, Number(r.cost ?? 0), r.cost_type, r.vendor, r.currency],
      );
      written += 1;
    }
  }

  // Lane PA-7's books, in mcm_control. Feature-detected the same way, because
  // this service can be deployed before PA-7's migrations are applied.
  const controlDb = config().db.controlDatabase;
  if (await tableExists(controlDb, 'invoice')) {
    sources.push('invoice');
    written += await collectInvoiceRevenue(req);
  }

  // Lane PA-6's recomputed AI cost. The only cost figure on this platform that
  // is derived from a dated price book rather than taken on trust.
  if (await tableExists(controlDb, 'ai_cost_recompute')) {
    sources.push('ai_cost_recompute');
    written += await collectAiCost(req);
  }

  return { rows: written, sources };
}

/**
 * Revenue as lane PA-7 defines it: issued, non-void invoice subtotals less
 * issued credit note subtotals, per day and per company. Summed over a month
 * this equals `revenueMetrics().net_revenue_micros` for the same month, and
 * there is a test that says so.
 *
 * Only `priced = 1` rows and only `status = 'issued'` credit notes are counted,
 * for the same reason PA-7 counts them: a draft is not money.
 */
async function collectInvoiceRevenue(req: CollectRequest): Promise<number> {
  await exec(
    control(),
    `DELETE FROM fact_daily_company_revenue WHERE source = 'invoice' AND day BETWEEN ? AND ?`,
    [req.dayFrom, req.dayTo],
  );

  interface DayRow extends RowDataPacket {
    day: string;
    company_uuid: string;
    currency: string;
    subtotal: string | null;
    total: string | null;
    paid: string | null;
    credited: string | null;
  }

  const found = await rows<DayRow>(
    control(),
    `SELECT day, company_uuid, currency,
            SUM(subtotal) AS subtotal, SUM(total) AS total,
            SUM(paid) AS paid, SUM(credited) AS credited
       FROM (
         SELECT DATE(issued_at) AS day, company_uuid, currency,
                subtotal_micros AS subtotal, total_micros AS total,
                paid_micros AS paid, 0 AS credited
           FROM invoice
          WHERE status <> 'void' AND issued_at IS NOT NULL
            AND DATE(issued_at) BETWEEN ? AND ?
         UNION ALL
         SELECT DATE(issued_at) AS day, company_uuid, currency,
                -subtotal_micros AS subtotal, -total_micros AS total,
                0 AS paid, subtotal_micros AS credited
           FROM credit_note
          WHERE status = 'issued' AND issued_at IS NOT NULL
            AND DATE(issued_at) BETWEEN ? AND ?
       ) AS both_books
      GROUP BY day, company_uuid, currency`,
    [req.dayFrom, req.dayTo, req.dayFrom, req.dayTo],
  );

  let written = 0;
  for (const r of found) {
    await exec(
      control(),
      `INSERT INTO fact_daily_company_revenue
         (day, company_uuid, revenue_micros, invoiced_micros, paid_micros, credited_micros,
          currency, source, computed_at)
       VALUES (?,?,?,?,?,?,?, 'invoice', NOW())
       ON DUPLICATE KEY UPDATE revenue_micros = VALUES(revenue_micros),
         invoiced_micros = VALUES(invoiced_micros), paid_micros = VALUES(paid_micros),
         credited_micros = VALUES(credited_micros), computed_at = NOW()`,
      [
        isoDay(r.day),
        r.company_uuid,
        Number(r.subtotal ?? 0),
        Number(r.total ?? 0),
        Number(r.paid ?? 0),
        Number(r.credited ?? 0),
        r.currency,
      ],
    );
    written += 1;
  }
  return written;
}

/** Lane PA-6's recomputed AI cost, which knows when it could not price a day. */
async function collectAiCost(req: CollectRequest): Promise<number> {
  await exec(
    control(),
    `DELETE FROM fact_daily_company_cost WHERE source = 'ai_cost_recompute' AND day BETWEEN ? AND ?`,
    [req.dayFrom, req.dayTo],
  );

  interface AiRow extends RowDataPacket {
    day: string;
    company_uuid: string;
    currency: string;
    cost: string | null;
  }
  const found = await rows<AiRow>(
    control(),
    `SELECT usage_date AS day, company_uuid, currency, SUM(recomputed_cost_micros) AS cost
       FROM ai_cost_recompute
      WHERE priced = 1 AND usage_date BETWEEN ? AND ?
      GROUP BY usage_date, company_uuid, currency`,
    [req.dayFrom, req.dayTo],
  );

  let written = 0;
  for (const r of found) {
    await exec(
      control(),
      `INSERT INTO fact_daily_company_cost
         (day, company_uuid, cost_micros, cost_type, vendor, currency, source, computed_at)
       VALUES (?,?,?, 'ai', NULL, ?, 'ai_cost_recompute', NOW())
       ON DUPLICATE KEY UPDATE cost_micros = VALUES(cost_micros), computed_at = NOW()`,
      [isoDay(r.day), r.company_uuid, Number(r.cost ?? 0), r.currency],
    );
    written += 1;
  }
  return written;
}

/**
 * Companies whose figures a report may be asked to leave out. Tolerates the
 * service_status column being absent, because contract 3.5 may not be applied.
 */
export async function suspendedCompanies(): Promise<Set<string>> {
  try {
    const found = await rows<RowDataPacket & { uuid: string }>(
      main(),
      "SELECT uuid FROM companies WHERE service_status IN ('SUSPENDED','CANCELLED')",
    );
    return new Set(found.map((r) => r.uuid));
  } catch {
    return new Set();
  }
}

/** Every tenant database this collector is prepared to visit, in a stable order. */
export async function tenantList(excludeSuspended = false): Promise<TenantRow[]> {
  const all = await rows<TenantRow>(
    main(),
    `SELECT db_name, uuid AS company_uuid, (deleted_at IS NOT NULL) AS deleted
       FROM companies
      WHERE db_name IS NOT NULL AND db_name <> ''
      ORDER BY id ASC`,
  );
  if (!excludeSuspended) return all;
  const excluded = await suspendedCompanies();
  return all.filter((t) => !excluded.has(t.company_uuid));
}

interface TenantCallRow extends RowDataPacket {
  day: string;
  direction: string | null;
  calls: number;
  answered: number;
  seconds: string | null;
  max_id: number;
}

/** One tenant, one connection, inside the budget. Reads call_history and nothing else. */
async function collectOneTenant(
  tenant: TenantRow,
  req: CollectRequest,
  budgetMs: number,
  replace: boolean,
): Promise<{ rowsWritten: number; rowsRead: number; before: string; after: string }> {
  const schema = assertSafeSchema(tenant.db_name);
  const before = replace ? '0' : await watermark('tenant_call_history', schema);

  const found = await withTenantConnection(async (conn: PoolConnection) => {
    const [result] = await conn.query<TenantCallRow[]>(
      `SELECT DATE(start_stamp) AS day,
              COALESCE(direction, '') AS direction,
              COUNT(*) AS calls,
              SUM(CASE WHEN billsec > 0 THEN 1 ELSE 0 END) AS answered,
              SUM(COALESCE(billsec, 0)) AS seconds,
              MAX(id) AS max_id
         FROM \`${schema}\`.call_history
        WHERE id > ? AND DATE(start_stamp) BETWEEN ? AND ?
        GROUP BY DATE(start_stamp), COALESCE(direction, '')`,
      [Number(before), req.dayFrom, req.dayTo],
    );
    return result;
  }, budgetMs);

  const batch: UsageAccumulator[] = [];
  let highest = Number(before);
  let read = 0;
  for (const r of found) {
    read += Number(r.calls);
    if (Number(r.max_id) > highest) highest = Number(r.max_id);
    batch.push({
      day: isoDay(r.day),
      companyUuid: tenant.company_uuid,
      dbName: schema,
      service: 'CALL',
      direction: r.direction ?? '',
      klass: '',
      calls: Number(r.calls),
      answered: Number(r.answered),
      failed: Number(r.calls) - Number(r.answered),
      minutes: Number(r.seconds ?? 0) / 60,
      units: Number(r.seconds ?? 0) / 60,
      unitKind: 'MINUTE',
      aiSessions: 0,
      aiTokens: 0,
      chargeMicros: 0,
    });
  }

  const rowsWritten = await writeUsageFacts(batch, 'tenant_call_history', replace);
  const after = String(highest);
  if (highest > Number(before)) await setWatermark('tenant_call_history', schema, after);
  return { rowsWritten, rowsRead: read, before, after };
}

/** Carrier quality, from the attribution table PA-4 owns, when it exists. */
async function collectCarrierQuality(req: CollectRequest): Promise<{ rows: number; source: string | null }> {
  const mainDb = config().db.mainDatabase;
  if (!(await tableExists(mainDb, 'call_carrier_attribution'))) return { rows: 0, source: null };

  await exec(
    control(),
    'DELETE FROM fact_daily_carrier_quality WHERE day BETWEEN ? AND ?',
    [req.dayFrom, req.dayTo],
  );

  interface QualityRow extends RowDataPacket {
    day: string;
    provider_uuid: string | null;
    carrier_label: string | null;
    direction: string | null;
    attempts: number;
    answered: number;
    talk_seconds: string | null;
  }

  // Attribution is in the main database and so is the meter, so this join needs
  // no tenant read at all. The collation is named because the two columns differ.
  const found = await rows<QualityRow>(
    main(),
    `SELECT DATE(m.start_stamp) AS day,
            COALESCE(a.provider_uuid, '') AS provider_uuid,
            COALESCE(a.carrier_label, '') AS carrier_label,
            COALESCE(a.direction, '') AS direction,
            COUNT(*) AS attempts,
            SUM(CASE WHEN m.billsec > 0 THEN 1 ELSE 0 END) AS answered,
            SUM(CASE WHEN m.billsec > 0 THEN m.billsec ELSE 0 END) AS talk_seconds
       FROM call_carrier_attribution a
       JOIN usage_meter m
         ON ${collate('m.db_name')} = ${collate('a.db_name')}
        AND m.call_history_id = a.call_history_id
      WHERE DATE(m.start_stamp) BETWEEN ? AND ?
      GROUP BY DATE(m.start_stamp), COALESCE(a.provider_uuid, ''),
               COALESCE(a.carrier_label, ''), COALESCE(a.direction, '')`,
    [req.dayFrom, req.dayTo],
  );

  let written = 0;
  for (const r of found) {
    const attempts = Number(r.attempts);
    const answered = Number(r.answered);
    const asr = attempts > 0 ? (answered / attempts) * 100 : null;
    const acd = answered > 0 ? Number(r.talk_seconds ?? 0) / answered : null;
    await exec(
      control(),
      `INSERT INTO fact_daily_carrier_quality
         (day, provider_uuid, carrier_label, direction, attempts, answered, asr_pct, acd_seconds,
          pdd_ms, pdd_source, mos, mos_source, mos_samples, source, computed_at)
       VALUES (?,?,?,?,?,?,?,?,NULL,NULL,NULL,NULL,0,'call_carrier_attribution+usage_meter',NOW())
       ON DUPLICATE KEY UPDATE attempts = VALUES(attempts), answered = VALUES(answered),
         asr_pct = VALUES(asr_pct), acd_seconds = VALUES(acd_seconds), computed_at = NOW()`,
      [
        isoDay(r.day),
        r.provider_uuid ?? '',
        r.carrier_label ?? '',
        r.direction ?? '',
        attempts,
        answered,
        asr === null ? null : asr.toFixed(2),
        acd === null ? null : acd.toFixed(2),
      ],
    );
    written += 1;
  }
  return { rows: written, source: 'call_carrier_attribution+usage_meter' };
}

/**
 * MOS per carrier, only when a real measurement exists. call_history carries a
 * `mos` column since the 15 September tenant migration; where it is absent or
 * null there is no MOS, and this writes none. It never writes zero.
 */
async function collectCarrierMos(
  tenant: TenantRow,
  req: CollectRequest,
  budgetMs: number,
): Promise<number> {
  const schema = assertSafeSchema(tenant.db_name);
  const mainDb = config().db.mainDatabase;
  if (!(await tableExists(mainDb, 'call_carrier_attribution'))) return 0;

  interface MosRow extends RowDataPacket {
    has_mos: number;
  }
  const hasMos = await withTenantConnection(async (conn: PoolConnection) => {
    const [result] = await conn.query<MosRow[]>(
      `SELECT COUNT(*) AS has_mos FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'call_history' AND COLUMN_NAME = 'mos'`,
      [schema],
    );
    return Number(result[0]?.has_mos ?? 0) > 0;
  }, budgetMs);
  if (!hasMos) return 0;

  interface SampleRow extends RowDataPacket {
    day: string;
    call_history_id: number;
    mos: string | null;
  }
  const samples = await withTenantConnection(async (conn: PoolConnection) => {
    const [result] = await conn.query<SampleRow[]>(
      `SELECT DATE(start_stamp) AS day, id AS call_history_id, mos
         FROM \`${schema}\`.call_history
        WHERE mos IS NOT NULL AND DATE(start_stamp) BETWEEN ? AND ?`,
      [req.dayFrom, req.dayTo],
    );
    return result;
  }, budgetMs);
  if (samples.length === 0) return 0;

  // Attribute each sample to the carrier that carried it, in the main database.
  const byCarrier = new Map<string, { day: string; provider: string; label: string; sum: number; n: number }>();
  for (const s of samples) {
    const attribution = await one<RowDataPacket & { provider_uuid: string | null; carrier_label: string | null }>(
      main(),
      `SELECT provider_uuid, carrier_label FROM call_carrier_attribution
        WHERE db_name = ? AND call_history_id = ?`,
      [schema, s.call_history_id],
    );
    if (attribution === null) continue;
    const day = isoDay(s.day);
    const provider = attribution.provider_uuid ?? '';
    const label = attribution.carrier_label ?? '';
    const key = `${day} ${provider} ${label}`;
    const bucket = byCarrier.get(key) ?? { day, provider, label, sum: 0, n: 0 };
    bucket.sum += Number(s.mos ?? 0);
    bucket.n += 1;
    byCarrier.set(key, bucket);
  }

  let written = 0;
  for (const b of byCarrier.values()) {
    if (b.n === 0) continue;
    await exec(
      control(),
      `UPDATE fact_daily_carrier_quality
          SET mos = ?, mos_source = 'tenant call_history.mos', mos_samples = mos_samples + ?
        WHERE day = ? AND provider_uuid = ? AND carrier_label = ?`,
      [(b.sum / b.n).toFixed(2), b.n, b.day, b.provider, b.label],
    );
    written += 1;
  }
  return written;
}

/** Stage 4 — the platform summary, built from the facts, never from a tenant. */
async function collectPlatformSummary(req: CollectRequest, sources: string[]): Promise<number> {
  interface StateRow extends RowDataPacket {
    state: string | null;
    n: number;
  }
  const hasState = await tableExists(config().db.mainDatabase, 'companies');
  const byState = hasState
    ? await rows<StateRow>(
        main(),
        `SELECT COALESCE(service_status, 'ACTIVE') AS state, COUNT(*) AS n
           FROM companies WHERE deleted_at IS NULL GROUP BY COALESCE(service_status, 'ACTIVE')`,
      ).catch(async () =>
        rows<StateRow>(
          main(),
          "SELECT 'ACTIVE' AS state, COUNT(*) AS n FROM companies WHERE deleted_at IS NULL",
        ),
      )
    : [];

  const total = Number(
    (await scalar<number>(main(), 'SELECT COUNT(*) AS c FROM companies')) ?? 0,
  );
  const live = Number(
    (await scalar<number>(main(), 'SELECT COUNT(*) AS c FROM companies WHERE deleted_at IS NULL')) ?? 0,
  );

  const states: Record<string, number> = {};
  for (const r of byState) states[r.state ?? 'ACTIVE'] = Number(r.n);

  interface DayRow extends RowDataPacket {
    day: string;
    calls: number;
    answered: number;
    failed: number;
    minutes: string | null;
    messages: number;
    ai_sessions: number;
    ai_tokens: number;
    charge: string | null;
  }
  const days = await rows<DayRow>(
    control(),
    `SELECT day,
            SUM(CASE WHEN service = 'CALL' THEN calls ELSE 0 END) AS calls,
            SUM(CASE WHEN service = 'CALL' THEN answered ELSE 0 END) AS answered,
            SUM(CASE WHEN service = 'CALL' THEN failed ELSE 0 END) AS failed,
            SUM(CASE WHEN service = 'CALL' THEN minutes ELSE 0 END) AS minutes,
            SUM(CASE WHEN service IN ('SMS','MMS','FAX') THEN calls ELSE 0 END) AS messages,
            SUM(ai_sessions) AS ai_sessions, SUM(ai_tokens) AS ai_tokens,
            SUM(would_charge_micros) AS charge
       FROM fact_daily_company_usage
      WHERE day BETWEEN ? AND ? AND source = 'usage_meter'
      GROUP BY day`,
    [req.dayFrom, req.dayTo],
  );

  const revenueAvailable = await tableExists(config().db.mainDatabase, 'wallet_transaction');
  const costAvailable = await tableExists(config().db.mainDatabase, 'usage_cost');

  let written = 0;
  for (const d of days) {
    const revenue = revenueAvailable
      ? Number(
          (await scalar<number>(
            control(),
            'SELECT COALESCE(SUM(revenue_micros),0) AS c FROM fact_daily_company_revenue WHERE day = ?',
            [isoDay(d.day)],
          )) ?? 0,
        )
      : null;
    const cost = costAvailable
      ? Number(
          (await scalar<number>(
            control(),
            'SELECT COALESCE(SUM(cost_micros),0) AS c FROM fact_daily_company_cost WHERE day = ?',
            [isoDay(d.day)],
          )) ?? 0,
        )
      : null;

    await exec(
      control(),
      `INSERT INTO fact_daily_platform_summary
         (day, companies_total, companies_live, companies_by_state, calls, answered, failed,
          minutes, messages, ai_sessions, ai_tokens, would_charge_micros, revenue_micros,
          cost_micros, source, computed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW())
       ON DUPLICATE KEY UPDATE companies_total = VALUES(companies_total),
         companies_live = VALUES(companies_live), companies_by_state = VALUES(companies_by_state),
         calls = VALUES(calls), answered = VALUES(answered), failed = VALUES(failed),
         minutes = VALUES(minutes), messages = VALUES(messages),
         ai_sessions = VALUES(ai_sessions), ai_tokens = VALUES(ai_tokens),
         would_charge_micros = VALUES(would_charge_micros), revenue_micros = VALUES(revenue_micros),
         cost_micros = VALUES(cost_micros), source = VALUES(source), computed_at = NOW()`,
      [
        isoDay(d.day),
        total,
        live,
        canonicalJson(states),
        Number(d.calls ?? 0),
        Number(d.answered ?? 0),
        Number(d.failed ?? 0),
        Number(d.minutes ?? 0).toFixed(2),
        Number(d.messages ?? 0),
        Number(d.ai_sessions ?? 0),
        Number(d.ai_tokens ?? 0),
        Number(d.charge ?? 0),
        revenue,
        cost,
        sources.join(','),
      ],
    );
    written += 1;
  }
  return written;
}

/** Runs one collection. Sequential over tenants, resumable, stoppable. */
export async function collect(req: CollectRequest): Promise<CollectResult> {
  const settings = await controlRow();
  const runUuid = randomUUID();
  const startedAt = Date.now();
  const budgetMs = settings.per_tenant_budget_ms;
  const threadsCeiling = settings.threads_connected_ceiling;
  const replace = req.rebuild === true;
  const sources: string[] = [];

  resetPeak();

  const tenants =
    req.includeTenants === false ? [] : await tenantList(req.excludeSuspended === true);

  await exec(
    control(),
    `INSERT INTO rollup_run (uuid, kind, day_from, day_to, status, tenants_total,
       connection_ceiling, requested_by)
     VALUES (?,?,?,?, 'running', ?, ?, ?)`,
    [
      runUuid,
      req.kind ?? 'daily',
      req.dayFrom,
      req.dayTo,
      tenants.length,
      connectionCeiling(),
      req.requestedBy ?? null,
    ],
  );

  let done = 0;
  let failed = 0;
  let skipped = 0;
  let written = 0;
  let backoffs = 0;
  let status: 'complete' | 'failed' | 'stopped' = 'complete';
  let error: string | null = null;

  try {
    const meter = await collectFromUsageMeter(req);
    written += meter.rows;
    if (meter.rows > 0 || meter.read > 0) sources.push('usage_meter');

    const ledgers = await collectLedgers(req);
    written += ledgers.rows;
    sources.push(...ledgers.sources);

    const quality = await collectCarrierQuality(req);
    written += quality.rows;
    if (quality.source !== null) sources.push(quality.source);

    // Cleared once, for the whole range. A per-tenant delete would leave stale
    // rows behind for any tenant this run does not visit.
    if (replace && tenants.length > 0) {
      await exec(
        control(),
        `DELETE FROM fact_daily_company_usage
          WHERE source = 'tenant_call_history' AND day BETWEEN ? AND ?`,
        [req.dayFrom, req.dayTo],
      );
    }

    for (const tenant of tenants) {
      if (await killSwitchOn()) {
        status = 'stopped';
        error = 'kill switch';
        skipped += tenants.length - done - failed;
        break;
      }

      const load = await readServerLoad();
      if (load.readable && load.threadsConnected > threadsCeiling) {
        backoffs += 1;
        await new Promise((r) => setTimeout(r, 250));
        const second = await readServerLoad();
        if (second.readable && second.threadsConnected > threadsCeiling) {
          await exec(
            control(),
            `INSERT INTO rollup_tenant_step (run_uuid, db_name, company_uuid, step, status, error)
             VALUES (?,?,?, 'call_history', 'skipped', ?)
             ON DUPLICATE KEY UPDATE status = VALUES(status), error = VALUES(error)`,
            [
              runUuid,
              tenant.db_name,
              tenant.company_uuid,
              `stood down: Threads_connected ${second.threadsConnected} over ceiling ${threadsCeiling}`,
            ],
          );
          skipped += 1;
          continue;
        }
      }

      const stepStart = Date.now();
      try {
        const result = await collectOneTenant(tenant, req, budgetMs, replace);
        written += result.rowsWritten;
        const mosRows = await collectCarrierMos(tenant, req, budgetMs);
        written += mosRows;
        await exec(
          control(),
          `INSERT INTO rollup_tenant_step (run_uuid, db_name, company_uuid, step, status, attempt,
             watermark_before, watermark_after, rows_read, duration_ms)
           VALUES (?,?,?, 'call_history', 'complete', 1, ?,?,?,?)
           ON DUPLICATE KEY UPDATE status = 'complete', attempt = attempt + 1,
             watermark_after = VALUES(watermark_after), rows_read = VALUES(rows_read),
             duration_ms = VALUES(duration_ms), error = NULL`,
          [
            runUuid,
            tenant.db_name,
            tenant.company_uuid,
            result.before,
            result.after,
            result.rowsRead,
            Date.now() - stepStart,
          ],
        );
        done += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const budgetHit = message.includes('budget of');
        await exec(
          control(),
          `INSERT INTO rollup_tenant_step (run_uuid, db_name, company_uuid, step, status, attempt,
             duration_ms, error)
           VALUES (?,?,?, 'call_history', ?, 1, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), attempt = attempt + 1,
             duration_ms = VALUES(duration_ms), error = VALUES(error)`,
          [
            runUuid,
            tenant.db_name,
            tenant.company_uuid,
            budgetHit ? 'budget_exceeded' : 'failed',
            Date.now() - stepStart,
            message.slice(0, 500),
          ],
        );
        failed += 1;
      }
    }

    written += await collectPlatformSummary(req, sources.length > 0 ? sources : ['none']);
  } catch (err) {
    status = 'failed';
    error = err instanceof Error ? err.message : String(err);
  }

  const durationMs = Date.now() - startedAt;
  await exec(
    control(),
    `UPDATE rollup_run SET status = ?, finished_at = NOW(3), tenants_done = ?, tenants_failed = ?,
       tenants_skipped = ?, peak_tenant_connections = ?, backoff_events = ?, rows_written = ?,
       error = ? WHERE uuid = ?`,
    [status, done, failed, skipped, peakInFlight(), backoffs, written, error, runUuid],
  );

  return {
    runUuid,
    status,
    tenantsTotal: tenants.length,
    tenantsDone: done,
    tenantsFailed: failed,
    tenantsSkipped: skipped,
    rowsWritten: written,
    peakTenantConnections: peakInFlight(),
    connectionCeiling: connectionCeiling(),
    backoffEvents: backoffs,
    durationMs,
    sources: [...new Set(sources)],
    error,
  };
}
