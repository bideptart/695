// Bulk rate import with a dry-run diff (pack B7).
//
// The file never touches a rate card. It is parsed line by line - never held
// whole in memory - into a staging table, compared against the version in
// force, and the person is shown what would change: what is new, what
// disappears, what moves and by how much, the largest rises, the lines we
// could not read and why, and duplicate prefixes. Only when they confirm THAT
// batch does a draft version appear.

import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control } from '../../db/pool';
import { exec, one, rows, scalar } from '../../db/query';
import { MoneyError, formatMicros, parseMicros } from '../cost/money';
import {
  createDraft,
  findCard,
  findVersion,
  refreshRateCount,
  versionInForce,
  type RateCardVersionRow,
} from './service';

const STAGE_BATCH = 1000;
const SAMPLE_LIMIT = 20;
const MAX_ERRORS_KEPT = 200;

/**
 * The upload is a raw stream, so express.json's 1 MB body limit does not apply
 * to it. Without a bound of its own, one request could read for ever. 32 MiB is
 * roughly 700,000 rate lines, which is seven times the largest card on the
 * platform (92,622 rates).
 */
const MAX_UPLOAD_BYTES = Number(process.env['RATE_IMPORT_MAX_BYTES'] ?? 32 * 1024 * 1024);

export interface StageResult {
  batch_uuid: string;
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  duplicate_rows: number;
  bytes_read: number;
  parse_ms: number;
  peak_heap_bytes: number;
}

export interface StagedRow {
  line_no: number;
  dialprefix: string | null;
  destination: string | null;
  country_prefix: string | null;
  alpha2code: string | null;
  dest_type: string | null;
  rate_micros: number | null;
  first_block_sec: number | null;
  next_block_sec: number | null;
  is_valid: boolean;
  error: string | null;
}

