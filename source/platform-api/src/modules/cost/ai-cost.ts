// Recomputing an AI bill from the price book (pack W3.1).
//
// The vendor's own total_cost_usd is kept exactly as reported. Beside it goes
// our figure - tokens multiplied by the price that was in force ON THAT DAY -
// and the difference between the two. When no price covers the day, the row
// says priced: false and gives the reason. Nothing is ever estimated.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { control } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { priceInForce, type PriceRow } from '../pricebook/service';
import { aiUsageSource, type AiDailyUsage } from './ai-source';
import { formatMicros, parseMicros, unitCostMicros, unitsPerPrice } from './money';

export const DEFAULT_AI_VENDOR = 'openai';
export const DEFAULT_AI_SKU = 'gpt-4o:blended';

export interface RecomputeInput {
  companyUuid?: string | null;
  from: string;
  to: string;
  vendor?: string;
  sku?: string;
  apply?: boolean;
  actorUuid?: string | null;
}

export interface RecomputedDay {
  company_uuid: string;
  usage_date: string;
  agent_id: string;
  agent_name: string | null;
  channel: string;
  total_tokens: number;
  total_sessions: number;
  total_duration_seconds: number;
  priced: boolean;
  unpriced_reason: string | null;
  token_sku: string;
  token_price_micros: number | null;
  token_price_unit: string | null;
  token_price_uuid: string | null;
  token_split_known: boolean;
  recomputed_cost_micros: number;
  recomputed_cost: string;
  vendor_cost_micros: number | null;
  vendor_cost: string | null;
  variance_micros: number | null;
  variance: string | null;
}

export interface RecomputeReport {
  dry_run: boolean;
  source: string;
  vendor: string;
  sku: string;
  from: string;
  to: string;
  company_uuid: string | null;
  days_read: number;
  days_priced: number;
  days_unpriced: number;
  rows_written: number;
  total_recomputed_micros: number;
  total_vendor_micros: number;
  total_variance_micros: number;
  days: RecomputedDay[];
  note: string;
}

/** One day of usage, priced. Pure: the same inputs always give the same figure. */
export function priceOneDay(usage: AiDailyUsage, price: PriceRow | null, sku: string): RecomputedDay {
  const vendorMicros = usage.total_cost_usd === null ? null : parseMicros(usage.total_cost_usd);
  const base = {
    company_uuid: usage.company_uuid,
    usage_date: usage.date,
    agent_id: usage.agent_id,
    agent_name: usage.agent_name,
    channel: usage.channel,
    total_tokens: usage.total_tokens,
    total_sessions: usage.total_sessions,
    total_duration_seconds: usage.total_duration_seconds,
    token_sku: sku,
    token_split_known: false,
    vendor_cost_micros: vendorMicros,
    vendor_cost: vendorMicros === null ? null : formatMicros(vendorMicros, 4),
  };

  if (price === null) {
    return {
      ...base,
      priced: false,
      unpriced_reason: `no price for ${sku} was in force on ${usage.date}`,
      token_price_micros: null,
      token_price_unit: null,
      token_price_uuid: null,
      recomputed_cost_micros: 0,
      recomputed_cost: formatMicros(0, 4),
      variance_micros: null,
      variance: null,
    };
  }

  const recomputed = unitCostMicros(price.price_micros, usage.total_tokens, unitsPerPrice(price.unit));
  const variance = vendorMicros === null ? null : recomputed - vendorMicros;
  return {
    ...base,
    priced: true,
    unpriced_reason: null,
    token_price_micros: price.price_micros,
    token_price_unit: price.unit,
    token_price_uuid: price.uuid,
    recomputed_cost_micros: recomputed,
    recomputed_cost: formatMicros(recomputed, 4),
    variance_micros: variance,
    variance: variance === null ? null : formatMicros(variance, 4),
  };
}

