import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { control, main } from '../../db/pool';
import { exec, one, rows, scalar } from '../../db/query';
// Lane PA-8 owns this check. A purge must ask before it reports what it would drop.
import { legalHoldBlocking, type LegalHoldBlock } from '../compliance/legal-hold';

export type ServiceStatus = 'ACTIVE' | 'RESTRICTED' | 'SUSPENDED' | 'CANCELLED';

export interface CompanyRow extends RowDataPacket {
  uuid: string;
  name: string;
  db_name: string | null;
  website_uuid: string | null;
  credits: number | null;
  service_status: ServiceStatus | null;
  service_status_reason: string | null;
  service_status_at: Date | null;
  created_at: Date | null;
  deleted_at: Date | null;
}

export async function findCompany(uuid: string): Promise<CompanyRow | null> {
  return one<CompanyRow>(
    main(),
    `SELECT uuid, name, db_name, website_uuid, credits, service_status,
            service_status_reason, service_status_at, created_at, deleted_at
       FROM companies WHERE uuid = ?`,
    [uuid],
  );
}

export async function listCompanies(limit: number): Promise<CompanyRow[]> {
  return rows<CompanyRow>(
    main(),
    `SELECT uuid, name, db_name, website_uuid, credits, service_status,
            service_status_reason, service_status_at, created_at, deleted_at
       FROM companies ORDER BY id ASC LIMIT ?`,
    [limit],
  );
}

// ---------------------------------------------------------------- holds
//
// Two things restrict a company: the dunning ladder and the fraud engine. With
// one column and one reason they fight — a dunning reversal reads "still
// RESTRICTED, that was mine" and lifts a restriction the fraud engine placed.
// So each source holds its own reason, and the column is DERIVED: the most
// severe hold still standing, or ACTIVE when there are none. Releasing one hold
// re-evaluates. Nothing sets the column to ACTIVE directly any more.
//
// The column's shape is untouched, so the switch reads exactly what contract
// 3.5 says it reads.

export type HoldSource = 'dunning' | 'fraud' | 'spend_cap' | 'manual' | 'compliance';
/** A hold is never 'ACTIVE': ACTIVE is the absence of holds. */
export type HoldStatus = Exclude<ServiceStatus, 'ACTIVE'>;

export const HOLD_SEVERITY: Readonly<Record<ServiceStatus, number>> = Object.freeze({
  ACTIVE: 0,
  RESTRICTED: 1,
  SUSPENDED: 2,
  CANCELLED: 3,
});

export interface ServiceHoldRow extends RowDataPacket {
  uuid: string;
  company_uuid: string;
  source: HoldSource;
  status: HoldStatus;
  reason: string | null;
  ref_type: string | null;
  ref_id: string | null;
  placed_by: string | null;
  placed_at: Date;
}

export interface ServiceStateChange {
  company_uuid: string;
  status: ServiceStatus;
  reason: string | null;
  changed: boolean;
  previous_status: ServiceStatus | null;
  holds: { source: HoldSource; status: HoldStatus; reason: string | null; placed_at: string }[];
}

export async function activeHolds(companyUuid: string): Promise<ServiceHoldRow[]> {
  return rows<ServiceHoldRow>(
    control(),
    `SELECT uuid, company_uuid, source, status, reason, ref_type, ref_id, placed_by, placed_at
       FROM company_service_hold
      WHERE company_uuid = ? AND released_at IS NULL
      ORDER BY placed_at ASC`,
    [companyUuid],
  );
}

/** The most severe hold wins; ties go to the one placed first, so the reason is stable. */
function mostSevere(holds: readonly ServiceHoldRow[]): ServiceHoldRow | null {
  let winner: ServiceHoldRow | null = null;
  for (const hold of holds) {
    if (winner === null || HOLD_SEVERITY[hold.status] > HOLD_SEVERITY[winner.status]) winner = hold;
  }
  return winner;
}

/**
 * Recomputes the column from the holds that are still standing and writes it.
 * Safe to call at any time: with no holds it sets ACTIVE, which is the truth.
 */
export async function reevaluateServiceStatus(companyUuid: string): Promise<ServiceStateChange> {
  const holds = await activeHolds(companyUuid);
  const winner = mostSevere(holds);
  const status: ServiceStatus = winner === null ? 'ACTIVE' : winner.status;
  const reason =
    winner === null ? null : `${winner.source}: ${winner.reason ?? 'no reason recorded'}`.slice(0, 64);

  const before = await findCompany(companyUuid);
  const previous = before?.service_status ?? null;
  const same = previous === status && (before?.service_status_reason ?? null) === reason;

  let changed = false;
  if (!same) {
    const result = await exec(
      main(),
      `UPDATE companies SET service_status = ?, service_status_reason = ?, service_status_at = NOW()
        WHERE uuid = ?`,
      [status, reason, companyUuid],
    );
    changed = result.affectedRows === 1;
  }

  return {
    company_uuid: companyUuid,
    status,
    reason,
    changed,
    previous_status: previous,
    holds: holds.map((h) => ({
      source: h.source,
      status: h.status,
      reason: h.reason,
      placed_at: new Date(h.placed_at).toISOString(),
    })),
  };
}

/**
 * Places or raises one source's hold. A source may hold only one reason at a
 * time; placing again replaces it, which is how dunning walks restrict then
 * suspend without leaving two rows behind.
 */
