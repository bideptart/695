// Snapshot importer: turn the rates a card holds RIGHT NOW into version 1.
//
// History has to start somewhere. Today's rates are edited in place, so the
// honest first version is "what the card said on the day we started keeping
// versions" - and that is all this claims to be. It invents nothing, changes
// nothing in mycountrymobile_db, and is a no-op the second time it runs.
//
// Dry run is the default. Nothing is written unless apply is asked for.

import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { one, rows, scalar } from '../../db/query';
import { MoneyError, parseMicros } from '../cost/money';
import {
  findCard,
  insertRateBatch,
  publishVersion,
  refreshRateCount,
  type RateCardVersionRow,
  type RateInput,
  createDraft,
} from './service';

const BATCH = 2000;

export interface SnapshotReport {
  dry_run: boolean;
  card_uuid: string;
  card_name: string | null;
  card_type: string;
  service: string;
  source_table: 'call_rates' | 'sms_rates' | null;
  source_rows: number;
  active_rows: number;
  inactive_rows_skipped: number;
  duplicate_prefixes: number;
  invalid_rows: { line: string; reason: string }[];
  rates_written: number;
  version_uuid: string | null;
  version_no: number | null;
  version_status: string | null;
  already_snapshotted: boolean;
  note: string;
}

interface SourceRateRow extends RowDataPacket {
  id: number;
  dialprefix: string | null;
  destination: string | null;
  country_prefix: string | null;
  alpha2code: string | null;
  type: string | null;
  rate: string;
  billingblock: number | null;
  progressiveblock: number | null;
}

/** CALL cards read call_rates; SMS, MMS and FAX cards read sms_rates. */
export function sourceTableFor(service: string): 'call_rates' | 'sms_rates' | null {
  if (service === 'CALL') return 'call_rates';
  if (service === 'SMS' || service === 'MMS' || service === 'FAX') return 'sms_rates';
  return null;
}

export interface SnapshotInput {
  cardUuid: string;
  apply?: boolean;
  actorUuid?: string | null;
  approvedBy?: string | null;
  effectiveFrom?: Date | null;
  publish?: boolean;
}

