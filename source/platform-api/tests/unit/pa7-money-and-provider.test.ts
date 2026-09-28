// PA-7 unit tests. No database, no network, nothing that can reach a provider.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MICROS_PER_UNIT,
  MoneyError,
  basisPointsToPercentString,
  decimalToMicros,
  microsToDecimalString,
  normaliseCurrency,
  percentToBasisPoints,
  roundHalfUp,
  sumMicros,
  taxMicros,
  toMicros,
} from '../../src/modules/invoices/money';
import {
  addDays,
  daysInPeriod,
  monthPeriod,
  parsePeriod,
  periodIsClosed,
} from '../../src/modules/invoices/period';
import { formatNumber, isGapless, scopeTag } from '../../src/modules/invoices/numbering';
import { planLabel, priceFromCostEntry } from '../../src/modules/invoices/price-source';
import { NOT_CONFIGURED_NOTE, ZeroRateTaxCalculator, applyTax } from '../../src/modules/invoices/tax';
import { FakePaymentProvider, selectProviderFromEnv } from '../../src/modules/payments/provider';
import { categorise, minorUnits } from '../../src/modules/payments/provider-stripe';

describe('money is integer micros and nothing else', () => {
  it('converts a decimal to micros, rounding half up', () => {
    assert.equal(decimalToMicros('25.00'), 25_000_000);
    assert.equal(decimalToMicros(0.0001), 100);
    assert.equal(decimalToMicros('0.0000005'), 1);
    assert.equal(decimalToMicros(null), 0);
  });

  it('converts back to a fixed-point string without ever making a float', () => {
    assert.equal(microsToDecimalString(25_000_000), '25.00');
    assert.equal(microsToDecimalString(1_234_567, 2), '1.23');
    assert.equal(microsToDecimalString(1_235_000, 2), '1.24');
    assert.equal(microsToDecimalString(-2_500_000, 2), '-2.50');
    assert.equal(microsToDecimalString(0, 4), '0.0000');
  });

  it('rounds half up away from zero', () => {
    assert.equal(roundHalfUp(0.5), 1);
    assert.equal(roundHalfUp(-0.5), -1);
    assert.equal(roundHalfUp(2.4), 2);
  });

  it('computes tax from basis points', () => {
    assert.equal(taxMicros(100_000_000, 2000), 20_000_000);
    assert.equal(percentToBasisPoints('8.25'), 825);
    assert.equal(percentToBasisPoints(null), 0);
    assert.equal(basisPointsToPercentString(825), '8.25');
  });

  it('refuses a currency code it cannot write, instead of guessing', () => {
    assert.equal(normaliseCurrency('usd'), 'USD');
    assert.equal(normaliseCurrency(''), 'USD');
    assert.throws(() => normaliseCurrency('dollars'), MoneyError);
  });

  it('reads a BIGINT back whether mysql2 gives a number or a string', () => {
    assert.equal(toMicros('9007199254740'), 9_007_199_254_740);
    assert.equal(toMicros(42), 42);
    assert.equal(toMicros(null), 0);
    assert.throws(() => toMicros({}), MoneyError);
  });

  it('sums without drifting', () => {
    assert.equal(sumMicros([1, 2, 3]), 6);
    assert.equal(MICROS_PER_UNIT, 1_000_000);
  });
});

