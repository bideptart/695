// What a number costs us, per country and type, dated (pack D3).
//
// did_countries_package_cost holds 56 countries of placeholders - measured on
// 181, read-only, 21 September 2026: local 1, mobile 0, tollfree 1. Those are
// not prices. The importer copies them so the table is not empty, and marks
// EVERY row is_placeholder = 1, which the API returns, so a console can put an
// honest label on the figure instead of printing 1.00 as though we knew.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { formatMicros, parseMicros } from '../cost/money';
import { asDateString } from './service';

export const DID_TYPES = ['LOCAL', 'MOBILE', 'TOLLFREE', 'NATIONAL'] as const;
export type DidType = (typeof DID_TYPES)[number];

const PACKAGE_TYPE_MAP: Record<string, DidType> = {
  LOCAL_DID: 'LOCAL',
  MOBILE_DID: 'MOBILE',
  TOLLFREE_DID: 'TOLLFREE',
  NATIONAL_DID: 'NATIONAL',
};

export interface DidCostRow extends RowDataPacket {
  id: number;
  uuid: string;
  country_iso2: string;
  country_name: string | null;
  dial_code: string | null;
  did_type: DidType;
  monthly_cost_micros: number;
  setup_cost_micros: number;
  currency: string;
  effective_from: Date | string;
  effective_to: Date | string | null;
  is_placeholder: number;
  source: string;
  note: string | null;
  created_by: string | null;
  created_at: Date;
}

export function didCostView(row: DidCostRow): Record<string, unknown> {
  return {
    uuid: row.uuid,
    country_iso2: row.country_iso2,
    country_name: row.country_name,
    dial_code: row.dial_code,
    did_type: row.did_type,
    monthly_cost_micros: row.monthly_cost_micros,
    monthly_cost: formatMicros(row.monthly_cost_micros, 4),
    setup_cost_micros: row.setup_cost_micros,
    setup_cost: formatMicros(row.setup_cost_micros, 4),
    currency: row.currency,
    effective_from: asDateString(row.effective_from),
    effective_to: row.effective_to === null ? null : asDateString(row.effective_to),
    is_placeholder: row.is_placeholder === 1,
    honesty_label:
      row.is_placeholder === 1
        ? 'Placeholder, not a real vendor price. Do not show this as cost without saying so.'
        : null,
    source: row.source,
    note: row.note,
  };
}

export async function listDidCosts(input: {
  country?: string | null;
  didType?: DidType | null;
  onDate?: string | null;
  placeholdersOnly?: boolean;
  limit: number;
}): Promise<DidCostRow[]> {
  const where: string[] = ['1 = 1'];
  const params: unknown[] = [];
  if (input.country) {
    where.push('country_iso2 = ?');
    params.push(input.country.toUpperCase());
  }
  if (input.didType) {
    where.push('did_type = ?');
    params.push(input.didType);
  }
  if (input.onDate) {
    where.push('effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)');
    params.push(input.onDate, input.onDate);
  }
  if (input.placeholdersOnly === true) where.push('is_placeholder = 1');
  params.push(input.limit);
  return rows<DidCostRow>(
    control(),
    `SELECT * FROM did_cost WHERE ${where.join(' AND ')}
      ORDER BY country_iso2 ASC, did_type ASC, effective_from DESC LIMIT ?`,
    params,
  );
}

export async function didCostInForce(
  country: string,
  didType: DidType,
  onDate: string,
): Promise<DidCostRow | null> {
  return one<DidCostRow>(
    control(),
    `SELECT * FROM did_cost
      WHERE country_iso2 = ? AND did_type = ? AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC LIMIT 1`,
    [country.toUpperCase(), didType, onDate, onDate],
  );
}

export interface AddDidCostInput {
  countryIso2: string;
  countryName?: string | null;
  dialCode?: string | null;
  didType: DidType;
  monthlyCostMicros: number;
  setupCostMicros: number;
  currency: string;
  effectiveFrom: string;
  isPlaceholder: boolean;
  source?: string;
  note?: string | null;
  createdBy: string | null;
}

export async function addDidCost(input: AddDidCostInput): Promise<DidCostRow> {
  const country = input.countryIso2.toUpperCase();
  const clash = await one<DidCostRow>(
    control(),
    'SELECT * FROM did_cost WHERE country_iso2 = ? AND did_type = ? AND effective_from = ?',
    [country, input.didType, input.effectiveFrom],
  );
  if (clash !== null) {
    throw ApiError.conflict(
      'DID_COST_ALREADY_DATED',
      `${country}/${input.didType} already has a cost effective ${input.effectiveFrom}. Choose a different date.`,
    );
  }
  const uuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO did_cost
       (uuid, country_iso2, country_name, dial_code, did_type, monthly_cost_micros, setup_cost_micros,
        currency, effective_from, is_placeholder, source, note, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      uuid,
      country,
      input.countryName ?? null,
      input.dialCode ?? null,
      input.didType,
      input.monthlyCostMicros,
      input.setupCostMicros,
      input.currency,
      input.effectiveFrom,
      input.isPlaceholder ? 1 : 0,
      input.source ?? 'manual',
      input.note ?? null,
      input.createdBy,
    ],
  );
  const created = await one<DidCostRow>(control(), 'SELECT * FROM did_cost WHERE uuid = ?', [uuid]);
  if (created === null) throw new Error('did_cost row vanished immediately after insert');
  return created;
}

