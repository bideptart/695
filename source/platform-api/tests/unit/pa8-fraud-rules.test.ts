// The fraud rules, driven with a fake clock and synthetic ledger rows.
//
// The pack's proof: a deliberate spike of 50 calls to a high-cost destination
// raises an alert within five minutes. Its control: the same volume to a
// domestic destination raises nothing.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_RULES,
  evaluate,
  matchHighCost,
  ruleBurstHighCost,
  ruleManyShortCalls,
  ruleNewAccountInternational,
  ruleOffHoursInternational,
  ruleSpendCap,
  ruleSpendVelocity,
  type HighCostEntry,
  type LedgerCall,
  type RuleContext,
} from '../../src/modules/fraud/rules';

const COMPANY = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const HIGH_COST: HighCostEntry[] = [
  { prefix: '88213', risk: 'blocked', label: 'a high-cost range' },
  { prefix: '882', risk: 'high', label: 'a broader high-cost range' },
];

const FAKE_NOW = new Date('2026-09-20T12:00:00.000Z');

function call(overrides: Partial<LedgerCall> & { startStamp: Date }): LedgerCall {
  return {
    id: 0,
    companyUuid: COMPANY,
    direction: 'Outbound',
    destination: '15550002222',
    klass: 'DOMESTIC',
    iso2: 'US',
    minutes: 1,
    billsec: 60,
    wouldChargeMicros: 10_000,
    ...overrides,
  };
}

/** Fifty calls spread over two minutes, all to the same destination. */
function fiftyCalls(destination: string, klass: string, startedAt: Date): LedgerCall[] {
  return Array.from({ length: 50 }, (_unused, i) =>
    call({
      id: i + 1,
      destination,
      klass,
      startStamp: new Date(startedAt.getTime() + i * 2_400),
      wouldChargeMicros: 250_000,
    }),
  );
}

function context(overrides: Partial<RuleContext> = {}): RuleContext {
  return {
    now: FAKE_NOW,
    windowFrom: new Date(FAKE_NOW.getTime() - 60 * 60_000),
    windowTo: FAKE_NOW,
    calls: [],
    highCost: HIGH_COST,
    baselineDailySpendMicros: new Map(),
    companyCreatedAt: new Map(),
    spendInCapWindowMicros: new Map(),
    spendCaps: new Map(),
    rules: new Map(DEFAULT_RULES.map((r) => [r.ruleKey, r])),
    ...overrides,
  };
}

describe('high-cost prefix matching', () => {
  it('takes the longest prefix, so a specific entry beats a broad one', () => {
    assert.equal(matchHighCost('882135550000', HIGH_COST)?.prefix, '88213');
    assert.equal(matchHighCost('882995550000', HIGH_COST)?.prefix, '882');
  });

  it('ignores a leading plus sign', () => {
    assert.equal(matchHighCost('+882135550000', HIGH_COST)?.prefix, '88213');
  });

  it('matches nothing when nothing matches', () => {
    assert.equal(matchHighCost('15550002222', HIGH_COST), null);
  });
});

