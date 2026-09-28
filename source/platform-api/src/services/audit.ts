import { createHash } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { control } from '../db/pool';
import { exec, one, rows, transaction } from '../db/query';
import { withAuditChainLock } from '../core/single-instance';

export const GENESIS_HASH = '0'.repeat(64);

export type AuditOutcome = 'allowed' | 'refused' | 'pending' | 'error';

export interface AuditEntry {
  occurredAt: Date;
  actorUuid: string | null;
  actorEmail: string | null;
  ip: string | null;
  userAgent: string | null;
  permissionKey: string | null;
  method: string;
  route: string;
  targetType: string | null;
  targetId: string | null;
  companyUuid: string | null;
  organisationUuid: string | null;
  changes: unknown;
  outcome: AuditOutcome;
  reason: string | null;
  statusCode: number;
  requestId: string;
  impersonationUuid: string | null;
  isRead: boolean;
}

export interface AuditRow extends RowDataPacket {
  id: number;
  occurred_at: Date;
  actor_uuid: string | null;
  actor_email: string | null;
  ip: string | null;
  user_agent: string | null;
  permission_key: string | null;
  method: string;
  route: string;
  target_type: string | null;
  target_id: string | null;
  company_uuid: string | null;
  organisation_uuid: string | null;
  /** Canonical JSON, stored and hashed as this exact string. */
  changes: string | null;
  outcome: AuditOutcome;
  reason: string | null;
  status_code: number;
  request_id: string;
  impersonation_uuid: string | null;
  is_read: number;
  prev_hash: string;
  row_hash: string;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Keys whose value never reaches the audit log or an approval row, whatever a
 * handler passes. An audit trail read after an incident is read by more people
 * than the database is, and a password that got in there cannot be taken out
 * again — the rows are append-only and hash-chained on purpose.
 *
 * Matched case-insensitively, on the whole key and on a suffix after a dot or
 * an underscore, so `body.password` and `new_password` are both caught.
 */
const REDACTED_KEYS: readonly string[] = Object.freeze([
  'password',
  'password_hash',
  'passwordhash',
  'current_password',
  'new_password',
  'secret',
  'client_secret',
  'api_key',
  'apikey',
  'token',
  'access_token',
  'refresh_token',
  'ticket',
  'one_time_ticket',
  'invite_token',
  'invitation_token',
  'totp',
  'totp_secret',
  'otp',
  'code',
  'passcode',
  'mfa_code',
  'captcha',
  'captcha_token',
  'authorization',
  'cookie',
  'private_key',
  'credentials',
]);

export const REDACTED = '[redacted]';

const REDACTED_SET = new Set(REDACTED_KEYS);

export function isRedactedKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (REDACTED_SET.has(lower)) return true;
  const tail = lower.split(/[._]/).pop();
  return tail !== undefined && REDACTED_SET.has(tail);
}

/**
 * Replaces the value of every sensitive key, at any depth, with a marker. The
 * KEY is kept, because "a password was sent here" is itself worth knowing.
 */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 12) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source)) {
      out[key] = isRedactedKey(key) ? REDACTED : redact(source[key], depth + 1);
    }
    return out;
  }
  return value;
}

/** Object keys in a fixed order, so the same content always hashes the same. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) out[key] = stable(source[key]);
    return out;
  }
  return value;
}

/**
 * What goes in the column and what the hash covers, always identical. A value
 * read back is already this exact string, so verification recomputes it byte
 * for byte.
 */
export function changesText(changes: unknown): string | null {
  if (changes === null || changes === undefined) return null;
  if (typeof changes === 'string') return changes;
  return JSON.stringify(stable(redact(changes)));
}

/** The exact material the chain covers. Both the writer and the verifier use this. */
export function canonicalPayload(e: {
  occurredAt: Date | string;
  actorUuid: string | null;
  actorEmail: string | null;
  ip: string | null;
  userAgent: string | null;
  permissionKey: string | null;
  method: string;
  route: string;
  targetType: string | null;
  targetId: string | null;
  companyUuid: string | null;
  organisationUuid: string | null;
  changes: unknown;
  outcome: string;
  reason: string | null;
  statusCode: number;
  requestId: string;
  impersonationUuid: string | null;
  isRead: boolean;
}): string {
  return JSON.stringify([
    iso(e.occurredAt),
    e.actorUuid,
    e.actorEmail,
    e.ip,
    e.userAgent,
    e.permissionKey,
    e.method,
    e.route,
    e.targetType,
    e.targetId,
    e.companyUuid,
    e.organisationUuid,
    changesText(e.changes),
    e.outcome,
    e.reason,
    e.statusCode,
    e.requestId,
    e.impersonationUuid,
    e.isRead ? 1 : 0,
  ]);
}

