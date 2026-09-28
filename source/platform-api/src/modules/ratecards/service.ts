// Rate card versions: draft, publish, retire, and "what was the rate at 14:32".
//
// The cards themselves stay where they are, in mycountrymobile_db.ratecards,
// and their in-place rates are left untouched. A version is a separate,
// dated, immutable copy in mcm_control, and the switch keeps reading what it
// reads today until somebody deliberately points it here.

import { createHash, randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows, scalar, transaction } from '../../db/query';
import { DEFAULT_ROUNDING, type Rounding, type RoundingRule } from '../cost/money';

export type VersionStatus = 'draft' | 'published' | 'retired';
export type CardType = 'Buy' | 'Sell';

export interface RateCardRow extends RowDataPacket {
  id: number;
  uuid: string;
  name: string | null;
  service: string;
  type: CardType;
  total_rates: number;
}

export interface RateCardVersionRow extends RowDataPacket {
  id: number;
  uuid: string;
  card_uuid: string;
  card_type: CardType;
  service: string;
  provider_uuid: string | null;
  version_no: number;
  status: VersionStatus;
  effective_from: Date | null;
  first_block_sec: number;
  next_block_sec: number;
  rounding: Rounding;
  currency: string;
  rate_count: number;
  checksum: string | null;
  note: string | null;
  source: string;
  created_by: string | null;
  created_at: Date;
  published_by: string | null;
  approved_by: string | null;
  published_at: Date | null;
  retired_at: Date | null;
}

export interface VersionRateRow extends RowDataPacket {
  id: number;
  version_uuid: string;
  dialprefix: string;
  destination: string | null;
  country_prefix: string | null;
  alpha2code: string | null;
  dest_type: string | null;
  rate_micros: number;
  first_block_sec: number | null;
  next_block_sec: number | null;
}

export interface RateInput {
  dialprefix: string;
  destination?: string | null;
  country_prefix?: string | null;
  alpha2code?: string | null;
  dest_type?: string | null;
  rate_micros: number;
  first_block_sec?: number | null;
  next_block_sec?: number | null;
}

const RATE_INSERT_COLUMNS =
  '(version_uuid, dialprefix, destination, country_prefix, alpha2code, dest_type, rate_micros, first_block_sec, next_block_sec)';

export function roundingOf(version: RateCardVersionRow): RoundingRule {
  return {
    first_block_sec: version.first_block_sec,
    next_block_sec: version.next_block_sec,
    round: version.rounding,
  };
}

export async function findCard(uuid: string): Promise<RateCardRow | null> {
  return one<RateCardRow>(
    main(),
    'SELECT id, uuid, name, service, type, total_rates FROM ratecards WHERE uuid = ?',
    [uuid],
  );
}

export async function listCards(filter: { type?: CardType; limit: number }): Promise<RateCardRow[]> {
  const where = filter.type ? 'WHERE type = ?' : '';
  const params: unknown[] = filter.type ? [filter.type, filter.limit] : [filter.limit];
  return rows<RateCardRow>(
    main(),
    `SELECT id, uuid, name, service, type, total_rates FROM ratecards ${where} ORDER BY id ASC LIMIT ?`,
    params,
  );
}

export async function findVersion(uuid: string): Promise<RateCardVersionRow | null> {
  return one<RateCardVersionRow>(control(), 'SELECT * FROM rate_card_version WHERE uuid = ?', [uuid]);
}

export async function listVersions(cardUuid: string): Promise<RateCardVersionRow[]> {
  return rows<RateCardVersionRow>(
    control(),
    'SELECT * FROM rate_card_version WHERE card_uuid = ? ORDER BY version_no DESC',
    [cardUuid],
  );
}

