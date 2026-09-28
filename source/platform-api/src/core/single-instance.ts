// One runner at a time, for the jobs that move a customer's money or state.
//
// Two lanes flagged the same gap. PA-7: "the dunning tick has no lock. Two ticks
// at once are safe against double-stepping, but they would both do the work."
// PA-8: "the collector has no cross-process lock. Two instances would
// double-count in incremental mode."
//
// This is that lock, on the database both processes already share, so it works
// across hosts — a file lock does not, and these jobs will one day run from a
// timer on more than one box.
//
// REFUSED, NOT QUEUED. `GET_LOCK` is called with a zero timeout, so a second
// runner is told no immediately. A job that waited would pile up behind a slow
// predecessor and then run them all at once, which is the failure the lock
// exists to prevent.
//
// A CRASHED HOLDER RELEASES ITS LOCK. MySQL ties an advisory lock to the
// session, so when a process dies its connection drops and the lock goes with
// it. That is why this takes a DEDICATED connection and holds it for the life
// of the job rather than borrowing one from the pool: a pooled connection is
// handed back between queries, and the lock would go with it.

import mysql from 'mysql2/promise';
import { config } from '../config/env';
import { ApiError } from './errors';

/** Every lockable job, named once so a typo cannot silently take a new lock. */
export type JobName =
  | 'dunning.tick'
  | 'rollup.collect'
  | 'fraud.tick'
  | 'invoice.run'
  | 'report.tick';

export const JOB_NAMES: readonly JobName[] = Object.freeze([
  'dunning.tick',
  'rollup.collect',
  'fraud.tick',
  'invoice.run',
  'report.tick',
]);

/**
 * MySQL 8 allows 64 characters for a lock name and the namespace is the whole
 * SERVER, not the schema — so the control schema is part of the name. Without
 * it a staging stack on the same server would lock out production.
 */
export function lockName(job: JobName): string {
  const schema = config().db.controlDatabase;
  const name = `pa:${schema}:${job}`;
  return name.length <= 64 ? name : `pa:${schema.slice(0, 40)}:${job}`;
}

export class JobLockBusy extends Error {
  readonly job: JobName;
  readonly code = 'JOB_ALREADY_RUNNING';

  constructor(job: JobName) {
    super(
      `${job} is already running somewhere else. It was refused, not queued: ` +
        'two runners would do the work twice.',
    );
    this.name = 'JobLockBusy';
    this.job = job;
  }
}

export interface HeldLock {
  job: JobName;
  name: string;
  release: () => Promise<void>;
}

/** The one raw connection every named lock in this file is taken on. */
async function lockConnection(): Promise<mysql.Connection> {
  const c = config().db;
  return mysql.createConnection({
    host: c.host,
    port: c.port,
    user: c.user,
    password: c.password,
    database: c.controlDatabase,
    multipleStatements: false,
  });
}

/**
 * Takes the lock, or returns null when somebody else holds it. The caller must
 * release it; `withJobLock` below does that for you and is what jobs should use.
 */
export async function acquireJobLock(job: JobName): Promise<HeldLock | null> {
  const name = lockName(job);
  const conn = await lockConnection();

  let got = 0;
  try {
    // Timeout 0: answer now. A negative timeout would wait for ever.
    const [result] = await conn.query<mysql.RowDataPacket[]>('SELECT GET_LOCK(?, 0) AS got', [name]);
    got = Number(result[0]?.['got'] ?? 0);
  } catch (err) {
    await conn.end().catch(() => undefined);
    throw err;
  }

  if (got !== 1) {
    await conn.end().catch(() => undefined);
    return null;
  }

  let released = false;
  return {
    job,
    name,
    release: async (): Promise<void> => {
      if (released) return;
      released = true;
      // Ending the connection releases the lock on its own. RELEASE_LOCK first
      // so the lock goes the moment the job is done, not when the socket closes.
      await conn.query('SELECT RELEASE_LOCK(?) AS released', [name]).catch(() => undefined);
      await conn.end().catch(() => undefined);
    },
  };
}

/**
 * Name for the per-table audit-chain lock, schema-prefixed the same way
 * `lockName` is, so two stacks on one server cannot serialise each other's
 * writes by accident.
 */
export function auditChainLockName(table: string): string {
  const schema = config().db.controlDatabase;
  const name = `pa:${schema}:audit-chain:${table}`;
  return name.length <= 64 ? name : `pa:${schema.slice(0, 20)}:audit-chain:${table}`.slice(0, 64);
}

/**
 * Serialises a hash-chain write across processes without a locking read.
 * `SELECT ... FOR UPDATE` needs the UPDATE privilege MySQL 8.0.13+ requires for
 * any locking read, which the append-only grant (contract 3.4) deliberately
 * does not hold — this is D-PA-FORUPDATE-1, the rehearsal's biggest finding.
 * A named lock does the same "one writer at a time" job with only SELECT and
 * INSERT, on the same GET_LOCK/RELEASE_LOCK primitive `acquireJobLock` uses.
 *
 * Unlike a job tick, a request cannot be told "come back later", so this WAITS
 * for `waitSeconds` instead of refusing immediately.
 */
export async function withAuditChainLock<T>(
  table: string,
  work: () => Promise<T>,
  waitSeconds = 5,
): Promise<T> {
  const name = auditChainLockName(table);
  const conn = await lockConnection();
  try {
    const [result] = await conn.query<mysql.RowDataPacket[]>('SELECT GET_LOCK(?, ?) AS got', [
      name,
      waitSeconds,
    ]);
    const got = Number(result[0]?.['got'] ?? 0);
    if (got !== 1) {
      throw new Error(`could not take the audit-chain lock for ${table} within ${String(waitSeconds)}s`);
    }
    try {
      return await work();
    } finally {
      await conn.query('SELECT RELEASE_LOCK(?) AS released', [name]).catch(() => undefined);
    }
  } finally {
    await conn.end().catch(() => undefined);
  }
}

/**
 * Runs `work` while holding the job's lock, and releases it however `work`
 * ends. Throws `JobLockBusy` when another runner holds it — the caller decides
 * whether that is an error (a CLI) or a 409 (an endpoint).
 */
export async function withJobLock<T>(job: JobName, work: () => Promise<T>): Promise<T> {
  const held = await acquireJobLock(job);
  if (held === null) throw new JobLockBusy(job);
  try {
    return await work();
  } finally {
    await held.release();
  }
}

/** True when somebody, anybody, holds this job's lock right now. */
export async function jobIsRunning(job: JobName): Promise<boolean> {
  const c = config().db;
  const conn = await mysql.createConnection({
    host: c.host,
    port: c.port,
    user: c.user,
    password: c.password,
    database: c.controlDatabase,
    multipleStatements: false,
  });
  try {
    const [result] = await conn.query<mysql.RowDataPacket[]>(
      'SELECT IS_USED_LOCK(?) AS holder',
      [lockName(job)],
    );
    return result[0]?.['holder'] !== null && result[0]?.['holder'] !== undefined;
  } finally {
    await conn.end().catch(() => undefined);
  }
}

/**
 * The same lock for a route handler: a second runner meets 409, not a 500 and
 * not a queue. The message says it was refused rather than delayed, because a
 * caller who thinks it was queued will wait for a result that never comes.
 */
export async function withJobLockOr409<T>(job: JobName, work: () => Promise<T>): Promise<T> {
  try {
    return await withJobLock(job, work);
  } catch (err) {
    if (err instanceof JobLockBusy) throw ApiError.conflict(err.code, err.message);
    throw err;
  }
}