describe('W4.4 proof: a spike of 50 calls to a high-cost destination', () => {
  const startedAt = new Date(FAKE_NOW.getTime() - 4 * 60_000);

  it('raises an alert', () => {
    const hits = ruleBurstHighCost(context({ calls: fiftyCalls('882135550000', 'INTERNATIONAL', startedAt) }));
    assert.equal(hits.length, 1);
    assert.equal((hits[0] as { ruleKey: string }).ruleKey, 'burst_high_cost');
    assert.equal((hits[0] as { companyUuid: string }).companyUuid, COMPANY);
    assert.equal((hits[0] as { severity: string }).severity, 'critical');
  });

  it('raises it within five minutes of the first call', () => {
    const hits = ruleBurstHighCost(context({ calls: fiftyCalls('882135550000', 'INTERNATIONAL', startedAt) }));
    const hit = hits[0] as { firstSeenAt: Date; lastSeenAt: Date; detail: Record<string, unknown> };
    const detectedWithinMs = FAKE_NOW.getTime() - hit.firstSeenAt.getTime();
    assert.ok(
      detectedWithinMs <= 5 * 60_000,
      `detected ${Math.round(detectedWithinMs / 1000)}s after the first call, which is over five minutes`,
    );
    assert.equal(hit.detail['calls_in_window'], 50);
    assert.equal(hit.detail['window_minutes'], 5);
  });

  it('CONTROL: the same 50 calls to a domestic destination raise nothing', () => {
    const hits = ruleBurstHighCost(
      context({ calls: fiftyCalls('15550002222', 'DOMESTIC', startedAt) }),
    );
    assert.deepEqual(hits, []);
  });

  it('CONTROL on the control: with the domestic number on the list, it fires again', () => {
    const hits = ruleBurstHighCost(
      context({
        calls: fiftyCalls('15550002222', 'DOMESTIC', startedAt),
        highCost: [{ prefix: '1555', risk: 'blocked', label: 'planted for the control' }],
      }),
    );
    assert.equal(hits.length, 1);
  });

  it('50 calls spread over an hour do not count as a burst', () => {
    const spread = Array.from({ length: 50 }, (_unused, i) =>
      call({
        id: i + 1,
        destination: '882135550000',
        klass: 'INTERNATIONAL',
        startStamp: new Date(FAKE_NOW.getTime() - (50 - i) * 70_000),
      }),
    );
    assert.deepEqual(ruleBurstHighCost(context({ calls: spread })), []);
  });

  it('a disabled rule raises nothing', () => {
    const rules = new Map(DEFAULT_RULES.map((r) => [r.ruleKey, { ...r, enabled: false }]));
    assert.deepEqual(
      ruleBurstHighCost(context({ calls: fiftyCalls('882135550000', 'INTERNATIONAL', startedAt), rules })),
      [],
    );
  });

  it('two companies get two separate alerts', () => {
    const calls = [
      ...fiftyCalls('882135550000', 'INTERNATIONAL', startedAt),
      ...fiftyCalls('882135550000', 'INTERNATIONAL', startedAt).map((c) => ({
        ...c,
        companyUuid: OTHER,
      })),
    ];
    const hits = ruleBurstHighCost(context({ calls }));
    assert.equal(hits.length, 2);
    assert.notEqual((hits[0] as { dedupeKey: string }).dedupeKey, (hits[1] as { dedupeKey: string }).dedupeKey);
  });
});

describe('spend velocity against the company own baseline', () => {
  const calls = Array.from({ length: 20 }, (_unused, i) =>
    call({ id: i, startStamp: new Date(FAKE_NOW.getTime() - i * 60_000), wouldChargeMicros: 500_000 }),
  );

  it('fires when spend is five times the baseline', () => {
    const hits = ruleSpendVelocity(
      context({ calls, baselineDailySpendMicros: new Map([[COMPANY, 1_000_000]]) }),
    );
    assert.equal(hits.length, 1);
    assert.equal((hits[0] as { detail: Record<string, unknown> }).detail['spend_micros'], 10_000_000);
  });

  it('CONTROL: does not fire when the baseline is high enough', () => {
    assert.deepEqual(
      ruleSpendVelocity(context({ calls, baselineDailySpendMicros: new Map([[COMPANY, 9_000_000]]) })),
      [],
    );
  });

  it('does not fire when the company has no baseline at all, rather than guessing one', () => {
    assert.deepEqual(ruleSpendVelocity(context({ calls })), []);
  });
});

describe('off-hours international', () => {
  it('fires on enough international calls in the small hours', () => {
    const calls = Array.from({ length: 12 }, (_unused, i) =>
      call({
        id: i,
        klass: 'INTERNATIONAL',
        startStamp: new Date(Date.UTC(2026, 8, 20, 2, i, 0)),
      }),
    );
    assert.equal(ruleOffHoursInternational(context({ calls })).length, 1);
  });

  it('CONTROL: the same calls during the working day raise nothing', () => {
    const calls = Array.from({ length: 12 }, (_unused, i) =>
      call({
        id: i,
        klass: 'INTERNATIONAL',
        startStamp: new Date(Date.UTC(2026, 8, 20, 14, i, 0)),
      }),
    );
    assert.deepEqual(ruleOffHoursInternational(context({ calls })), []);
  });

  it('CONTROL: domestic calls in the small hours raise nothing', () => {
    const calls = Array.from({ length: 12 }, (_unused, i) =>
      call({ id: i, startStamp: new Date(Date.UTC(2026, 8, 20, 2, i, 0)) }),
    );
    assert.deepEqual(ruleOffHoursInternational(context({ calls })), []);
  });
});

describe('many short calls', () => {
  it('fires on thirty calls of six seconds or less', () => {
    const calls = Array.from({ length: 30 }, (_unused, i) =>
      call({ id: i, billsec: 4, startStamp: new Date(FAKE_NOW.getTime() - i * 1000) }),
    );
    assert.equal(ruleManyShortCalls(context({ calls })).length, 1);
  });

  it('CONTROL: thirty normal-length calls raise nothing', () => {
    const calls = Array.from({ length: 30 }, (_unused, i) =>
      call({ id: i, billsec: 120, startStamp: new Date(FAKE_NOW.getTime() - i * 1000) }),
    );
    assert.deepEqual(ruleManyShortCalls(context({ calls })), []);
  });

  it('a call that never connected is not a short call', () => {
    const calls = Array.from({ length: 30 }, (_unused, i) =>
      call({ id: i, billsec: 0, startStamp: new Date(FAKE_NOW.getTime() - i * 1000) }),
    );
    assert.deepEqual(ruleManyShortCalls(context({ calls })), []);
  });
});