export async function snapshotCardToVersionOne(input: SnapshotInput): Promise<SnapshotReport> {
  const apply = input.apply === true;
  const card = await findCard(input.cardUuid);
  if (card === null) throw ApiError.notFound('RATE_CARD_NOT_FOUND', 'No such rate card.');

  const table = sourceTableFor(card.service);
  const existing = await one<RateCardVersionRow>(
    control(),
    `SELECT * FROM rate_card_version WHERE card_uuid = ? AND source = 'snapshot' ORDER BY version_no ASC LIMIT 1`,
    [card.uuid],
  );

  const base: SnapshotReport = {
    dry_run: !apply,
    card_uuid: card.uuid,
    card_name: card.name,
    card_type: card.type,
    service: card.service,
    source_table: table,
    source_rows: 0,
    active_rows: 0,
    inactive_rows_skipped: 0,
    duplicate_prefixes: 0,
    invalid_rows: [],
    rates_written: 0,
    version_uuid: existing?.uuid ?? null,
    version_no: existing?.version_no ?? null,
    version_status: existing?.status ?? null,
    already_snapshotted: existing !== null,
    note: '',
  };

  if (existing !== null) {
    base.note =
      `This card was already snapshotted into version ${String(existing.version_no)}. ` +
      'Nothing was read and nothing was written. Snapshots happen once per card, by design.';
    return base;
  }

  if (table === null) {
    base.note = `A ${card.service} card has no in-place rate table to snapshot. Nothing was done.`;
    return base;
  }

  base.source_rows = Number(
    (await scalar<number>(main(), `SELECT COUNT(*) AS c FROM \`${table}\` WHERE ratecard_uuid = ?`, [
      card.uuid,
    ])) ?? 0,
  );
  base.active_rows = Number(
    (await scalar<number>(
      main(),
      `SELECT COUNT(*) AS c FROM \`${table}\` WHERE ratecard_uuid = ? AND status = 'A'`,
      [card.uuid],
    )) ?? 0,
  );
  base.inactive_rows_skipped = base.source_rows - base.active_rows;
  base.duplicate_prefixes = Number(
    (await scalar<number>(
      main(),
      `SELECT COUNT(*) AS c FROM (
         SELECT dialprefix FROM \`${table}\` WHERE ratecard_uuid = ? AND status = 'A'
          GROUP BY dialprefix HAVING COUNT(*) > 1) d`,
      [card.uuid],
    )) ?? 0,
  );

  let version: RateCardVersionRow | null = null;
  if (apply) {
    version = await createDraft({
      cardUuid: card.uuid,
      effectiveFrom: input.effectiveFrom ?? new Date(),
      note: `Snapshot of the in-place ${table} rows as they stood when versioning began`,
      source: 'snapshot',
      createdBy: input.actorUuid ?? null,
    });
    base.version_uuid = version.uuid;
    base.version_no = version.version_no;
  }

  let lastId = 0;
  let written = 0;
  for (;;) {
    const batch = await rows<SourceRateRow>(
      main(),
      `SELECT id, dialprefix, destination, country_prefix, alpha2code, type, rate,
              billingblock, progressiveblock
         FROM \`${table}\`
        WHERE ratecard_uuid = ? AND status = 'A' AND id > ?
        ORDER BY id ASC LIMIT ?`,
      [card.uuid, lastId, BATCH],
    );
    if (batch.length === 0) break;
    lastId = Number(batch[batch.length - 1]?.id ?? lastId);

    const ready: RateInput[] = [];
    for (const row of batch) {
      const prefix = (row.dialprefix ?? '').trim();
      if (prefix.length === 0 || !/^\d+$/.test(prefix)) {
        if (base.invalid_rows.length < 50) {
          base.invalid_rows.push({
            line: `${table}#${String(row.id)}`,
            reason: prefix.length === 0 ? 'no dial prefix' : `dial prefix "${prefix}" is not digits`,
          });
        }
        continue;
      }
      let micros: number;
      try {
        micros = parseMicros(row.rate);
      } catch (err) {
        if (base.invalid_rows.length < 50) {
          base.invalid_rows.push({
            line: `${table}#${String(row.id)}`,
            reason: err instanceof MoneyError ? err.message : 'the rate could not be read',
          });
        }
        continue;
      }
      ready.push({
        dialprefix: prefix,
        destination: row.destination,
        country_prefix: row.country_prefix,
        alpha2code: row.alpha2code,
        dest_type: row.type,
        rate_micros: micros,
        first_block_sec: row.billingblock ?? null,
        next_block_sec: row.progressiveblock ?? null,
      });
    }

    if (apply && version !== null) {
      await insertRateBatch(version.uuid, ready);
    }
    written += ready.length;
    if (batch.length < BATCH) break;
  }
  base.rates_written = written;

  if (apply && version !== null) {
    await refreshRateCount(version.uuid);
    if (input.publish !== false) {
      const published = await publishVersion({
        versionUuid: version.uuid,
        effectiveFrom: input.effectiveFrom ?? version.effective_from ?? new Date(),
        publishedBy: input.actorUuid ?? 'snapshot',
        approvedBy: input.approvedBy ?? null,
      });
      base.version_status = published.status;
      base.note =
        `Version ${String(published.version_no)} holds ${String(written)} rates, copied from ${table}. ` +
        'It is published and immutable. The in-place rates were not touched.';
    } else {
      base.version_status = 'draft';
      base.note = `Version ${String(version.version_no)} is a draft holding ${String(written)} rates. Publish it when you are ready.`;
    }
  } else {
    base.note =
      `Dry run. ${String(written)} rates would be copied from ${table} into version 1 of this card. ` +
      'Nothing was written. Send apply to do it.';
  }

  return base;
}