describe('billing periods', () => {
  it('turns a month into a closed period', () => {
    assert.deepEqual(monthPeriod('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
    assert.deepEqual(monthPeriod('2024-02'), { start: '2024-02-01', end: '2024-02-29' });
    assert.deepEqual(monthPeriod('2026-08'), { start: '2026-08-01', end: '2026-08-31' });
  });

  it('knows whether a period has finished', () => {
    const august = monthPeriod('2026-08');
    assert.equal(periodIsClosed(august, new Date('2026-09-01T00:00:01Z')), true);
    assert.equal(periodIsClosed(august, new Date('2026-08-31T12:00:00Z')), false);
  });

  it('counts days and adds them', () => {
    assert.equal(daysInPeriod(monthPeriod('2026-08')), 31);
    assert.equal(addDays('2026-08-31', 14), '2026-09-14');
  });

  it('refuses a period that ends before it starts', () => {
    assert.throws(() => parsePeriod('2026-08-31', '2026-08-01'));
  });
});

describe('invoice numbering', () => {
  it('formats a number the agreed way', () => {
    assert.equal(formatNumber('INV', 'A1B2C3D4', 2026, 42), 'INV-A1B2C3D4-2026-000042');
  });

  it('scopes the number to the organisation, so two of them cannot collide', () => {
    assert.equal(scopeTag('a1b2c3d4-0000-0000-0000-000000000000'), 'A1B2C3D4');
    assert.equal(scopeTag('PLATFORM'), 'PLATFORM');
    assert.notEqual(
      formatNumber('INV', scopeTag('11111111-0000-0000-0000-000000000000'), 2026, 1),
      formatNumber('INV', scopeTag('22222222-0000-0000-0000-000000000000'), 2026, 1),
    );
  });

  it('knows a gapless sequence from one with a hole in it', () => {
    assert.equal(isGapless([1, 2, 3]), true);
    assert.equal(isGapless([3, 1, 2]), true);
    assert.equal(isGapless([1, 3]), false);
    assert.equal(isGapless([2, 3]), false);
  });
});

describe('the legacy price source mirrors default-api', () => {
  it('maps plan duration to the label default-api uses', () => {
    assert.equal(planLabel(1), 'MONTHLY');
    assert.equal(planLabel(3), 'QUARTERLY');
    assert.equal(planLabel(6), 'HALF-YEARLY');
    assert.equal(planLabel(12), 'YEARLY');
    assert.equal(planLabel(7), 'UNKNOWN');
  });

  it('takes the discount price only when the discount is enabled', () => {
    assert.equal(priceFromCostEntry({ original_price: 25, discount_price: 20 }), 25);
    assert.equal(
      priceFromCostEntry({ original_price: 25, discount_price: 20, discount_enabled: true }),
      20,
    );
    assert.equal(priceFromCostEntry({}), null);
  });
});

describe('tax is never a silent zero', () => {
  it('says so in words when nothing is configured', async () => {
    const result = await new ZeroRateTaxCalculator().rateFor();
    assert.equal(result.configured, false);
    assert.equal(result.rateBasisPoints, 0);
    assert.equal(result.mode, 'not_configured');
    assert.ok(result.note?.includes(NOT_CONFIGURED_NOTE.slice(0, 20)));
  });

  it('applies tax per line and then adds, as the rounding note says', () => {
    const result = applyTax(
      [
        { amountMicros: 1_000_001, description: 'a' },
        { amountMicros: 1_000_001, description: 'b' },
      ],
      2000,
    );
    assert.deepEqual(result.perLine, [200_000, 200_000]);
    assert.equal(result.totalMicros, 400_000);
  });
});

describe('the payment provider is a deterministic fake and nothing else', () => {
  it('gives the same answer for the same idempotency key, every time', async () => {
    const provider = new FakePaymentProvider();
    const input = {
      idempotencyKey: 'inv-1-attempt-1',
      companyUuid: 'c',
      amountMicros: 1_000_000,
      currency: 'USD',
      description: 'x',
    };
    const first = await provider.charge(input);
    const second = await provider.charge(input);
    assert.deepEqual(first, second);
    assert.equal(first.ok, true);
  });

  it('fails in the named way when the key says so', async () => {
    const provider = new FakePaymentProvider();
    const declined = await provider.charge({
      idempotencyKey: 'inv-2-decline',
      companyUuid: 'c',
      amountMicros: 1,
      currency: 'USD',
      description: 'x',
    });
    assert.equal(declined.ok, false);
    assert.equal(declined.failureCategory, 'card_declined');

    const broke = await provider.charge({
      idempotencyKey: 'inv-3-nofunds',
      companyUuid: 'c',
      amountMicros: 1,
      currency: 'USD',
      description: 'x',
    });
    assert.equal(broke.failureCategory, 'insufficient_funds');
  });

  it('refuses to select any real provider from the environment', () => {
    const before = process.env['PAYMENT_PROVIDER'];
    try {
      process.env['PAYMENT_PROVIDER'] = 'fake';
      assert.equal(selectProviderFromEnv().name, 'fake');
      process.env['PAYMENT_PROVIDER'] = 'stripe';
      assert.throws(() => selectProviderFromEnv(), /not enabled in this build/);
    } finally {
      if (before === undefined) delete process.env['PAYMENT_PROVIDER'];
      else process.env['PAYMENT_PROVIDER'] = before;
    }
  });
});

describe('the real adapter is only ever tested as pure arithmetic', () => {
  it('converts micros to the provider minor unit', () => {
    assert.equal(minorUnits(1_000_000), 100);
    assert.equal(minorUnits(1_234_567), 123);
  });

  it('categorises a failure code without calling anything', () => {
    assert.equal(categorise('insufficient_funds'), 'insufficient_funds');
    assert.equal(categorise('generic_decline'), 'card_declined');
    assert.equal(categorise('anything', 'api_error'), 'processing_error');
    assert.equal(categorise('anything'), 'unknown');
  });
});