/** A comma-separated line, respecting double quotes. No library, no whole-file buffer. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out.map((f) => f.trim());
}

const HEADER_ALIASES: Record<string, string> = {
  prefix: 'dialprefix',
  dial_prefix: 'dialprefix',
  dialprefix: 'dialprefix',
  code: 'dialprefix',
  rate: 'rate',
  price: 'rate',
  rate_per_minute: 'rate',
  sell_rate: 'rate',
  buy_rate: 'rate',
  destination: 'destination',
  description: 'destination',
  country: 'destination',
  country_prefix: 'country_prefix',
  alpha2code: 'alpha2code',
  iso2: 'alpha2code',
  type: 'dest_type',
  dest_type: 'dest_type',
  first_block_sec: 'first_block_sec',
  billingblock: 'first_block_sec',
  next_block_sec: 'next_block_sec',
  progressiveblock: 'next_block_sec',
};

export function mapHeader(fields: readonly string[]): Record<string, number> {
  const map: Record<string, number> = {};
  fields.forEach((raw, index) => {
    const key = HEADER_ALIASES[raw.toLowerCase().replace(/\s+/g, '_')];
    if (key !== undefined && map[key] === undefined) map[key] = index;
  });
  return map;
}

function readInt(value: string | undefined): number | null {
  if (value === undefined || value.trim().length === 0) return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function parseLine(fields: readonly string[], columns: Record<string, number>, lineNo: number): StagedRow {
  const pick = (name: string): string | undefined => {
    const at = columns[name];
    return at === undefined ? undefined : fields[at];
  };
  const row: StagedRow = {
    line_no: lineNo,
    dialprefix: null,
    destination: pick('destination') ?? null,
    country_prefix: pick('country_prefix') ?? null,
    alpha2code: pick('alpha2code') ?? null,
    dest_type: pick('dest_type') ?? null,
    rate_micros: null,
    first_block_sec: readInt(pick('first_block_sec')),
    next_block_sec: readInt(pick('next_block_sec')),
    is_valid: true,
    error: null,
  };

  const prefix = (pick('dialprefix') ?? '').replace(/\s+/g, '');
  if (prefix.length === 0) {
    row.is_valid = false;
    row.error = 'no dial prefix in this line';
    return row;
  }
  if (!/^\d{1,32}$/.test(prefix)) {
    row.is_valid = false;
    row.error = `dial prefix "${prefix.slice(0, 24)}" is not one to thirty-two digits`;
    return row;
  }
  row.dialprefix = prefix;

  const rate = pick('rate');
  if (rate === undefined || rate.length === 0) {
    row.is_valid = false;
    row.error = 'no rate in this line';
    return row;
  }
  try {
    const micros = parseMicros(rate);
    if (micros < 0) {
      row.is_valid = false;
      row.error = 'a negative rate';
      return row;
    }
    row.rate_micros = micros;
  } catch (err) {
    row.is_valid = false;
    row.error = err instanceof MoneyError ? err.message : 'the rate could not be read';
  }
  return row;
}

async function flush(batchUuid: string, buffer: StagedRow[]): Promise<void> {
  if (buffer.length === 0) return;
  const marks: string[] = [];
  const values: unknown[] = [];
  for (const r of buffer) {
    marks.push('(?,?,?,?,?,?,?,?,?,?,?,?)');
    values.push(
      batchUuid,
      r.line_no,
      r.dialprefix,
      r.destination,
      r.country_prefix,
      r.alpha2code,
      r.dest_type,
      r.rate_micros,
      r.first_block_sec,
      r.next_block_sec,
      r.is_valid ? 1 : 0,
      r.error,
    );
  }
  await exec(
    control(),
    `INSERT INTO rate_import_row
       (batch_uuid, line_no, dialprefix, destination, country_prefix, alpha2code, dest_type,
        rate_micros, first_block_sec, next_block_sec, is_valid, error)
     VALUES ${marks.join(',')}`,
    values,
  );
  buffer.length = 0;
}

export interface StageInput {
  cardUuid: string;
  stream: Readable;
  filename?: string | null;
  currency?: string;
  uploadedBy: string | null;
}

/** Reads the upload line by line and stages it. Memory stays at one batch, whatever the file size. */
export async function stageImport(input: StageInput): Promise<StageResult> {
  const card = await findCard(input.cardUuid);
  if (card === null) throw ApiError.notFound('RATE_CARD_NOT_FOUND', 'No such rate card.');

  const batchUuid = randomUUID();
  const baseVersion = await versionInForce(input.cardUuid, new Date());
  await exec(
    control(),
    `INSERT INTO rate_import_batch (uuid, card_uuid, base_version_uuid, filename, currency, status, uploaded_by)
     VALUES (?,?,?,?,?, 'staged', ?)`,
    [batchUuid, input.cardUuid, baseVersion?.uuid ?? null, input.filename ?? null, input.currency ?? 'USD', input.uploadedBy],
  );

  const startedAt = Date.now();
  const heapAtStart = process.memoryUsage().heapUsed;
  let peakHeap = heapAtStart;
  let bytes = 0;
  let lineNo = 0;
  let total = 0;
  let valid = 0;
  let invalid = 0;
  let columns: Record<string, number> | null = null;
  const buffer: StagedRow[] = [];

  const reader = createInterface({ input: input.stream, crlfDelay: Infinity });
  try {
    for await (const raw of reader) {
      lineNo += 1;
      bytes += Buffer.byteLength(raw, 'utf8') + 1;
      if (bytes > MAX_UPLOAD_BYTES) {
        await exec(
          control(),
          `UPDATE rate_import_batch SET status = 'failed', failure_reason = ? WHERE uuid = ?`,
          [
            `The upload is larger than the ${String(MAX_UPLOAD_BYTES)} byte limit and was stopped at line ${String(lineNo)}. Nothing was applied.`,
            batchUuid,
          ],
        );
        throw ApiError.badRequest(
          'IMPORT_TOO_LARGE',
          `A rate file may be at most ${String(MAX_UPLOAD_BYTES)} bytes. Nothing was applied.`,
        );
      }
      const line = raw.trim();
      if (line.length === 0) continue;

      const fields = splitCsvLine(raw);
      if (columns === null) {
        columns = mapHeader(fields);
        if (columns['dialprefix'] === undefined || columns['rate'] === undefined) {
          await exec(
            control(),
            `UPDATE rate_import_batch SET status = 'failed', failure_reason = ? WHERE uuid = ?`,
            [
              'The first line must name the columns, and must include a dial prefix column and a rate column.',
              batchUuid,
            ],
          );
          throw ApiError.badRequest(
            'CSV_HEADER_MISSING',
            'The first line must name the columns, and must include a dial prefix column (prefix, dialprefix, code) and a rate column (rate, price).',
          );
        }
        continue;
      }

      const parsed = parseLine(fields, columns, lineNo);
      total += 1;
      if (parsed.is_valid) valid += 1;
      else invalid += 1;
      buffer.push(parsed);
      if (buffer.length >= STAGE_BATCH) {
        await flush(batchUuid, buffer);
        const heapNow = process.memoryUsage().heapUsed;
        if (heapNow > peakHeap) peakHeap = heapNow;
      }
    }
    await flush(batchUuid, buffer);
  } finally {
    reader.close();
  }

  const duplicates = await markDuplicates(batchUuid);
  const parseMs = Date.now() - startedAt;

  await exec(
    control(),
    `UPDATE rate_import_batch
        SET total_rows = ?, valid_rows = ?, invalid_rows = ?, duplicate_rows = ?,
            bytes_read = ?, parse_ms = ?, peak_heap_bytes = ?
      WHERE uuid = ?`,
    [total, valid - duplicates, invalid + duplicates, duplicates, bytes, parseMs, peakHeap, batchUuid],
  );

  return {
    batch_uuid: batchUuid,
    total_rows: total,
    valid_rows: valid - duplicates,
    invalid_rows: invalid + duplicates,
    duplicate_rows: duplicates,
    bytes_read: bytes,
    parse_ms: parseMs,
    peak_heap_bytes: peakHeap,
  };
}

