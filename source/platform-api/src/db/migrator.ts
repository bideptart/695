import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import { config } from '../config/env';

export type MigrationSet = 'control' | 'main';

export interface MigrationFile {
  version: string;
  name: string;
  path: string;
  up: string[];
  down: string[];
  checksum: string;
}

const UP = '-- migrate:up';
const DOWN = '-- migrate:down';

/**
 * Splits on the delimiter after stripping line comments. A `DELIMITER $$` line
 * changes it, which is how a trigger body containing its own semicolons is kept
 * whole. Files without that line split on ";" exactly as they always did.
 */
function statements(block: string): string[] {
  const out: string[] = [];
  let delimiter = ';';
  let buffer = '';

  const flush = (): void => {
    let at = buffer.indexOf(delimiter);
    while (at !== -1) {
      const statement = buffer.slice(0, at).trim();
      if (statement.length > 0) out.push(statement);
      buffer = buffer.slice(at + delimiter.length);
      at = buffer.indexOf(delimiter);
    }
  };

  for (const line of block.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('--')) continue;
    const change = /^DELIMITER[ \t]+(\S+)$/i.exec(trimmed);
    if (change) {
      const pending = buffer.trim();
      if (pending.length > 0) out.push(pending);
      buffer = '';
      delimiter = change[1] as string;
      continue;
    }
    buffer += `${line}\n`;
    flush();
  }

  const tail = buffer.trim();
  if (tail.length > 0) out.push(tail);
  return out;
}

export function setDirectory(set: MigrationSet): string {
  return join(__dirname, '..', '..', set === 'control' ? 'migrations' : 'migrations-main');
}

export function loadMigrations(set: MigrationSet): MigrationFile[] {
  const dir = setDirectory(set);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((file) => {
      const path = join(dir, file);
      const body = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
      const upAt = body.indexOf(UP);
      const downAt = body.indexOf(DOWN);
      if (upAt === -1 || downAt === -1 || downAt < upAt) {
        throw new Error(`${file} needs a "${UP}" section followed by a "${DOWN}" section.`);
      }
      const version = file.split('_')[0] ?? file;
      return {
        version,
        name: file,
        path,
        up: statements(body.slice(upAt + UP.length, downAt)),
        down: statements(body.slice(downAt + DOWN.length)),
        checksum: createHash('sha256').update(body).digest('hex'),
      };
    });
}

async function connect(set: MigrationSet): Promise<mysql.Connection> {
  const c = config().db;
  const database = set === 'control' ? c.controlDatabase : c.mainDatabase;
  if (set === 'control') {
    const bootstrap = await mysql.createConnection({
      host: c.host,
      port: c.port,
      user: c.user,
      password: c.password,
      multipleStatements: false,
    });
    await bootstrap.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await bootstrap.end();
  }
  return mysql.createConnection({
    host: c.host,
    port: c.port,
    user: c.user,
    password: c.password,
    database,
    multipleStatements: false,
  });
}

async function ensureLedger(conn: mysql.Connection): Promise<void> {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(64) NOT NULL,
      name VARCHAR(190) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

async function appliedVersions(conn: mysql.Connection): Promise<Map<string, string>> {
  const [found] = await conn.query<mysql.RowDataPacket[]>(
    'SELECT version, checksum FROM schema_migrations',
  );
  return new Map(found.map((r) => [String(r['version']), String(r['checksum'])]));
}

export interface MigrateResult {
  applied: string[];
  reverted: string[];
}

export async function migrateUp(set: MigrationSet, target?: string): Promise<MigrateResult> {
  const conn = await connect(set);
  try {
    await ensureLedger(conn);
    const done = await appliedVersions(conn);
    const applied: string[] = [];
    for (const m of loadMigrations(set)) {
      const existing = done.get(m.version);
      if (existing !== undefined) {
        if (existing !== m.checksum) {
          throw new Error(
            `${m.name} changed after it was applied (checksum differs). Write a new migration instead.`,
          );
        }
        continue;
      }
      for (const sql of m.up) await conn.query(sql);
      await conn.query(
        'INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)',
        [m.version, m.name, m.checksum],
      );
      applied.push(m.name);
      if (target !== undefined && m.version === target) break;
    }
    return { applied, reverted: [] };
  } finally {
    await conn.end();
  }
}

/** Reverts the newest applied migration, or `steps` of them. */
export async function migrateDown(set: MigrationSet, steps = 1): Promise<MigrateResult> {
  const conn = await connect(set);
  try {
    await ensureLedger(conn);
    const done = await appliedVersions(conn);
    const reverted: string[] = [];
    const all = loadMigrations(set).reverse();
    for (const m of all) {
      if (reverted.length >= steps) break;
      if (!done.has(m.version)) continue;
      for (const sql of m.down) await conn.query(sql);
      await conn.query('DELETE FROM schema_migrations WHERE version = ?', [m.version]);
      reverted.push(m.name);
    }
    return { applied: [], reverted };
  } finally {
    await conn.end();
  }
}

export interface MigrationStatus {
  version: string;
  name: string;
  applied: boolean;
  checksumMatches: boolean | null;
}

export async function migrationStatus(set: MigrationSet): Promise<MigrationStatus[]> {
  const conn = await connect(set);
  try {
    await ensureLedger(conn);
    const done = await appliedVersions(conn);
    return loadMigrations(set).map((m) => {
      const existing = done.get(m.version);
      return {
        version: m.version,
        name: m.name,
        applied: existing !== undefined,
        checksumMatches: existing === undefined ? null : existing === m.checksum,
      };
    });
  } finally {
    await conn.end();
  }
}
