// Data-subject export and erasure (pack I6).
//
// Export builds a MANIFEST: where the subject's data lives, and how much of it.
// It does not copy the data out. Erasure is two-person AND DRY RUN ONLY: there
// is no code path in this service that deletes a customer row, and
// dsr_request.executed_at is always NULL.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { control, main } from '../../db/pool';
import { exec, one, rows, scalar } from '../../db/query';
import { tenantShape } from '../support/tenant-peek';
import { collate, tableExists } from '../rollups/pa8-common';
import { legalHoldBlocking } from './legal-hold';

export interface ManifestEntry {
  source: 'main_db' | 'tenant_db' | 'mongo' | 'object_store' | 'absent';
  location: string;
  row_estimate: number;
  personal_data: boolean;
  readable: boolean;
  note: string | null;
}

export interface DsrManifest {
  request_uuid: string;
  kind: 'export' | 'erasure';
  company_uuid: string;
  subject_kind: string;
  subject_ref: string;
  entries: ManifestEntry[];
  legal_hold: { in_force: boolean; note: string };
  status: string;
  dry_run: true;
  executed_at: null;
  note: string;
}

const MAIN_TABLES: { table: string; column: string; personal: boolean }[] = [
  { table: 'users', column: 'company_uuid', personal: true },
  { table: 'did_numbers', column: 'company_uuid', personal: true },
  { table: 'sites', column: 'company_uuid', personal: false },
  { table: 'usage_meter', column: 'company_uuid', personal: true },
  { table: 'company_audit_logs', column: 'company_uuid', personal: true },
  { table: 'company_security_audit_logs', column: 'company_uuid', personal: true },
];

