// A strictly bounded, on-demand read of ONE tenant database, through the same
// ceiling-limited pool the collector uses.
//
// This is the only place outside the collector allowed to touch a tenant. Every
// read here is for one named company, capped in rows and in time, and it takes
// a connection from the shared pool so a busy support desk can never open more
// connections than the collector is allowed.

import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { pa8Settings } from '../rollups/pa8-common';
import { assertSafeSchema, withTenantConnection } from '../rollups/tenant-pool';

export interface TenantCall extends RowDataPacket {
  id: number;
  uuid: string | null;
  start_stamp: Date | null;
  direction: string | null;
  caller_id_number: string | null;
  destination_number: string | null;
  billsec: number | null;
  duration: number | null;
  hangup_cause: string | null;
  status: string | null;
}

export interface PeekOutcome<T> {
  found: boolean;
  readable: boolean;
  data: T;
  source: string;
  note: string | null;
}

function unreadable<T>(source: string, empty: T, err: unknown): PeekOutcome<T> {
  const message = err instanceof Error ? err.message : String(err);
  return {
    found: false,
    readable: false,
    data: empty,
    source,
    note: `Could not read ${source}: ${message}`,
  };
}

/** The last N calls for one company. Bounded by rows and by the tenant budget. */
export async function lastCalls(dbName: string, limit: number): Promise<PeekOutcome<TenantCall[]>> {
  const schema = assertSafeSchema(dbName);
  const capped = Math.min(Math.max(limit, 1), 50);
  const budget = pa8Settings().perTenantBudgetMs;
  try {
    const found = await withTenantConnection(async (conn: PoolConnection) => {
      const [result] = await conn.query<TenantCall[]>(
        `SELECT id, uuid, start_stamp, direction, caller_id_number, destination_number,
                billsec, duration, hangup_cause, status
           FROM \`${schema}\`.call_history
          ORDER BY id DESC LIMIT ?`,
        [capped],
      );
      return result;
    }, budget);
    return {
      found: found.length > 0,
      readable: true,
      data: found,
      source: `${schema}.call_history`,
      note: null,
    };
  } catch (err) {
    return unreadable(`${schema}.call_history`, [] as TenantCall[], err);
  }
}

/** One call by its switch identifier. */
export async function callByUuid(dbName: string, callUuid: string): Promise<PeekOutcome<TenantCall | null>> {
  const schema = assertSafeSchema(dbName);
  const budget = pa8Settings().perTenantBudgetMs;
  try {
    const found = await withTenantConnection(async (conn: PoolConnection) => {
      const [result] = await conn.query<TenantCall[]>(
        `SELECT id, uuid, start_stamp, direction, caller_id_number, destination_number,
                billsec, duration, hangup_cause, status
           FROM \`${schema}\`.call_history WHERE uuid = ? LIMIT 1`,
        [callUuid],
      );
      return result[0] ?? null;
    }, budget);
    return {
      found: found !== null,
      readable: true,
      data: found,
      source: `${schema}.call_history`,
      note: found === null ? `not found in ${schema}.call_history` : null,
    };
  } catch (err) {
    return unreadable<TenantCall | null>(`${schema}.call_history`, null, err);
  }
}

export interface TenantShape {
  tables: string[];
  table_count: number;
}

/** Which tables a tenant database has. information_schema only, no customer row. */
export async function tenantShape(dbName: string): Promise<PeekOutcome<TenantShape>> {
  const schema = assertSafeSchema(dbName);
  const budget = pa8Settings().perTenantBudgetMs;
  try {
    const tables = await withTenantConnection(async (conn: PoolConnection) => {
      const [result] = await conn.query<(RowDataPacket & { TABLE_NAME: string })[]>(
        `SELECT TABLE_NAME FROM information_schema.TABLES
          WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME`,
        [schema],
      );
      return result.map((r) => r.TABLE_NAME);
    }, budget);
    return {
      found: tables.length > 0,
      readable: true,
      data: { tables, table_count: tables.length },
      source: `information_schema for ${schema}`,
      note: tables.length === 0 ? `${schema} has no tables, or does not exist` : null,
    };
  } catch (err) {
    return unreadable<TenantShape>(`information_schema for ${schema}`, { tables: [], table_count: 0 }, err);
  }
}