export async function versionSummaries(cardUuids: readonly string[]): Promise<Map<string, {
  versions: number;
  published: number;
  latest_version_no: number | null;
  in_force_uuid: string | null;
}>> {
  const out = new Map<string, { versions: number; published: number; latest_version_no: number | null; in_force_uuid: string | null }>();
  if (cardUuids.length === 0) return out;
  const marks = cardUuids.map(() => '?').join(',');
  const found = await rows<RowDataPacket>(
    control(),
    `SELECT card_uuid,
            COUNT(*) AS versions,
            SUM(status = 'published') AS published,
            MAX(version_no) AS latest_version_no
       FROM rate_card_version WHERE card_uuid IN (${marks}) GROUP BY card_uuid`,
    [...cardUuids],
  );
  for (const row of found) {
    const cardUuid = String(row['card_uuid']);
    const inForce = await versionInForce(cardUuid, new Date());
    out.set(cardUuid, {
      versions: Number(row['versions'] ?? 0),
      published: Number(row['published'] ?? 0),
      latest_version_no: row['latest_version_no'] === null ? null : Number(row['latest_version_no']),
      in_force_uuid: inForce?.uuid ?? null,
    });
  }
  return out;
}

export interface CreateDraftInput {
  cardUuid: string;
  copyFromVersionUuid?: string | null;
  effectiveFrom?: Date | null;
  rounding?: Partial<RoundingRule>;
  currency?: string;
  note?: string | null;
  providerUuid?: string | null;
  source?: string;
  createdBy: string | null;
}

/** Creates the next draft for a card. Only one draft at a time, so two people cannot edit past each other. */
export async function createDraft(input: CreateDraftInput): Promise<RateCardVersionRow> {
  const card = await findCard(input.cardUuid);
  if (card === null) throw ApiError.notFound('RATE_CARD_NOT_FOUND', 'No such rate card.');

  const openDraft = await one<RateCardVersionRow>(
    control(),
    `SELECT * FROM rate_card_version WHERE card_uuid = ? AND status = 'draft' LIMIT 1`,
    [input.cardUuid],
  );
  if (openDraft !== null) {
    throw ApiError.conflict(
      'DRAFT_ALREADY_OPEN',
      `Version ${String(openDraft.version_no)} of this card is already a draft. Publish or discard it first.`,
    );
  }

  let base: RateCardVersionRow | null = null;
  if (input.copyFromVersionUuid) {
    base = await findVersion(input.copyFromVersionUuid);
    if (base === null) throw ApiError.notFound('VERSION_NOT_FOUND', 'No such rate card version to copy.');
    if (base.card_uuid !== input.cardUuid) {
      throw ApiError.badRequest('VERSION_WRONG_CARD', 'That version belongs to a different rate card.');
    }
  }

  const nextNo = (await scalar<number>(
    control(),
    'SELECT COALESCE(MAX(version_no), 0) + 1 AS n FROM rate_card_version WHERE card_uuid = ?',
    [input.cardUuid],
  )) ?? 1;

  const uuid = randomUUID();
  const rule: RoundingRule = {
    first_block_sec: input.rounding?.first_block_sec ?? base?.first_block_sec ?? DEFAULT_ROUNDING.first_block_sec,
    next_block_sec: input.rounding?.next_block_sec ?? base?.next_block_sec ?? DEFAULT_ROUNDING.next_block_sec,
    round: input.rounding?.round ?? base?.rounding ?? DEFAULT_ROUNDING.round,
  };

  await exec(
    control(),
    `INSERT INTO rate_card_version
       (uuid, card_uuid, card_type, service, provider_uuid, version_no, status, effective_from,
        first_block_sec, next_block_sec, rounding, currency, note, source, created_by)
     VALUES (?,?,?,?,?,?,'draft',?,?,?,?,?,?,?,?)`,
    [
      uuid,
      input.cardUuid,
      card.type,
      card.service,
      input.providerUuid ?? base?.provider_uuid ?? null,
      Number(nextNo),
      input.effectiveFrom ?? null,
      rule.first_block_sec,
      rule.next_block_sec,
      rule.round,
      input.currency ?? base?.currency ?? 'USD',
      input.note ?? null,
      input.source ?? 'manual',
      input.createdBy,
    ],
  );

  if (base !== null) {
    await exec(
      control(),
      `INSERT INTO rate_card_version_rate ${RATE_INSERT_COLUMNS}
       SELECT ?, dialprefix, destination, country_prefix, alpha2code, dest_type, rate_micros,
              first_block_sec, next_block_sec
         FROM rate_card_version_rate WHERE version_uuid = ?`,
      [uuid, base.uuid],
    );
    await refreshRateCount(uuid);
  }

  const created = await findVersion(uuid);
  if (created === null) throw new Error('rate_card_version row vanished immediately after insert');
  return created;
}