export function rowHash(prevHash: string, payload: string): string {
  return createHash('sha256').update(prevHash).update('\n').update(payload).digest('hex');
}

/** In-process serialisation. `withAuditChainLock` below carries the cross-process case. */
let chain: Promise<unknown> = Promise.resolve();

export async function writeAudit(entry: AuditEntry, pool: Pool = control()): Promise<string> {
  const run = async (): Promise<string> =>
    withAuditChainLock('admin_action_audit', () => transaction(pool, async (conn) => {
      // Plain SELECT, no locking clause — MySQL 8.0.13+ would refuse FOR UPDATE
      // to a user with only SELECT+INSERT. The named lock above is what
      // serialises this now; see withAuditChainLock for why.
      const last = await one<RowDataPacket & { row_hash: string }>(
        conn,
        'SELECT row_hash FROM admin_action_audit ORDER BY id DESC LIMIT 1',
      );
      const prev = last?.row_hash ?? GENESIS_HASH;
      const payload = canonicalPayload(entry);
      const hash = rowHash(prev, payload);
      await exec(
        conn,
        `INSERT INTO admin_action_audit
           (occurred_at, actor_uuid, actor_email, ip, user_agent, permission_key, method, route,
            target_type, target_id, company_uuid, organisation_uuid, changes, outcome, reason,
            status_code, request_id, impersonation_uuid, is_read, prev_hash, row_hash)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          entry.occurredAt,
          entry.actorUuid,
          entry.actorEmail,
          entry.ip,
          entry.userAgent,
          entry.permissionKey,
          entry.method,
          entry.route,
          entry.targetType,
          entry.targetId,
          entry.companyUuid,
          entry.organisationUuid,
          changesText(entry.changes),
          entry.outcome,
          entry.reason,
          entry.statusCode,
          entry.requestId,
          entry.impersonationUuid,
          entry.isRead ? 1 : 0,
          prev,
          hash,
        ],
      );
      return hash;
    }));

  const next = chain.then(run, run);
  chain = next.catch(() => undefined);
  return next;
}

export interface ChainBreak {
  id: number;
  problem: 'PREV_HASH_MISMATCH' | 'ROW_HASH_MISMATCH';
  expected: string;
  found: string;
}

export interface ChainVerdict {
  rowsChecked: number;
  intact: boolean;
  breaks: ChainBreak[];
  firstId: number | null;
  lastId: number | null;
  lastHash: string | null;
}

/** Recomputes the whole chain. Used by the CLI and by the integration tests. */
export async function verifyChain(pool: Pool = control(), batchSize = 1000): Promise<ChainVerdict> {
  let afterId = 0;
  let prev = GENESIS_HASH;
  let checked = 0;
  let firstId: number | null = null;
  let lastId: number | null = null;
  const breaks: ChainBreak[] = [];

  for (;;) {
    const batch = await rows<AuditRow>(
      pool,
      'SELECT * FROM admin_action_audit WHERE id > ? ORDER BY id ASC LIMIT ?',
      [afterId, batchSize],
    );
    if (batch.length === 0) break;
    for (const row of batch) {
      if (firstId === null) firstId = row.id;
      lastId = row.id;
      checked += 1;
      if (row.prev_hash !== prev) {
        breaks.push({ id: row.id, problem: 'PREV_HASH_MISMATCH', expected: prev, found: row.prev_hash });
      }
      const recomputed = rowHash(row.prev_hash, canonicalPayload({
        occurredAt: row.occurred_at,
        actorUuid: row.actor_uuid,
        actorEmail: row.actor_email,
        ip: row.ip,
        userAgent: row.user_agent,
        permissionKey: row.permission_key,
        method: row.method,
        route: row.route,
        targetType: row.target_type,
        targetId: row.target_id,
        companyUuid: row.company_uuid,
        organisationUuid: row.organisation_uuid,
        changes: row.changes,
        outcome: row.outcome,
        reason: row.reason,
        statusCode: row.status_code,
        requestId: row.request_id,
        impersonationUuid: row.impersonation_uuid,
        isRead: row.is_read === 1,
      }));
      if (recomputed !== row.row_hash) {
        breaks.push({ id: row.id, problem: 'ROW_HASH_MISMATCH', expected: recomputed, found: row.row_hash });
      }
      prev = row.row_hash;
      afterId = row.id;
    }
    if (batch.length < batchSize) break;
  }

  return {
    rowsChecked: checked,
    intact: breaks.length === 0,
    breaks,
    firstId,
    lastId,
    lastHash: checked === 0 ? null : prev,
  };
}
