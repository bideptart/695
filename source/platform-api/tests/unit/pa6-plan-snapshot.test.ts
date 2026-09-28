import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canonicalJson } from '../../src/modules/plans/service';
import { entitlementsFromPlan, monthlyPriceMicros, parseTerms } from '../../src/modules/plans/snapshot';
import type { PlanRow } from '../../src/modules/plans/service';

// The shape measured in mycountrymobile_db.plans on 181, 21 September 2026.
const TERMS_JSON = JSON.stringify([
  { type: 'MONTHLY', discount: 0, discount_price: 0, original_price: 18, discount_enabled: false },
  { type: 'QUARTERLY', discount: 0, discount_price: 0, original_price: 54, discount_enabled: false },
  { type: 'SIX_MONTH', discount: 0, discount_price: 0, original_price: 108, discount_enabled: false },
  { type: 'YEARLY', discount: 25, discount_price: 162, original_price: 216, discount_enabled: true },
]);

const DISCOUNTED_JSON = JSON.stringify([
  { type: 'MONTHLY', discount: 20, discount_price: 19.99, original_price: 25, discount_enabled: true },
]);

function plan(overrides: Partial<PlanRow> = {}): PlanRow {
  return {
    uuid: 'plan-1',
    plan_name: 'Starter',
    status: 'A',
    billing_model: 'PER_SEAT',
    min_seats: 1,
    pool_size: null,
    tier: 'Starter',
    product_line: 'BUSINESS',
    custom_plan: 'No',
    is_trial: 1,
    trial_period: 14,
    cost: TERMS_JSON,
    credits: '0.0000',
    free_calls: 1000,
    free_sms: 0,
    intl_pool_minutes: null,
    licenses: 5,
    number_of_agents: 0,
    did_count: 0,
    tollfree_did_count: 0,
    free_outbound_mms: 0,
    free_outbound_fax: 0,
    ai_message_free_reply: 0,
    ai_call_free_minutes: 0,
    features: null,
    inbound_ratecard_uuid: null,
    outbound_ratecard_uuid: null,
    sms_rate_card_uuid: null,
    mms_rate_card_uuid: null,
    fax_rate_card_uuid: null,
    deleted_at: null,
    ...overrides,
  } as unknown as PlanRow;
}

describe('reading a plan row into a version (pack B2)', () => {
  it('reads the term table', () => {
    const terms = parseTerms(TERMS_JSON);
    assert.equal(terms.length, 4);
    assert.equal(terms[0]?.type, 'MONTHLY');
    assert.equal(terms[3]?.discount_enabled, true);
  });

  it('takes the monthly price as what a customer actually pays', () => {
    assert.equal(monthlyPriceMicros(parseTerms(TERMS_JSON)), 18_000_000);
  });

  it('uses the discounted monthly price when the discount is switched on', () => {
    assert.equal(monthlyPriceMicros(parseTerms(DISCOUNTED_JSON)), 19_990_000);
  });

  it('gives nothing rather than a guess when there is no term table', () => {
    assert.equal(monthlyPriceMicros(parseTerms(null)), 0);
    assert.equal(monthlyPriceMicros(parseTerms('not json')), 0);
    assert.equal(monthlyPriceMicros(parseTerms('[]')), 0);
  });

  it('turns the allowance columns into entitlements', () => {
    const entitlements = entitlementsFromPlan(plan());
    const byCode = new Map(entitlements.map((e) => [e.code, e]));
    assert.equal(byCode.get('free_calls')?.value_numeric, 1000);
    assert.equal(byCode.get('free_calls')?.unit, 'minute');
    assert.equal(byCode.get('licenses')?.value_numeric, 5);
    assert.equal(byCode.get('licenses')?.unit, 'seat');
    assert.equal(byCode.get('number_of_agents')?.kind, 'limit');
    assert.equal(byCode.has('intl_pool_minutes'), false, 'a NULL column is left out, not turned into a zero');
  });

  it('records starting credits in micros', () => {
    const entitlements = entitlementsFromPlan(plan({ credits: '20.0000' } as Partial<PlanRow>));
    const credits = entitlements.find((e) => e.code === 'starting_credits');
    assert.equal(credits?.value_numeric, 20_000_000);
  });

  it('turns the features JSON into feature entitlements', () => {
    const entitlements = entitlementsFromPlan(
      plan({ features: JSON.stringify({ call_recording: 'yes', queues: 5 }) } as Partial<PlanRow>),
    );
    const codes = entitlements.map((e) => e.code);
    assert.ok(codes.includes('feature:call_recording'));
    assert.ok(codes.includes('feature:queues'));
  });
});

describe('the checksum input is canonical', () => {
  it('does not change when keys are written in a different order', () => {
    assert.equal(canonicalJson({ b: 1, a: 2 }), canonicalJson({ a: 2, b: 1 }));
  });

  it('does change when a value changes', () => {
    assert.notEqual(canonicalJson({ a: 1 }), canonicalJson({ a: 2 }));
  });

  it('sorts keys inside nested objects and keeps array order', () => {
    assert.equal(canonicalJson({ x: [{ b: 1, a: 2 }] }), '{"x":[{"a":2,"b":1}]}');
    assert.notEqual(canonicalJson({ x: [1, 2] }), canonicalJson({ x: [2, 1] }));
  });
});