export async function requireDraft(uuid: string): Promise<RateCardVersionRow> {
  const version = await findVersion(uuid);
  if (version === null) throw ApiError.notFound('VERSION_NOT_FOUND', 'No such rate card version.');
  if (version.status !== 'draft') {
    throw ApiError.conflict(
      'VERSION_IMMUTABLE',
      `Version ${String(version.version_no)} is ${version.status}. A published version never changes; make a new draft.`,
    );
  }
  return version;
}

export async function upsertRate(versionUuid: string, rate: RateInput): Promise<'inserted' | 'updated'> {
  const existing = await one<VersionRateRow>(
    control(),
    'SELECT id FROM rate_card_version_rate WHERE version_uuid = ? AND dialprefix = ?',
    [versionUuid, rate.dialprefix],
  );
  await exec(
    control(),
    `INSERT INTO rate_card_version_rate ${RATE_INSERT_COLUMNS} VALUES (?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE destination = VALUES(destination), country_prefix = VALUES(country_prefix),
       alpha2code = VALUES(alpha2code), dest_type = VALUES(dest_type), rate_micros = VALUES(rate_micros),
       first_block_sec = VALUES(first_block_sec), next_block_sec = VALUES(next_block_sec)`,
    [
      versionUuid,
      rate.dialprefix,
      rate.destination ?? null,
      rate.country_prefix ?? null,
      rate.alpha2code ?? null,
      rate.dest_type ?? null,
      rate.rate_micros,
      rate.first_block_sec ?? null,
      rate.next_block_sec ?? null,
    ],
  );
  await refreshRateCount(versionUuid);
  return existing === null ? 'inserted' : 'updated';
}

export async function deleteRate(versionUuid: string, dialprefix: string): Promise<boolean> {
  const result = await exec(
    control(),
    'DELETE FROM rate_card_version_rate WHERE version_uuid = ? AND dialprefix = ?',
    [versionUuid, dialprefix],
  );
  if (result.affectedRows > 0) await refreshRateCount(versionUuid);
  return result.affectedRows > 0;
}

export async function refreshRateCount(versionUuid: string): Promise<number> {
  const n =
    (await scalar<number>(
      control(),
      'SELECT COUNT(*) AS c FROM rate_card_version_rate WHERE version_uuid = ?',
      [versionUuid],
    )) ?? 0;
  await exec(control(), 'UPDATE rate_card_version SET rate_count = ? WHERE uuid = ? AND status = ?', [
    Number(n),
    versionUuid,
    'draft',
  ]);
  return Number(n);
}

/**
 * A checksum over every rate, read in pages so a 92,622-row card does not have
 * to be held in memory to be hashed.
 */
export async function checksumOf(versionUuid: string): Promise<{ checksum: string; rate_count: number }> {
  const hash = createHash('sha256');
  const page = 5000;
  let lastPrefix = '';
  let count = 0;
  for (;;) {
    const batch = await rows<VersionRateRow>(
      control(),
      `SELECT dialprefix, dest_type, rate_micros, first_block_sec, next_block_sec
         FROM rate_card_version_rate
        WHERE version_uuid = ? AND dialprefix > ?
        ORDER BY dialprefix ASC LIMIT ?`,
      [versionUuid, lastPrefix, page],
    );
    if (batch.length === 0) break;
    for (const r of batch) {
      hash.update(
        `${r.dialprefix}|${r.dest_type ?? ''}|${String(r.rate_micros)}|${String(r.first_block_sec ?? '')}|${String(r.next_block_sec ?? '')}\n`,
      );
      count += 1;
    }
    lastPrefix = batch[batch.length - 1]?.dialprefix ?? lastPrefix;
    if (batch.length < page) break;
  }
  return { checksum: hash.digest('hex'), rate_count: count };
}