describe('a new account calling internationally', () => {
  const calls = Array.from({ length: 6 }, (_unused, i) =>
    call({ id: i, klass: 'INTERNATIONAL', startStamp: new Date(FAKE_NOW.getTime() - i * 60_000) }),
  );

  it('fires for an account two days old', () => {
    const created = new Map([[COMPANY, new Date(FAKE_NOW.getTime() - 2 * 86_400_000)]]);
    assert.equal(ruleNewAccountInternational(context({ calls, companyCreatedAt: created })).length, 1);
  });

  it('CONTROL: the same calls from a year-old account raise nothing', () => {
    const created = new Map([[COMPANY, new Date(FAKE_NOW.getTime() - 365 * 86_400_000)]]);
    assert.deepEqual(ruleNewAccountInternational(context({ calls, companyCreatedAt: created })), []);
  });

  it('an account with no creation date known raises nothing, rather than being assumed new', () => {
    assert.deepEqual(ruleNewAccountInternational(context({ calls })), []);
  });
});

describe('spend caps', () => {
  const cap = { capMicros: 10_000_000, window: 'month' as const, alertAtPct: 80, action: 'alert' as const, enabled: true };

  it('warns at the alert threshold', () => {
    const hits = ruleSpendCap(
      context({
        spendCaps: new Map([[COMPANY, cap]]),
        spendInCapWindowMicros: new Map([[COMPANY, 8_500_000]]),
      }),
    );
    assert.equal(hits.length, 1);
    assert.equal((hits[0] as { severity: string }).severity, 'medium');
    assert.equal((hits[0] as { autoRestrict: boolean }).autoRestrict, false);
  });

  it('goes critical at the cap, and asks for a restriction only when the cap says so', () => {
    const hits = ruleSpendCap(
      context({
        spendCaps: new Map([[COMPANY, { ...cap, action: 'restrict' as const }]]),
        spendInCapWindowMicros: new Map([[COMPANY, 12_000_000]]),
      }),
    );
    assert.equal((hits[0] as { severity: string }).severity, 'critical');
    assert.equal((hits[0] as { autoRestrict: boolean }).autoRestrict, true);
  });

  it('CONTROL: below the threshold nothing is raised', () => {
    assert.deepEqual(
      ruleSpendCap(
        context({
          spendCaps: new Map([[COMPANY, cap]]),
          spendInCapWindowMicros: new Map([[COMPANY, 1_000_000]]),
        }),
      ),
      [],
    );
  });

  it('a disabled cap raises nothing', () => {
    assert.deepEqual(
      ruleSpendCap(
        context({
          spendCaps: new Map([[COMPANY, { ...cap, enabled: false }]]),
          spendInCapWindowMicros: new Map([[COMPANY, 12_000_000]]),
        }),
      ),
      [],
    );
  });
});

describe('evaluate runs every rule', () => {
  it('a single spike can trip more than one rule, each with its own dedupe key', () => {
    const startedAt = new Date(FAKE_NOW.getTime() - 3 * 60_000);
    const hits = evaluate(
      context({
        calls: fiftyCalls('882135550000', 'INTERNATIONAL', startedAt),
        companyCreatedAt: new Map([[COMPANY, new Date(FAKE_NOW.getTime() - 86_400_000)]]),
        baselineDailySpendMicros: new Map([[COMPANY, 100_000]]),
      }),
    );
    const keys = hits.map((h) => h.ruleKey).sort();
    assert.ok(keys.includes('burst_high_cost'));
    assert.ok(keys.includes('new_account_international'));
    assert.ok(keys.includes('spend_velocity'));
    assert.equal(new Set(hits.map((h) => h.dedupeKey)).size, hits.length);
  });

  it('CONTROL: a quiet hour raises nothing at all', () => {
    assert.deepEqual(evaluate(context({ calls: [call({ startStamp: FAKE_NOW })] })), []);
  });

  it('every default rule ships with automatic restriction off', () => {
    for (const rule of DEFAULT_RULES) {
      assert.equal(rule.autoRestrict, false, `${rule.ruleKey} ships with auto_restrict on`);
    }
  });
});