export async function recomputeAiCost(input: RecomputeInput): Promise<RecomputeReport> {
  const vendor = input.vendor ?? process.env['PA6_AI_TOKEN_VENDOR'] ?? DEFAULT_AI_VENDOR;
  const sku = input.sku ?? process.env['PA6_AI_TOKEN_SKU'] ?? DEFAULT_AI_SKU;
  const apply = input.apply === true;
  const source = aiUsageSource();

  const usage = await source.read({
    companyUuid: input.companyUuid ?? null,
    from: input.from,
    to: input.to,
  });

  // One price lookup per distinct day, not one per row.
  const priceByDate = new Map<string, PriceRow | null>();
  const days: RecomputedDay[] = [];
  for (const row of usage) {
    if (!priceByDate.has(row.date)) {
      priceByDate.set(row.date, await priceInForce(vendor, sku, row.date));
    }
    days.push(priceOneDay(row, priceByDate.get(row.date) ?? null, sku));
  }

  let written = 0;
  if (apply) {
    for (const day of days) {
      await exec(
        control(),
        `INSERT INTO ai_cost_recompute
           (uuid, company_uuid, usage_date, agent_id, channel, total_tokens, total_sessions,
            total_duration_seconds, recomputed_cost_micros, vendor_cost_micros, variance_micros,
            currency, token_sku, token_price_micros, token_price_unit, token_price_uuid,
            token_split_known, priced, unpriced_reason, computed_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE
           total_tokens = VALUES(total_tokens), total_sessions = VALUES(total_sessions),
           total_duration_seconds = VALUES(total_duration_seconds),
           recomputed_cost_micros = VALUES(recomputed_cost_micros),
           vendor_cost_micros = VALUES(vendor_cost_micros), variance_micros = VALUES(variance_micros),
           token_sku = VALUES(token_sku), token_price_micros = VALUES(token_price_micros),
           token_price_unit = VALUES(token_price_unit), token_price_uuid = VALUES(token_price_uuid),
           priced = VALUES(priced), unpriced_reason = VALUES(unpriced_reason),
           computed_at = CURRENT_TIMESTAMP(3), computed_by = VALUES(computed_by)`,
        [
          randomUUID(),
          day.company_uuid,
          day.usage_date,
          day.agent_id,
          day.channel,
          day.total_tokens,
          day.total_sessions,
          day.total_duration_seconds,
          day.recomputed_cost_micros,
          day.vendor_cost_micros,
          day.variance_micros,
          'USD',
          day.token_sku,
          day.token_price_micros,
          day.token_price_unit,
          day.token_price_uuid,
          day.token_split_known ? 1 : 0,
          day.priced ? 1 : 0,
          day.unpriced_reason,
          input.actorUuid ?? null,
        ],
      );
      written += 1;
    }
  }

  const priced = days.filter((d) => d.priced);
  const totalRecomputed = priced.reduce((sum, d) => sum + d.recomputed_cost_micros, 0);
  const totalVendor = days.reduce((sum, d) => sum + (d.vendor_cost_micros ?? 0), 0);

  return {
    dry_run: !apply,
    source: source.name,
    vendor,
    sku,
    from: input.from,
    to: input.to,
    company_uuid: input.companyUuid ?? null,
    days_read: days.length,
    days_priced: priced.length,
    days_unpriced: days.length - priced.length,
    rows_written: written,
    total_recomputed_micros: totalRecomputed,
    total_vendor_micros: totalVendor,
    total_variance_micros: totalRecomputed - totalVendor,
    days,
    note:
      days.length === 0
        ? 'The source returned no usage for that company and period. That is not the same as a zero bill: check the period and the company.'
        : `The token count is one number with no input and output split, so every figure here prices all tokens at ${sku}. The vendor's own figure is kept beside ours, untouched.`,
  };
}

export interface StoredAiCostRow extends RowDataPacket {
  uuid: string;
  company_uuid: string;
  usage_date: Date | string;
  agent_id: string;
  channel: string;
  total_tokens: number;
  recomputed_cost_micros: number;
  vendor_cost_micros: number | null;
  variance_micros: number | null;
  currency: string;
  token_sku: string | null;
  token_price_micros: number | null;
  token_price_uuid: string | null;
  token_split_known: number;
  priced: number;
  unpriced_reason: string | null;
  computed_at: Date;
}

export async function listStoredAiCost(input: {
  companyUuid?: string | null;
  from?: string | null;
  to?: string | null;
  limit: number;
}): Promise<StoredAiCostRow[]> {
  const where: string[] = ['1 = 1'];
  const params: unknown[] = [];
  if (input.companyUuid) {
    where.push('company_uuid = ?');
    params.push(input.companyUuid);
  }
  if (input.from) {
    where.push('usage_date >= ?');
    params.push(input.from);
  }
  if (input.to) {
    where.push('usage_date <= ?');
    params.push(input.to);
  }
  params.push(input.limit);
  return rows<StoredAiCostRow>(
    control(),
    `SELECT * FROM ai_cost_recompute WHERE ${where.join(' AND ')}
      ORDER BY usage_date DESC, company_uuid ASC, agent_id ASC LIMIT ?`,
    params,
  );
}

export async function aiCostTotals(input: { companyUuid?: string | null; from: string; to: string }): Promise<{
  rows: number;
  priced_rows: number;
  recomputed_micros: number;
  vendor_micros: number;
  variance_micros: number;
}> {
  const params: unknown[] = [input.from, input.to];
  let scope = 'usage_date BETWEEN ? AND ?';
  if (input.companyUuid) {
    scope += ' AND company_uuid = ?';
    params.push(input.companyUuid);
  }
  const row = await one<RowDataPacket>(
    control(),
    `SELECT COUNT(*) AS n, SUM(priced = 1) AS priced,
            COALESCE(SUM(recomputed_cost_micros), 0) AS recomputed,
            COALESCE(SUM(vendor_cost_micros), 0) AS vendor
       FROM ai_cost_recompute WHERE ${scope}`,
    params,
  );
  const recomputed = Number(row?.['recomputed'] ?? 0);
  const vendor = Number(row?.['vendor'] ?? 0);
  return {
    rows: Number(row?.['n'] ?? 0),
    priced_rows: Number(row?.['priced'] ?? 0),
    recomputed_micros: recomputed,
    vendor_micros: vendor,
    variance_micros: recomputed - vendor,
  };
}