export interface PublishInput {
  versionUuid: string;
  effectiveFrom?: Date | null;
  publishedBy: string;
  approvedBy: string | null;
}

/** Publishing makes the version immutable. The database refuses any later change as well. */
export async function publishVersion(input: PublishInput): Promise<RateCardVersionRow> {
  const version = await requireDraft(input.versionUuid);
  const effectiveFrom = input.effectiveFrom ?? version.effective_from ?? new Date();
  const { checksum, rate_count } = await checksumOf(version.uuid);

  const clash = await one<RateCardVersionRow>(
    control(),
    `SELECT uuid, version_no FROM rate_card_version
      WHERE card_uuid = ? AND status IN ('published','retired') AND effective_from = ? LIMIT 1`,
    [version.card_uuid, effectiveFrom],
  );
  if (clash !== null) {
    throw ApiError.conflict(
      'EFFECTIVE_FROM_CLASH',
      `Version ${String(clash.version_no)} already takes effect at that moment. Two versions cannot be in force at once.`,
    );
  }

  await exec(
    control(),
    `UPDATE rate_card_version
        SET status = 'published', effective_from = ?, rate_count = ?, checksum = ?,
            published_by = ?, approved_by = ?, published_at = NOW(3)
      WHERE uuid = ? AND status = 'draft'`,
    [effectiveFrom, rate_count, checksum, input.publishedBy, input.approvedBy, version.uuid],
  );

  const published = await findVersion(version.uuid);
  if (published === null || published.status !== 'published') {
    throw ApiError.conflict('PUBLISH_FAILED', 'That version was no longer a draft when we went to publish it.');
  }
  return published;
}

export async function retireVersion(uuid: string): Promise<RateCardVersionRow> {
  const version = await findVersion(uuid);
  if (version === null) throw ApiError.notFound('VERSION_NOT_FOUND', 'No such rate card version.');
  if (version.status !== 'published') {
    throw ApiError.conflict('NOT_PUBLISHED', 'Only a published version can be retired.');
  }
  await exec(
    control(),
    `UPDATE rate_card_version SET status = 'retired', retired_at = NOW(3) WHERE uuid = ? AND status = 'published'`,
    [uuid],
  );
  const after = await findVersion(uuid);
  if (after === null) throw new Error('rate_card_version row vanished while retiring it');
  return after;
}

/** Discarding a draft is the only deletion this lane allows, and only while it is a draft. */
export async function discardDraft(uuid: string): Promise<void> {
  await requireDraft(uuid);
  await transaction(control(), async (conn: PoolConnection) => {
    await exec(conn, 'DELETE FROM rate_card_version_rate WHERE version_uuid = ?', [uuid]);
    await exec(conn, `DELETE FROM rate_card_version WHERE uuid = ? AND status = 'draft'`, [uuid]);
  });
}

/**
 * The version in force at a moment: the published version with the latest
 * effective_from at or before it. A retired version is still the right answer
 * for a call made while it was in force - retiring it does not rewrite history.
 */
export async function versionInForce(cardUuid: string, at: Date): Promise<RateCardVersionRow | null> {
  return one<RateCardVersionRow>(
    control(),
    `SELECT * FROM rate_card_version
      WHERE card_uuid = ? AND status IN ('published','retired') AND effective_from IS NOT NULL
        AND effective_from <= ?
      ORDER BY effective_from DESC, version_no DESC LIMIT 1`,
    [cardUuid, at],
  );
}

