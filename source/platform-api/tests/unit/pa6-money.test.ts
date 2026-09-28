import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MoneyError,
  billedSeconds,
  callCostMicros,
  formatMicros,
  parseMicros,
  unitCostMicros,
  unitsPerPrice,
} from '../../src/modules/cost/money';

describe('money in micros (contract 3.7)', () => {
  it('parses a decimal amount exactly', () => {
    assert.equal(parseMicros('0.0050'), 5000);
    assert.equal(parseMicros('0.5670'), 567000);
    assert.equal(parseMicros('18'), 18_000_000);
    assert.equal(parseMicros('0.000001'), 1);
    assert.equal(parseMicros('-1.25'), -1_250_000);
  });

  it('does not lose a hundredth to floating point, which is the whole point', () => {
    // 0.1 + 0.2 as doubles is 0.30000000000000004. In micros it is exact.
    assert.equal(parseMicros('0.1') + parseMicros('0.2'), parseMicros('0.3'));
  });

  it('refuses more decimal places than a micro holds rather than rounding silently', () => {
    assert.throws(() => parseMicros('0.00000012'), MoneyError);
  });

  it('refuses what is not an amount', () => {
    assert.throws(() => parseMicros('abc'), MoneyError);
    assert.throws(() => parseMicros(''), MoneyError);
    assert.throws(() => parseMicros('1.2.3'), MoneyError);
  });

  it('formats back to a decimal string', () => {
    assert.equal(formatMicros(5000, 4), '0.0050');
    assert.equal(formatMicros(18_000_000), '18.00');
    assert.equal(formatMicros(-1_250_000), '-1.25');
    assert.equal(formatMicros(1, 6), '0.000001');
  });

  it('round trips', () => {
    for (const text of ['0.0001', '12.345678', '999.99', '0.000000']) {
      assert.equal(parseMicros(formatMicros(parseMicros(text), 6)), parseMicros(text));
    }
  });
});

describe('the rounding rule on a card version (pack section 6)', () => {
  const sixty = { first_block_sec: 60, next_block_sec: 60, round: 'up' as const };

  it('bills 62 seconds as two whole minutes on 60/60 rounded up', () => {
    assert.equal(billedSeconds(62, sixty), 120);
  });

  it('bills a one-second call as the first block', () => {
    assert.equal(billedSeconds(1, sixty), 60);
  });

  it('bills exactly one block as one block', () => {
    assert.equal(billedSeconds(60, sixty), 60);
  });

  it('charges nothing for a call that never connected', () => {
    assert.equal(billedSeconds(0, sixty), 0);
    assert.equal(billedSeconds(-5, sixty), 0);
  });

  it('honours a 30/6 rule', () => {
    const rule = { first_block_sec: 30, next_block_sec: 6, round: 'up' as const };
    assert.equal(billedSeconds(31, rule), 36);
    assert.equal(billedSeconds(36, rule), 36);
    assert.equal(billedSeconds(37, rule), 42);
  });

  it('rounds to the nearest block when the card says nearest', () => {
    const rule = { first_block_sec: 60, next_block_sec: 60, round: 'nearest' as const };
    assert.equal(billedSeconds(75, rule), 60, '15 seconds over rounds down');
    assert.equal(billedSeconds(95, rule), 120, '35 seconds over rounds up');
  });

  it('costs a call at the rate for the seconds billed', () => {
    // 0.0050 per minute, two minutes billed, is 0.0100 = 10,000 micros.
    assert.equal(callCostMicros(5000, 120), 10_000);
    assert.equal(callCostMicros(5000, 60), 5_000);
  });
});

describe('per-unit prices', () => {
  it('knows how many units a price covers', () => {
    assert.equal(unitsPerPrice('token'), 1);
    assert.equal(unitsPerPrice('1k_tokens'), 1000);
    assert.equal(unitsPerPrice('1m_tokens'), 1_000_000);
    assert.equal(unitsPerPrice('minute'), 1);
  });

  it('prices a thousand-token block', () => {
    // 2,500 micros per 1,000 tokens, 49,084 tokens: 122,710 micros.
    assert.equal(unitCostMicros(2500, 49_084, 1000), 122_710);
  });
});
