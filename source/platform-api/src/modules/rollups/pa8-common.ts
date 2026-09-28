// Shared helpers for lane PA-8. Kept inside this lane's directories on purpose:
// nothing here edits a file another lane owns.

import type { Pool } from 'mysql2/promise';
import { main } from '../../db/pool';
import { scalar } from '../../db/query';

/**
 * The two live tables cannot be joined without naming a collation:
 * usage_meter.company_uuid is utf8mb4_0900_ai_ci and companies.uuid is
 * utf8mb4_unicode_ci, measured on 104.194.8.181 on 21 September 2026.
 */
export const JOIN_COLLATION = 'utf8mb4_unicode_ci';

/** Applies the collation to a column so a cross-collation join does not raise 1267. */
export function collate(column: string): string {
  return `${column} COLLATE ${JOIN_COLLATION}`;
}

export interface Pa8Settings {
  connectionCeiling: number;
  perTenantBudgetMs: number;
  threadsConnectedCeiling: number;
  collectorBatchRows: number;
  observerHost: string;
}

function num(name: string, fallback: number, floor: number, ceiling: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), floor), ceiling);
}

/** Read fresh every call so a test can change a limit without re-importing. */
export function pa8Settings(): Pa8Settings {
  return {
    connectionCeiling: num('ROLLUP_TENANT_CONNECTIONS', 2, 1, 16),
    perTenantBudgetMs: num('ROLLUP_TENANT_BUDGET_MS', 5000, 100, 600_000),
    threadsConnectedCeiling: num('ROLLUP_THREADS_CEILING', 120, 4, 100_000),
    collectorBatchRows: num('ROLLUP_BATCH_ROWS', 5000, 100, 200_000),
    observerHost: process.env['PA8_OBSERVER_HOST']?.trim() ?? 'unknown-host',
  };
}

/** Object keys in a fixed order, so the same content always stores the same. */
export function canonicalJson(value: unknown): string {
  const stable = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(stable);
    if (v !== null && typeof v === 'object') {
      const source = v as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(source).sort()) out[key] = stable(source[key]);
      return out;
    }
    return v;
  };
  return JSON.stringify(stable(value));
}

export function parseJson<T>(text: string | null, fallback: T): T {
  if (text === null || text.trim() === '') return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

const tableCache = new Map<string, boolean>();

/**
 * Feature detection. Lanes PA-4, PA-6 and PA-7 own tables this lane reads when
 * they exist. Absent is reported as absent; it is never reported as zero.
 */
export async function tableExists(
  schema: string,
  table: string,
  pool: Pool = main(),
  useCache = true,
): Promise<boolean> {
  const key = `${schema}.${table}`;
  if (useCache && tableCache.has(key)) return tableCache.get(key) as boolean;
  const found = await scalar<number>(
    pool,
    'SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
    [schema, table],
  );
  const exists = Number(found ?? 0) > 0;
  tableCache.set(key, exists);
  return exists;
}

export async function columnExists(
  schema: string,
  table: string,
  column: string,
  pool: Pool = main(),
): Promise<boolean> {
  const found = await scalar<number>(
    pool,
    `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [schema, table, column],
  );
  return Number(found ?? 0) > 0;
}

export function clearFeatureCache(): void {
  tableCache.clear();
}

/** Decimal currency to integer millionths. Never a float in a column. */
export function toMicros(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined) return 0;
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1_000_000);
}

export function fromMicros(micros: number | bigint | null | undefined): number {
  if (micros === null || micros === undefined) return 0;
  return Number(micros) / 1_000_000;
}

export function isoDay(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  return d.toISOString().slice(0, 10);
}

/** An availability answer a screen can print without inventing a number. */
export interface Availability {
  available: boolean;
  reason: string | null;
  source: string | null;
}

export function unavailable(reason: string): Availability {
  return { available: false, reason, source: null };
}

export function availableFrom(source: string): Availability {
  return { available: true, reason: null, source };
}