/** Every prefix of a dialled number, longest first, so the lookup uses the unique index. */
export function prefixCandidates(number: string): string[] {
  const digits = number.replace(/\D+/g, '');
  const out: string[] = [];
  for (let len = Math.min(digits.length, 32); len >= 1; len -= 1) {
    out.push(digits.slice(0, len));
  }
  return out;
}

export interface RateLookup {
  version: RateCardVersionRow;
  rate: VersionRateRow | null;
  matched_prefix: string | null;
  rounding: RoundingRule;
}

/** Longest-prefix match inside one version. No match is UNRATED, never a guess. */
export async function rateInVersion(version: RateCardVersionRow, number: string): Promise<RateLookup> {
  const candidates = prefixCandidates(number);
  if (candidates.length === 0) {
    return { version, rate: null, matched_prefix: null, rounding: roundingOf(version) };
  }
  const marks = candidates.map(() => '?').join(',');
  const found = await one<VersionRateRow>(
    control(),
    `SELECT * FROM rate_card_version_rate
      WHERE version_uuid = ? AND dialprefix IN (${marks})
      ORDER BY LENGTH(dialprefix) DESC LIMIT 1`,
    [version.uuid, ...candidates],
  );
  return {
    version,
    rate: found,
    matched_prefix: found?.dialprefix ?? null,
    rounding: found
      ? {
          first_block_sec: found.first_block_sec ?? version.first_block_sec,
          next_block_sec: found.next_block_sec ?? version.next_block_sec,
          round: version.rounding,
        }
      : roundingOf(version),
  };
}

/** "What did this number cost on that card at that moment." */
export async function rateInForce(cardUuid: string, number: string, at: Date): Promise<RateLookup | null> {
  const version = await versionInForce(cardUuid, at);
  if (version === null) return null;
  return rateInVersion(version, number);
}

export async function listRates(
  versionUuid: string,
  opts: { afterPrefix?: string | null; limit: number; prefix?: string | null },
): Promise<VersionRateRow[]> {
  const params: unknown[] = [versionUuid, opts.afterPrefix ?? ''];
  let where = 'version_uuid = ? AND dialprefix > ?';
  if (opts.prefix) {
    where += ' AND dialprefix LIKE ?';
    params.push(`${opts.prefix.replace(/[%_]/g, '')}%`);
  }
  params.push(opts.limit);
  return rows<VersionRateRow>(
    control(),
    `SELECT * FROM rate_card_version_rate WHERE ${where} ORDER BY dialprefix ASC LIMIT ?`,
    params,
  );
}

/** Inserts rates in bounded batches; used by both importers. */
export async function insertRateBatch(
  versionUuid: string,
  batch: readonly RateInput[],
  conn?: PoolConnection,
): Promise<number> {
  if (batch.length === 0) return 0;
  const values: unknown[] = [];
  const marks: string[] = [];
  for (const r of batch) {
    marks.push('(?,?,?,?,?,?,?,?,?)');
    values.push(
      versionUuid,
      r.dialprefix,
      r.destination ?? null,
      r.country_prefix ?? null,
      r.alpha2code ?? null,
      r.dest_type ?? null,
      r.rate_micros,
      r.first_block_sec ?? null,
      r.next_block_sec ?? null,
    );
  }
  const result = await exec(
    conn ?? control(),
    `INSERT INTO rate_card_version_rate ${RATE_INSERT_COLUMNS} VALUES ${marks.join(',')}
     ON DUPLICATE KEY UPDATE destination = VALUES(destination), country_prefix = VALUES(country_prefix),
       alpha2code = VALUES(alpha2code), dest_type = VALUES(dest_type), rate_micros = VALUES(rate_micros),
       first_block_sec = VALUES(first_block_sec), next_block_sec = VALUES(next_block_sec)`,
    values,
  );
  return result.affectedRows;
}