/** The last line for a prefix wins; the earlier ones are marked, not silently dropped. */
async function markDuplicates(batchUuid: string): Promise<number> {
  const dupes = await rows<RowDataPacket>(
    control(),
    `SELECT dialprefix, MAX(line_no) AS keep_line, COUNT(*) AS n
       FROM rate_import_row WHERE batch_uuid = ? AND is_valid = 1 AND dialprefix IS NOT NULL
      GROUP BY dialprefix HAVING COUNT(*) > 1`,
    [batchUuid],
  );
  let marked = 0;
  for (let i = 0; i < dupes.length; i += 500) {
    const chunk = dupes.slice(i, i + 500);
    for (const d of chunk) {
      const result = await exec(
        control(),
        `UPDATE rate_import_row
            SET is_valid = 0, error = 'a later line in the same file carries this dial prefix'
          WHERE batch_uuid = ? AND dialprefix = ? AND line_no < ? AND is_valid = 1`,
        [batchUuid, String(d['dialprefix']), Number(d['keep_line'])],
      );
      marked += result.affectedRows;
    }
  }
  return marked;
}

export interface BatchRow extends RowDataPacket {
  uuid: string;
  card_uuid: string;
  base_version_uuid: string | null;
  created_version_uuid: string | null;
  filename: string | null;
  currency: string;
  status: 'staged' | 'confirmed' | 'discarded' | 'failed';
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  duplicate_rows: number;
  bytes_read: number;
  parse_ms: number;
  peak_heap_bytes: number | null;
  diff_summary: string | null;
  failure_reason: string | null;
  uploaded_by: string | null;
  uploaded_at: Date;
  confirmed_by: string | null;
  confirmed_at: Date | null;
}

export async function findBatch(uuid: string): Promise<BatchRow | null> {
  return one<BatchRow>(control(), 'SELECT * FROM rate_import_batch WHERE uuid = ?', [uuid]);
}

export interface DiffChange {
  dialprefix: string;
  destination: string | null;
  old: string;
  new: string;
  change_micros: number;
  change_percent: number | null;
}