export async function placeHold(input: {
  companyUuid: string;
  source: HoldSource;
  status: HoldStatus;
  reason: string | null;
  refType?: string | null;
  refId?: string | null;
  actor?: string | null;
}): Promise<ServiceStateChange> {
  const existing = await one<ServiceHoldRow>(
    control(),
    `SELECT uuid, company_uuid, source, status, reason, ref_type, ref_id, placed_by, placed_at
       FROM company_service_hold
      WHERE company_uuid = ? AND source = ? AND released_at IS NULL`,
    [input.companyUuid, input.source],
  );

  if (existing === null) {
    await exec(
      control(),
      `INSERT INTO company_service_hold
         (uuid, company_uuid, source, status, reason, ref_type, ref_id, placed_by)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        randomUUID(),
        input.companyUuid,
        input.source,
        input.status,
        input.reason === null ? null : input.reason.slice(0, 255),
        input.refType ?? null,
        input.refId ?? null,
        input.actor ?? null,
      ],
    );
  } else if (existing.status !== input.status || existing.reason !== input.reason) {
    await exec(
      control(),
      `UPDATE company_service_hold
          SET status = ?, reason = ?, ref_type = ?, ref_id = ?, placed_by = ?, placed_at = NOW(3)
        WHERE uuid = ?`,
      [
        input.status,
        input.reason === null ? null : input.reason.slice(0, 255),
        input.refType ?? existing.ref_type,
        input.refId ?? existing.ref_id,
        input.actor ?? existing.placed_by,
        existing.uuid,
      ],
    );
  }

  return reevaluateServiceStatus(input.companyUuid);
}

/**
 * Lifts one source's hold and re-evaluates. It does NOT set the company ACTIVE:
 * another source's hold, if there is one, still stands. That is the whole point.
 */
export async function releaseHold(input: {
  companyUuid: string;
  source: HoldSource;
  reason: string | null;
  actor?: string | null;
}): Promise<ServiceStateChange & { released: boolean }> {
  const result = await exec(
    control(),
    `UPDATE company_service_hold
        SET released_at = NOW(3), released_by = ?, release_reason = ?
      WHERE company_uuid = ? AND source = ? AND released_at IS NULL`,
    [
      input.actor ?? null,
      input.reason === null ? null : input.reason.slice(0, 255),
      input.companyUuid,
      input.source,
    ],
  );
  const state = await reevaluateServiceStatus(input.companyUuid);
  return { ...state, released: result.affectedRows > 0 };
}

/**
 * The old single-column setter, kept so every existing caller and its tests
 * still work. ACTIVE releases the manual hold and re-evaluates; anything else
 * places one. A caller that knows which source it speaks for should call
 * placeHold or releaseHold by name instead.
 */
export async function setServiceStatus(input: {
  uuid: string;
  status: ServiceStatus;
  reason: string | null;
  source?: HoldSource;
  actor?: string | null;
}): Promise<boolean> {
  const source = input.source ?? 'manual';
  if (input.status === 'ACTIVE') {
    const state = await releaseHold({
      companyUuid: input.uuid,
      source,
      reason: input.reason,
      actor: input.actor ?? null,
    });
    return state.changed || state.released;
  }
  const state = await placeHold({
    companyUuid: input.uuid,
    source,
    status: input.status,
    reason: input.reason,
    actor: input.actor ?? null,
  });
  return state.changed;
}

export interface PurgeDryRun {
  company_uuid: string;
  company_name: string;
  tenant_database: string | null;
  tenant_database_exists: boolean;
  would_drop_database: string | null;
  would_delete_rows: { table: string; rows: number }[];
  legal_hold: LegalHoldBlock;
  blocked: boolean;
  executed: false;
  note: string;
}

const RELATED_TABLES: { table: string; column: string }[] = [
  { table: 'company_licenses', column: 'company_uuid' },
  { table: 'did_numbers', column: 'company_uuid' },
  { table: 'company_addons', column: 'company_uuid' },
  { table: 'usage_meter', column: 'company_uuid' },
  { table: 'sites', column: 'company_uuid' },
];

/** Counts only. Nothing here drops anything; there is no execution path in this lane. */
export async function purgeDryRun(company: CompanyRow): Promise<PurgeDryRun> {
  const counts: { table: string; rows: number }[] = [];
  for (const rel of RELATED_TABLES) {
    try {
      const n = await scalar<number>(
        main(),
        `SELECT COUNT(*) AS c FROM \`${rel.table}\` WHERE \`${rel.column}\` = ?`,
        [company.uuid],
      );
      counts.push({ table: rel.table, rows: Number(n ?? 0) });
    } catch {
      counts.push({ table: rel.table, rows: -1 });
    }
  }

  let dbExists = false;
  if (company.db_name !== null) {
    const found = await scalar<number>(
      main(),
      'SELECT COUNT(*) AS c FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
      [company.db_name],
    );
    dbExists = Number(found ?? 0) > 0;
  }

  // One call into lane PA-8: a legal hold stops a purge, and fails closed.
  const hold = await legalHoldBlocking(company.uuid);

  return {
    company_uuid: company.uuid,
    company_name: company.name,
    tenant_database: company.db_name,
    tenant_database_exists: dbExists,
    would_drop_database: hold.blocked ? null : dbExists ? company.db_name : null,
    would_delete_rows: counts,
    legal_hold: hold,
    blocked: hold.blocked,
    executed: false,
    note: hold.blocked
      ? `Dry run only, AND blocked: ${hold.note} Nothing would be dropped while a hold stands.`
      : 'Dry run only. platform-api has no code path that drops a database. A row count of -1 means the table was not readable from here.',
  };
}