/** Where the subject's data lives. Counts only: nothing is copied out of anywhere. */
export async function buildManifest(companyUuid: string): Promise<ManifestEntry[]> {
  const entries: ManifestEntry[] = [];
  const mainDb = config().db.mainDatabase;

  for (const spec of MAIN_TABLES) {
    if (!(await tableExists(mainDb, spec.table, main(), false))) {
      entries.push({
        source: 'absent',
        location: `${mainDb}.${spec.table}`,
        row_estimate: 0,
        personal_data: spec.personal,
        readable: false,
        note: 'This table does not exist in this database.',
      });
      continue;
    }
    try {
      const n = await scalar<number>(
        main(),
        `SELECT COUNT(*) AS c FROM \`${spec.table}\` WHERE ${collate(`\`${spec.column}\``)} = ${collate('?')}`,
        [companyUuid],
      );
      entries.push({
        source: 'main_db',
        location: `${mainDb}.${spec.table}`,
        row_estimate: Number(n ?? 0),
        personal_data: spec.personal,
        readable: true,
        note: null,
      });
    } catch (err) {
      entries.push({
        source: 'main_db',
        location: `${mainDb}.${spec.table}`,
        row_estimate: 0,
        personal_data: spec.personal,
        readable: false,
        note: `Not readable: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  const company = await one<RowDataPacket>(
    main(),
    `SELECT db_name FROM companies WHERE ${collate('uuid')} = ${collate('?')}`,
    [companyUuid],
  );
  const dbName = company === null ? null : ((company['db_name'] as string | null) ?? null);
  if (dbName === null || dbName === '') {
    entries.push({
      source: 'absent',
      location: 'tenant database',
      row_estimate: 0,
      personal_data: true,
      readable: false,
      note: 'The company row names no database.',
    });
  } else {
    const shape = await tenantShape(dbName);
    if (!shape.readable) {
      entries.push({
        source: 'tenant_db',
        location: dbName,
        row_estimate: 0,
        personal_data: true,
        readable: false,
        note: shape.note,
      });
    } else {
      for (const table of shape.data.tables) {
        entries.push({
          source: 'tenant_db',
          location: `${dbName}.${table}`,
          row_estimate: -1,
          personal_data: table === 'call_history' || table === 'contacts',
          readable: true,
          note: 'Listed, not counted. A row count per table is a full tenant scan and this service will not run one on demand.',
        });
      }
    }
  }

  // Sources this service cannot reach. Named honestly rather than left out.
  entries.push({
    source: 'mongo',
    location: 'did_message_lists / did_sms_lists (shared) and fax_histories (per tenant)',
    row_estimate: 0,
    personal_data: true,
    readable: false,
    note: 'Messages live in MongoDB. platform-api holds no MongoDB credentials and did not look.',
  });
  entries.push({
    source: 'mongo',
    location: 'livekit_agent_daily_analytics',
    row_estimate: 0,
    personal_data: true,
    readable: false,
    note: 'AI usage per company per day. Not read from here.',
  });
  entries.push({
    source: 'object_store',
    location: 'call recordings',
    row_estimate: 0,
    personal_data: true,
    readable: false,
    note: 'Recordings are served by media-api. This service records who may play them, not where they are stored.',
  });

  return entries;
}

export async function createDsrRequest(input: {
  kind: 'export' | 'erasure';
  companyUuid: string;
  subjectKind: string;
  subjectRef: string;
  requestedBy: string | null;
  approvalUuid: string | null;
  note: string | null;
}): Promise<DsrManifest> {
  const uuid = randomUUID();
  const hold = await legalHoldBlocking(input.companyUuid, input.subjectRef);
  const entries = await buildManifest(input.companyUuid);

  let status = input.kind === 'export' ? 'manifest_ready' : 'dry_run_complete';
  if (hold.blocked) status = 'blocked_by_legal_hold';

  await exec(
    control(),
    `INSERT INTO dsr_request (uuid, kind, company_uuid, subject_kind, subject_ref, status,
       requested_by, approval_uuid, dry_run, note)
     VALUES (?,?,?,?,?,?,?,?,1,?)`,
    [
      uuid,
      input.kind,
      input.companyUuid,
      input.subjectKind,
      input.subjectRef,
      status,
      input.requestedBy,
      input.approvalUuid,
      input.note,
    ],
  );

  for (const entry of entries) {
    await exec(
      control(),
      `INSERT INTO dsr_manifest_entry (request_uuid, source, location, row_estimate,
         personal_data, readable, note)
       VALUES (?,?,?,?,?,?,?)`,
      [
        uuid,
        entry.source,
        entry.location.slice(0, 190),
        entry.row_estimate,
        entry.personal_data ? 1 : 0,
        entry.readable ? 1 : 0,
        entry.note === null ? null : entry.note.slice(0, 255),
      ],
    );
  }

  return {
    request_uuid: uuid,
    kind: input.kind,
    company_uuid: input.companyUuid,
    subject_kind: input.subjectKind,
    subject_ref: input.subjectRef,
    entries,
    legal_hold: { in_force: hold.blocked, note: hold.note },
    status,
    dry_run: true,
    executed_at: null,
    note:
      input.kind === 'erasure'
        ? 'DRY RUN ONLY. Nothing was deleted. There is no code path in platform-api that deletes a customer row, and executed_at is always NULL.'
        : 'This is a manifest of where the data lives. No personal data was copied out of any source.',
  };
}

export async function readDsrRequest(uuid: string): Promise<DsrManifest | null> {
  const request = await one<RowDataPacket>(control(), 'SELECT * FROM dsr_request WHERE uuid = ?', [uuid]);
  if (request === null) return null;
  const entries = await rows<RowDataPacket>(
    control(),
    'SELECT * FROM dsr_manifest_entry WHERE request_uuid = ? ORDER BY id ASC',
    [uuid],
  );
  const hold = await legalHoldBlocking(
    String(request['company_uuid']),
    (request['subject_ref'] as string | null) ?? null,
  );
  return {
    request_uuid: uuid,
    kind: String(request['kind']) as 'export' | 'erasure',
    company_uuid: String(request['company_uuid']),
    subject_kind: String(request['subject_kind']),
    subject_ref: String(request['subject_ref']),
    entries: entries.map((e) => ({
      source: String(e['source']) as ManifestEntry['source'],
      location: String(e['location']),
      row_estimate: Number(e['row_estimate']),
      personal_data: Number(e['personal_data']) === 1,
      readable: Number(e['readable']) === 1,
      note: (e['note'] as string | null) ?? null,
    })),
    legal_hold: { in_force: hold.blocked, note: hold.note },
    status: String(request['status']),
    dry_run: true,
    executed_at: null,
    note: 'Dry run only. executed_at is always NULL.',
  };
}