export interface DiffReport {
  batch_uuid: string;
  card_uuid: string;
  base_version_uuid: string | null;
  base_version_no: number | null;
  status: string;
  file: { filename: string | null; total_rows: number; bytes_read: number; parse_ms: number; peak_heap_bytes: number | null };
  counts: { added: number; removed: number; changed: number; unchanged: number; invalid: number; duplicates: number };
  percent_bands: Record<string, number>;
  largest_increases: DiffChange[];
  largest_decreases: DiffChange[];
  sample_added: { dialprefix: string; destination: string | null; rate: string }[];
  sample_removed: { dialprefix: string; destination: string | null; rate: string }[];
  invalid_rows: { line_no: number; dialprefix: string | null; reason: string }[];
  note: string;
}

const BANDS: { label: string; from: number; to: number | null }[] = [
  { label: 'down_over_50', from: -Infinity, to: -50 },
  { label: 'down_10_to_50', from: -50, to: -10 },
  { label: 'down_under_10', from: -10, to: 0 },
  { label: 'up_under_10', from: 0, to: 10 },
  { label: 'up_10_to_50', from: 10, to: 50 },
  { label: 'up_over_50', from: 50, to: null },
];

export async function diffFor(batch: BatchRow): Promise<DiffReport> {
  const baseVersion = batch.base_version_uuid === null ? null : await findVersion(batch.base_version_uuid);
  const baseUuid = baseVersion?.uuid ?? '';

  const counts = {
    added: 0,
    removed: 0,
    changed: 0,
    unchanged: 0,
    invalid: batch.invalid_rows,
    duplicates: batch.duplicate_rows,
  };

  counts.added = Number(
    (await scalar<number>(
      control(),
      `SELECT COUNT(*) AS c FROM rate_import_row s
         LEFT JOIN rate_card_version_rate b ON b.version_uuid = ? AND b.dialprefix = s.dialprefix
        WHERE s.batch_uuid = ? AND s.is_valid = 1 AND b.id IS NULL`,
      [baseUuid, batch.uuid],
    )) ?? 0,
  );
  counts.removed = Number(
    (await scalar<number>(
      control(),
      `SELECT COUNT(*) AS c FROM rate_card_version_rate b
         LEFT JOIN rate_import_row s ON s.batch_uuid = ? AND s.is_valid = 1 AND s.dialprefix = b.dialprefix
        WHERE b.version_uuid = ? AND s.id IS NULL`,
      [batch.uuid, baseUuid],
    )) ?? 0,
  );
  counts.changed = Number(
    (await scalar<number>(
      control(),
      `SELECT COUNT(*) AS c FROM rate_import_row s
         JOIN rate_card_version_rate b ON b.version_uuid = ? AND b.dialprefix = s.dialprefix
        WHERE s.batch_uuid = ? AND s.is_valid = 1 AND s.rate_micros <> b.rate_micros`,
      [baseUuid, batch.uuid],
    )) ?? 0,
  );
  counts.unchanged = Number(
    (await scalar<number>(
      control(),
      `SELECT COUNT(*) AS c FROM rate_import_row s
         JOIN rate_card_version_rate b ON b.version_uuid = ? AND b.dialprefix = s.dialprefix
        WHERE s.batch_uuid = ? AND s.is_valid = 1 AND s.rate_micros = b.rate_micros`,
      [baseUuid, batch.uuid],
    )) ?? 0,
  );

  const percent_bands: Record<string, number> = {};
  for (const band of BANDS) {
    const lower = band.from === -Infinity ? null : band.from;
    const clauses: string[] = ['b.rate_micros > 0'];
    const params: unknown[] = [baseUuid, batch.uuid];
    if (lower !== null) {
      clauses.push('((s.rate_micros - b.rate_micros) * 100.0 / b.rate_micros) >= ?');
      params.push(lower);
    }
    if (band.to !== null) {
      clauses.push('((s.rate_micros - b.rate_micros) * 100.0 / b.rate_micros) < ?');
      params.push(band.to);
    }
    percent_bands[band.label] = Number(
      (await scalar<number>(
        control(),
        `SELECT COUNT(*) AS c FROM rate_import_row s
           JOIN rate_card_version_rate b ON b.version_uuid = ? AND b.dialprefix = s.dialprefix
          WHERE s.batch_uuid = ? AND s.is_valid = 1 AND s.rate_micros <> b.rate_micros AND ${clauses.join(' AND ')}`,
        params,
      )) ?? 0,
    );
  }

  const movers = async (direction: 'DESC' | 'ASC'): Promise<DiffChange[]> => {
    const found = await rows<RowDataPacket>(
      control(),
      `SELECT s.dialprefix, s.destination, b.rate_micros AS old_micros, s.rate_micros AS new_micros
         FROM rate_import_row s
         JOIN rate_card_version_rate b ON b.version_uuid = ? AND b.dialprefix = s.dialprefix
        WHERE s.batch_uuid = ? AND s.is_valid = 1 AND s.rate_micros <> b.rate_micros
        ORDER BY (s.rate_micros - b.rate_micros) ${direction} LIMIT ?`,
      [baseUuid, batch.uuid, SAMPLE_LIMIT],
    );
    return found.map((r) => {
      const oldMicros = Number(r['old_micros']);
      const newMicros = Number(r['new_micros']);
      return {
        dialprefix: String(r['dialprefix']),
        destination: (r['destination'] as string | null) ?? null,
        old: formatMicros(oldMicros, 4),
        new: formatMicros(newMicros, 4),
        change_micros: newMicros - oldMicros,
        change_percent:
          oldMicros === 0 ? null : Math.round(((newMicros - oldMicros) / oldMicros) * 10000) / 100,
      };
    });
  };

  const sampleAdded = await rows<RowDataPacket>(
    control(),
    `SELECT s.dialprefix, s.destination, s.rate_micros FROM rate_import_row s
       LEFT JOIN rate_card_version_rate b ON b.version_uuid = ? AND b.dialprefix = s.dialprefix
      WHERE s.batch_uuid = ? AND s.is_valid = 1 AND b.id IS NULL
      ORDER BY s.line_no ASC LIMIT ?`,
    [baseUuid, batch.uuid, SAMPLE_LIMIT],
  );
  const sampleRemoved = await rows<RowDataPacket>(
    control(),
    `SELECT b.dialprefix, b.destination, b.rate_micros FROM rate_card_version_rate b
       LEFT JOIN rate_import_row s ON s.batch_uuid = ? AND s.is_valid = 1 AND s.dialprefix = b.dialprefix
      WHERE b.version_uuid = ? AND s.id IS NULL
      ORDER BY b.dialprefix ASC LIMIT ?`,
    [batch.uuid, baseUuid, SAMPLE_LIMIT],
  );
  const invalidRows = await rows<RowDataPacket>(
    control(),
    `SELECT line_no, dialprefix, error FROM rate_import_row
      WHERE batch_uuid = ? AND is_valid = 0 ORDER BY line_no ASC LIMIT ?`,
    [batch.uuid, MAX_ERRORS_KEPT],
  );

  const note =
    baseVersion === null
      ? 'This card has no published version yet, so every line counts as new. Nothing has been changed by looking at this.'
      : `Compared against version ${String(baseVersion.version_no)}, in force since ${baseVersion.effective_from?.toISOString() ?? 'unknown'}. Nothing has been changed by looking at this.`;

  return {
    batch_uuid: batch.uuid,
    card_uuid: batch.card_uuid,
    base_version_uuid: baseVersion?.uuid ?? null,
    base_version_no: baseVersion?.version_no ?? null,
    status: batch.status,
    file: {
      filename: batch.filename,
      total_rows: batch.total_rows,
      bytes_read: batch.bytes_read,
      parse_ms: batch.parse_ms,
      peak_heap_bytes: batch.peak_heap_bytes,
    },
    counts,
    percent_bands,
    largest_increases: await movers('DESC'),
    largest_decreases: await movers('ASC'),
    sample_added: sampleAdded.map((r) => ({
      dialprefix: String(r['dialprefix']),
      destination: (r['destination'] as string | null) ?? null,
      rate: formatMicros(Number(r['rate_micros']), 4),
    })),
    sample_removed: sampleRemoved.map((r) => ({
      dialprefix: String(r['dialprefix']),
      destination: (r['destination'] as string | null) ?? null,
      rate: formatMicros(Number(r['rate_micros']), 4),
    })),
    invalid_rows: invalidRows.map((r) => ({
      line_no: Number(r['line_no']),
      dialprefix: (r['dialprefix'] as string | null) ?? null,
      reason: String(r['error'] ?? 'refused'),
    })),
    note,
  };
}

