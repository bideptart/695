import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export type Row = RowDataPacket;
export type Executor = Pool | PoolConnection;

export async function rows<T extends Row = Row>(
  ex: Executor,
  sql: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const [result] = await ex.query<T[]>(sql, params as unknown[]);
  return result;
}

export async function one<T extends Row = Row>(
  ex: Executor,
  sql: string,
  params: readonly unknown[] = [],
): Promise<T | null> {
  const found = await rows<T>(ex, sql, params);
  return found.length > 0 ? (found[0] as T) : null;
}

export async function exec(
  ex: Executor,
  sql: string,
  params: readonly unknown[] = [],
): Promise<ResultSetHeader> {
  const [result] = await ex.query<ResultSetHeader>(sql, params as unknown[]);
  return result;
}

export async function scalar<T>(
  ex: Executor,
  sql: string,
  params: readonly unknown[] = [],
): Promise<T | null> {
  const row = await one(ex, sql, params);
  if (row === null) return null;
  const keys = Object.keys(row);
  if (keys.length === 0) return null;
  return row[keys[0] as string] as T;
}

export async function transaction<T>(
  pool: Pool,
  fn: (conn: PoolConnection) => Promise<T>,
): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // the connection is already gone; the original error is the one that matters
    }
    throw err;
  } finally {
    conn.release();
  }
}
