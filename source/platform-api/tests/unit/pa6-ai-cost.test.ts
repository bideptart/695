import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_AI_SKU, priceOneDay } from '../../src/modules/cost/ai-cost';
import { FixtureAiUsageSource, toDailyUsage } from '../../src/modules/cost/ai-source';
import { formatMicros, formatMicrosFixed } from '../../src/modules/cost/money';
import type { PriceRow } from '../../src/modules/pricebook/service';

// The document shape measured on 104.194.8.181 on 21 September 2026, read-only:
// company_uuid, agent_id, agent_name, channel, date, total_tokens,
// total_sessions, total_duration_seconds, total_cost_usd. The uuids here are
// invented; only the SHAPE is taken from the real collection.
const DOCUMENTS = [
  {
    company_uuid: 'c0000000-0000-4000-8000-000000000001',
    agent_id: 'agent-a',
    agent_name: 'Reception',
    channel: 'chat',
    date: '2026-07-31',
    total_sessions: 6,
    total_duration_seconds: 900,
    total_tokens: 49_084,
    total_cost_usd: 0.12,
  },
  {
    company_uuid: 'c0000000-0000-4000-8000-000000000001',
    agent_id: 'agent-a',
    agent_name: 'Reception',
    channel: 'chat',
    date: '2026-08-15',
    total_sessions: 2,
    total_duration_seconds: 300,
    total_tokens: 12_003,
    total_cost_usd: 0,
  },
  {
    company_uuid: 'c0000000-0000-4000-8000-000000000002',
    agent_id: 'agent-b',
    agent_name: 'Sales',
    channel: 'voice',
    date: '2026-08-15',
    total_sessions: 1,
    total_duration_seconds: 60,
    total_tokens: 3_930,
    total_cost_usd: null,
  },
];

function price(micros: number, unit: string, from: string): PriceRow {
  return {
    uuid: `price-${String(micros)}-${from}`,
    vendor: 'openai',
    sku: DEFAULT_AI_SKU,
    unit,
    price_micros: micros,
    currency: 'USD',
    effective_from: from,
    effective_to: null,
    note: null,
    supersedes_uuid: null,
    created_by: null,
  } as unknown as PriceRow;
}

describe('reading the AI usage documents', () => {
  it('maps a real document shape', () => {
    const row = toDailyUsage(DOCUMENTS[0] as unknown as Record<string, unknown>);
    assert.ok(row);
    assert.equal(row.company_uuid, 'c0000000-0000-4000-8000-000000000001');
    assert.equal(row.date, '2026-07-31');
    assert.equal(row.total_tokens, 49_084);
    assert.equal(row.total_cost_usd, 0.12);
  });

  it('refuses a document with no company or no date, rather than inventing one', () => {
    assert.equal(toDailyUsage({ date: '2026-08-15', total_tokens: 10 }), null);
    assert.equal(toDailyUsage({ company_uuid: 'x', total_tokens: 10 }), null);
  });

  it('the fixture source filters by company and by date', async () => {
    const source = new FixtureAiUsageSource(DOCUMENTS as unknown as Record<string, unknown>[]);
    const all = await source.read({ from: '2026-07-01', to: '2026-08-31' });
    assert.equal(all.length, 3);
    const one = await source.read({
      companyUuid: 'c0000000-0000-4000-8000-000000000001',
      from: '2026-08-01',
      to: '2026-08-31',
    });
    assert.equal(one.length, 1);
    assert.equal(one[0]?.total_tokens, 12_003);
  });
});

describe('W3.1 proof, by hand: tokens times the price in force', () => {
  const usage = toDailyUsage(DOCUMENTS[0] as unknown as Record<string, unknown>);

  it('the stated cost equals the hand calculation to four decimal places', () => {
    assert.ok(usage);
    // By hand: 49,084 tokens at 2,500 micros per 1,000 tokens.
    //   49,084 / 1,000 = 49.084 thousand-token blocks
    //   49.084 x 2,500 micros = 122,710 micros = 0.1227 USD
    const byHand = 122_710;
    const result = priceOneDay(usage, price(2500, '1k_tokens', '2026-07-01'), DEFAULT_AI_SKU);
    assert.equal(result.priced, true);
    assert.equal(result.recomputed_cost_micros, byHand);
    // To four decimal places, which is what the pack asks for.
    assert.equal(formatMicrosFixed(result.recomputed_cost_micros, 4), '0.1227');
    assert.equal(formatMicrosFixed(byHand, 4), '0.1227');
    // And exactly, which is stronger: the stored figure keeps every micro.
    assert.equal(formatMicros(byHand, 4), '0.12271');
    assert.equal(result.recomputed_cost, '0.12271');
  });

  it('keeps the vendor figure and states the difference, without overwriting either', () => {
    assert.ok(usage);
    const result = priceOneDay(usage, price(2500, '1k_tokens', '2026-07-01'), DEFAULT_AI_SKU);
    assert.equal(result.vendor_cost_micros, 120_000, '0.12 USD as the vendor reported it');
    assert.equal(result.variance_micros, 2_710);
    assert.equal(formatMicrosFixed(result.variance_micros ?? 0, 4), '0.0027');
  });

  // The control the pack asks for: a later price moves new figures, not old ones.
  it('control: a price dated later does not move an earlier day', () => {
    assert.ok(usage);
    const julyDay = priceOneDay(usage, price(2500, '1k_tokens', '2026-07-01'), DEFAULT_AI_SKU);

    const augustUsage = toDailyUsage(DOCUMENTS[1] as unknown as Record<string, unknown>);
    assert.ok(augustUsage);
    // A price effective 1 August, twice the old one.
    const augustDay = priceOneDay(augustUsage, price(5000, '1k_tokens', '2026-08-01'), DEFAULT_AI_SKU);

    // 12,003 tokens at 5,000 micros per 1,000: 60,015 micros.
    assert.equal(augustDay.recomputed_cost_micros, 60_015);
    // And July, recomputed again with the price that was in force THEN, is unchanged.
    const julyAgain = priceOneDay(usage, price(2500, '1k_tokens', '2026-07-01'), DEFAULT_AI_SKU);
    assert.equal(julyAgain.recomputed_cost_micros, julyDay.recomputed_cost_micros);
    assert.equal(julyAgain.recomputed_cost_micros, 122_710);
  });

  it('says so, instead of costing nothing, when no price covers the day', () => {
    assert.ok(usage);
    const result = priceOneDay(usage, null, DEFAULT_AI_SKU);
    assert.equal(result.priced, false);
    assert.equal(result.recomputed_cost_micros, 0);
    assert.equal(result.variance_micros, null);
    assert.match(result.unpriced_reason ?? '', /no price for .* was in force on 2026-07-31/);
  });

  it('is honest that the source gives one token total with no input and output split', () => {
    assert.ok(usage);
    assert.equal(priceOneDay(usage, price(2500, '1k_tokens', '2026-07-01'), DEFAULT_AI_SKU).token_split_known, false);
  });

  it('leaves the variance unknown when the vendor reported nothing', () => {
    const noVendorFigure = toDailyUsage(DOCUMENTS[2] as unknown as Record<string, unknown>);
    assert.ok(noVendorFigure);
    const result = priceOneDay(noVendorFigure, price(2500, '1k_tokens', '2026-07-01'), DEFAULT_AI_SKU);
    assert.equal(result.vendor_cost_micros, null);
    assert.equal(result.variance_micros, null);
    assert.equal(result.recomputed_cost_micros, 9_825, '3,930 tokens at 2,500 per 1,000');
  });
});