export interface ConfirmInput {
  batchUuid: string;
  actorUuid: string | null;
  effectiveFrom?: Date | null;
  note?: string | null;
}

/** Confirming creates a DRAFT. Publishing it is still a separate, two-person act. */
export async function confirmImport(input: ConfirmInput): Promise<{ batch: BatchRow; version: RateCardVersionRow; rates_written: number }> {
  const batch = await findBatch(input.batchUuid);
  if (batch === null) throw ApiError.notFound('IMPORT_NOT_FOUND', 'No such rate import.');
  if (batch.status !== 'staged') {
    throw ApiError.conflict('IMPORT_NOT_STAGED', `This import is ${batch.status}. Only a staged import can be confirmed.`);
  }
  if (batch.valid_rows === 0) {
    throw ApiError.badRequest('IMPORT_EMPTY', 'This import has no usable lines, so it would make an empty card.');
  }

  const version = await createDraft({
    cardUuid: batch.card_uuid,
    effectiveFrom: input.effectiveFrom ?? null,
    currency: batch.currency,
    note: input.note ?? `Bulk import of ${batch.filename ?? 'an uploaded file'}`,
    source: 'import',
    createdBy: input.actorUuid,
  });

  // The staged rows already hold one line per prefix, so this is a straight copy
  // and the row building happens inside MySQL, not in this process.
  await exec(
    control(),
    `INSERT INTO rate_card_version_rate
       (version_uuid, dialprefix, destination, country_prefix, alpha2code, dest_type, rate_micros,
        first_block_sec, next_block_sec)
     SELECT ?, s.dialprefix, s.destination, s.country_prefix, s.alpha2code, s.dest_type, s.rate_micros,
            s.first_block_sec, s.next_block_sec
       FROM rate_import_row s
      WHERE s.batch_uuid = ? AND s.is_valid = 1
     ON DUPLICATE KEY UPDATE rate_micros = VALUES(rate_micros)`,
    [version.uuid, batch.uuid],
  );

  const rateCount = await refreshRateCount(version.uuid);
  await exec(
    control(),
    `UPDATE rate_import_batch SET status = 'confirmed', created_version_uuid = ?, confirmed_by = ?,
            confirmed_at = NOW(3), diff_summary = ? WHERE uuid = ?`,
    [version.uuid, input.actorUuid, JSON.stringify((await diffFor(batch)).counts), batch.uuid],
  );

  const after = await findVersion(version.uuid);
  const updated = await findBatch(batch.uuid);
  if (after === null || updated === null) throw new Error('the import batch or its version vanished');
  return { batch: updated, version: after, rates_written: rateCount };
}

export async function discardImport(uuid: string, actorUuid: string | null): Promise<BatchRow> {
  const batch = await findBatch(uuid);
  if (batch === null) throw ApiError.notFound('IMPORT_NOT_FOUND', 'No such rate import.');
  if (batch.status !== 'staged') {
    throw ApiError.conflict('IMPORT_NOT_STAGED', `This import is ${batch.status} and cannot be discarded.`);
  }
  await exec(control(), 'DELETE FROM rate_import_row WHERE batch_uuid = ?', [uuid]);
  await exec(
    control(),
    `UPDATE rate_import_batch SET status = 'discarded', confirmed_by = ?, confirmed_at = NOW(3) WHERE uuid = ?`,
    [actorUuid, uuid],
  );
  const after = await findBatch(uuid);
  if (after === null) throw new Error('the import batch vanished while discarding it');
  return after;
}
