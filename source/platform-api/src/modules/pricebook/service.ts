// The vendor price book (pack D4). Dated rows, never edited in place.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { formatMicros, unitsPerPrice } from '../cost/money';

export const PRICE_UNITS = ['token', '1k_tokens', '1m_tokens', 'char', '1k_chars', 'minute', 'second', 'request'] as const;
export type PriceUnit = (typeof PRICE_UNITS)[number];

export interface PriceRow extends RowDataPacket {
  id: number;
  uuid: string;
  vendor: string;
  sku: string;
  unit: PriceUnit;
  price_micros: number;
  currency: string;
  effective_from: Date | string;
  effective_to: Date | string | null;
  note: string | null;
  supersedes_uuid: string | null;
  created_by: string | null;
  created_at: Date;
}

export function priceView(row: PriceRow): Record<string, unknown> {
  return {
    uuid: row.uuid,
    vendor: row.vendor,
    sku: row.sku,
    unit: row.unit,
    price_micros: row.price_micros,
    price: formatMicros(row.price_micros, 6),
    units_per_price: unitsPerPrice(row.unit),
    currency: row.currency,
    effective_from: asDateString(row.effective_from),
    effective_to: row.effective_to === null ? null : asDateString(row.effective_to),
    note: row.note,
    supersedes_uuid: row.supersedes_uuid,
    created_by: row.created_by,
    created_at: row.created_at,
    immutable: true,
  };
}

/** MySQL DATE comes back as a string in this driver's configuration; be exact either way. */
export function asDateString(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

export async function findPrice(uuid: string): Promise<PriceRow | null> {
  return one<PriceRow>(control(), 'SELECT * FROM vendor_price_book WHERE uuid = ?', [uuid]);
}

export interface ListPricesInput {
  vendor?: string | null;
  sku?: string | null;
  onDate?: string | null;
  limit: number;
}

export async function listPrices(input: ListPricesInput): Promise<PriceRow[]> {
  const where: string[] = ['1 = 1'];
  const params: unknown[] = [];
  if (input.vendor) {
    where.push('vendor = ?');
    params.push(input.vendor);
  }
  if (input.sku) {
    where.push('sku = ?');
    params.push(input.sku);
  }
  if (input.onDate) {
    where.push('effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)');
    params.push(input.onDate, input.onDate);
  }
  params.push(input.limit);
  return rows<PriceRow>(
    control(),
    `SELECT * FROM vendor_price_book WHERE ${where.join(' AND ')}
      ORDER BY vendor ASC, sku ASC, effective_from DESC LIMIT ?`,
    params,
  );
}

/** The price that applied on a day: the latest row dated at or before it, not yet ended. */
export async function priceInForce(vendor: string, sku: string, onDate: string): Promise<PriceRow | null> {
  return one<PriceRow>(
    control(),
    `SELECT * FROM vendor_price_book
      WHERE vendor = ? AND sku = ? AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC LIMIT 1`,
    [vendor, sku, onDate, onDate],
  );
}

export interface AddPriceInput {
  vendor: string;
  sku: string;
  unit: PriceUnit;
  priceMicros: number;
  currency: string;
  effectiveFrom: string;
  note?: string | null;
  createdBy: string | null;
}

export interface AddPriceResult {
  price: PriceRow;
  supersedes: PriceRow | null;
  affects_history: boolean;
  note: string;
}

/**
 * Adds a dated price. A correction is a NEW row, never an edit: the database
 * refuses an update to any of the fields that matter, so a figure computed
 * last month cannot move under somebody.
 */
export async function addPrice(input: AddPriceInput): Promise<AddPriceResult> {
  const clash = await one<PriceRow>(
    control(),
    'SELECT * FROM vendor_price_book WHERE vendor = ? AND sku = ? AND effective_from = ?',
    [input.vendor, input.sku, input.effectiveFrom],
  );
  if (clash !== null) {
    throw ApiError.conflict(
      'PRICE_ALREADY_DATED',
      `${input.vendor}/${input.sku} already has a price effective ${input.effectiveFrom}. A price is never edited: choose a different date.`,
    );
  }

  const previous = await priceInForce(input.vendor, input.sku, input.effectiveFrom);
  const latest = await one<PriceRow>(
    control(),
    'SELECT * FROM vendor_price_book WHERE vendor = ? AND sku = ? ORDER BY effective_from DESC LIMIT 1',
    [input.vendor, input.sku],
  );
  const affectsHistory = latest !== null && asDateString(latest.effective_from) > input.effectiveFrom;

  const uuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO vendor_price_book
       (uuid, vendor, sku, unit, price_micros, currency, effective_from, note, supersedes_uuid, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      uuid,
      input.vendor,
      input.sku,
      input.unit,
      input.priceMicros,
      input.currency,
      input.effectiveFrom,
      input.note ?? null,
      previous?.uuid ?? null,
      input.createdBy,
    ],
  );
  const created = await findPrice(uuid);
  if (created === null) throw new Error('vendor_price_book row vanished immediately after insert');

  return {
    price: created,
    supersedes: previous,
    affects_history: affectsHistory,
    note: affectsHistory
      ? 'This price is dated BEFORE a price that already exists, so recomputing an affected day will change a figure that was already reported. That is allowed, and it is deliberate, but it is not invisible.'
      : 'Figures already computed for earlier days do not move. Recompute the days from this date onwards to use it.',
  };
}

/** Ending a price is the one change a row allows, and only once. */
export async function endPrice(uuid: string, effectiveTo: string): Promise<PriceRow> {
  const price = await findPrice(uuid);
  if (price === null) throw ApiError.notFound('PRICE_NOT_FOUND', 'No such price.');
  if (price.effective_to !== null) {
    throw ApiError.conflict('PRICE_ALREADY_ENDED', 'That price already has an end date, and it is set once.');
  }
  if (effectiveTo < asDateString(price.effective_from)) {
    throw ApiError.badRequest('END_BEFORE_START', 'A price cannot end before it starts.');
  }
  await exec(control(), 'UPDATE vendor_price_book SET effective_to = ? WHERE uuid = ?', [effectiveTo, uuid]);
  const after = await findPrice(uuid);
  if (after === null) throw new Error('vendor_price_book row vanished while ending it');
  return after;
}
