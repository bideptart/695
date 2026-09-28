// ONE shared pool for all 83 tenant databases, with a hard connection ceiling.
//
// This exists because of pack scenario L1: default-api's tenantDb() opens a NEW
// connection pool on every call, and reporting fan-out across 83 tenant
// databases is named as the most likely way to take the phone system down,
// because the API, the database and the switch share one box.
//
// So: one pool, no `database` set, every query fully qualified with the schema
// name, and a semaphore in front of it that no caller can get around. The pool
// limit and the semaphore are set to the same number, so the ceiling holds even
// if a future caller forgets the semaphore.
//
// Nothing on a serving path may import this file. There is a test for that.

import mysql, { type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { pa8Settings } from './pa8-common';

let pool: Pool | null = null;
let ceiling = 0;
let inFlight = 0;
let peak = 0;
const waiting: (() => void)[] = [];

/** A tenant database name we are willing to put inside a query. */
const SAFE_SCHEMA = /^[A-Za-z0-9_]{1,64}$/;

export function assertSafeSchema(name: string): string {
  if (!SAFE_SCHEMA.test(name)) {
    throw new Error(`refusing to query schema "${name}": not a plain identifier`);
  }
  return name;
}

export function tenantPool(): Pool {
  if (pool === null) {
    const c = config().db;
    ceiling = pa8Settings().connectionCeiling;
    pool = mysql.createPool({
      host: c.host,
      port: c.port,
      user: c.user,
      password: c.password,
      // Deliberately no `database`: one pool serves every tenant schema.
      waitForConnections: true,
      connectionLimit: ceiling,
      queueLimit: 0,
      timezone: 'Z',
      dateStrings: false,
      supportBigNumbers: true,
      connectAttributes: { program_name: 'platform-api-rollup-collector' },
    });
  }
  return pool;
}

export function connectionCeiling(): number {
  if (pool === null) return pa8Settings().connectionCeiling;
  return ceiling;
}

/** The highest number of tenant connections this process held at once. */
export function peakInFlight(): number {
  return peak;
}

export function resetPeak(): void {
  peak = 0;
}

async function acquire(): Promise<void> {
  const limit = connectionCeiling();
  if (inFlight < limit) {
    inFlight += 1;
    if (inFlight > peak) peak = inFlight;
    return;
  }
  await new Promise<void>((resolve) => waiting.push(resolve));
  inFlight += 1;
  if (inFlight > peak) peak = inFlight;
}

function release(): void {
  inFlight -= 1;
  const next = waiting.shift();
  if (next) next();
}

/**
 * Runs one piece of tenant work holding exactly one connection, and gives it
 * back whatever happens. A caller that exceeds `budgetMs` is abandoned: the
 * query is cancelled by destroying its connection, so a slow tenant cannot hold
 * the ceiling against the other 82.
 */
export async function withTenantConnection<T>(
  fn: (conn: PoolConnection) => Promise<T>,
  budgetMs: number,
): Promise<T> {
  await acquire();
  let conn: PoolConnection | null = null;
  let timedOut = false;
  let timer: NodeJS.Timeout | null = null;
  try {
    conn = await tenantPool().getConnection();
    const held = conn;
    const work = fn(held);
    const budget = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        // Destroying is what actually stops the query; resolving the race alone would not.
        try {
          held.destroy();
        } catch {
          // already gone
        }
        reject(new Error(`tenant budget of ${budgetMs}ms exceeded`));
      }, budgetMs);
    });
    return await Promise.race([work, budget]);
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (conn !== null && !timedOut) {
      try {
        conn.release();
      } catch {
        // a destroyed connection cannot be released
      }
    }
    release();
  }
}

export interface ServerLoad {
  threadsConnected: number;
  threadsRunning: number;
  readable: boolean;
}

/** What the server says about itself, so the collector can stand down. */
export async function readServerLoad(): Promise<ServerLoad> {
  try {
    const [found] = await tenantPool().query<RowDataPacket[]>(
      "SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Threads_running')",
    );
    let connected = 0;
    let running = 0;
    for (const row of found) {
      const name = String(row['Variable_name']);
      const value = Number(row['Value'] ?? 0);
      if (name === 'Threads_connected') connected = value;
      if (name === 'Threads_running') running = value;
    }
    return { threadsConnected: connected, threadsRunning: running, readable: true };
  } catch {
    return { threadsConnected: 0, threadsRunning: 0, readable: false };
  }
}

export async function closeTenantPool(): Promise<void> {
  const p = pool;
  pool = null;
  inFlight = 0;
  waiting.length = 0;
  if (p !== null) await p.end();
}