interface PackageCostRow extends RowDataPacket {
  country_code_iso2: string | null;
  country_name: string | null;
  dial_code: string | null;
  packages_cost: unknown;
  local: unknown;
  toll_free: unknown;
}

export interface DidImportReport {
  dry_run: boolean;
  effective_from: string;
  countries_read: number;
  rows_would_write: number;
  rows_written: number;
  rows_already_present: number;
  skipped: { country: string; reason: string }[];
  sample: { country_iso2: string; did_type: DidType; monthly_cost: string; is_placeholder: boolean }[];
  note: string;
}

function parseJson(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value;
}

/**
 * Copies did_countries_package_cost into dated cost rows, every one marked a
 * placeholder. Dry run by default, and a no-op on a second run for the same date.
 */
export async function importPlaceholderDidCosts(input: {
  apply?: boolean;
  effectiveFrom: string;
  currency?: string;
  actorUuid?: string | null;
}): Promise<DidImportReport> {
  const apply = input.apply === true;
  const currency = input.currency ?? 'USD';
  const countries = await rows<PackageCostRow>(
    main(),
    `SELECT country_code_iso2, country_name, dial_code, packages_cost, local, toll_free
       FROM did_countries_package_cost WHERE status = 1 ORDER BY id ASC`,
  );

  const report: DidImportReport = {
    dry_run: !apply,
    effective_from: input.effectiveFrom,
    countries_read: countries.length,
    rows_would_write: 0,
    rows_written: 0,
    rows_already_present: 0,
    skipped: [],
    sample: [],
    note: '',
  };

  for (const country of countries) {
    const iso2 = (country.country_code_iso2 ?? '').trim().toUpperCase();
    if (iso2.length === 0) {
      report.skipped.push({ country: country.country_name ?? 'unnamed', reason: 'no ISO-2 country code' });
      continue;
    }
    const packages = parseJson(country.packages_cost);
    if (!Array.isArray(packages) || packages.length === 0) {
      report.skipped.push({ country: iso2, reason: 'no packages_cost entries' });
      continue;
    }

    for (const entry of packages as { cost?: unknown; type?: unknown }[]) {
      const didType = PACKAGE_TYPE_MAP[typeof entry.type === 'string' ? entry.type : ''];
      if (didType === undefined) continue;
      let micros: number;
      try {
        micros = parseMicros(typeof entry.cost === 'number' || typeof entry.cost === 'string' ? entry.cost : 0);
      } catch {
        report.skipped.push({ country: iso2, reason: `cost for ${String(entry.type)} could not be read` });
        continue;
      }

      const existing = await one<DidCostRow>(
        control(),
        'SELECT uuid FROM did_cost WHERE country_iso2 = ? AND did_type = ? AND effective_from = ?',
        [iso2, didType, input.effectiveFrom],
      );
      if (existing !== null) {
        report.rows_already_present += 1;
        continue;
      }

      report.rows_would_write += 1;
      if (report.sample.length < 10) {
        report.sample.push({
          country_iso2: iso2,
          did_type: didType,
          monthly_cost: formatMicros(micros, 4),
          is_placeholder: true,
        });
      }
      if (apply) {
        await addDidCost({
          countryIso2: iso2,
          countryName: country.country_name,
          dialCode: country.dial_code,
          didType,
          monthlyCostMicros: micros,
          setupCostMicros: 0,
          currency,
          effectiveFrom: input.effectiveFrom,
          isPlaceholder: true,
          source: 'did_countries_package_cost',
          note: 'Copied from the existing placeholder table. Not a vendor price.',
          createdBy: input.actorUuid ?? null,
        });
        report.rows_written += 1;
      }
    }
  }

  report.note = apply
    ? `${String(report.rows_written)} cost rows written, every one marked a placeholder. ${String(report.rows_already_present)} were already there, so running this again changes nothing.`
    : `Dry run. ${String(report.rows_would_write)} cost rows would be written, every one marked a placeholder. Nothing was written.`;
  return report;
}

export async function didCostCoverage(): Promise<{
  rows: number;
  placeholders: number;
  real: number;
  countries: number;
  note: string;
}> {
  const row = await one<RowDataPacket>(
    control(),
    `SELECT COUNT(*) AS rows_total, SUM(is_placeholder = 1) AS placeholders,
            COUNT(DISTINCT country_iso2) AS countries FROM did_cost`,
  );
  const total = Number(row?.['rows_total'] ?? 0);
  const placeholders = Number(row?.['placeholders'] ?? 0);
  if (total === 0) {
    throw ApiError.notFound('NO_DID_COST', 'There are no DID cost rows at all. Run the importer first.');
  }
  return {
    rows: total,
    placeholders,
    real: total - placeholders,
    countries: Number(row?.['countries'] ?? 0),
    note:
      placeholders === total
        ? 'Every DID cost row is a placeholder. No number cost on any screen is a real figure yet.'
        : `${String(total - placeholders)} of ${String(total)} rows are real vendor prices.`,
  };
}
